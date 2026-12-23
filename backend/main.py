"""
main.py
API REST con FastAPI para la gestión escolar y generación de horarios.
Soporta Básica, Media y EPJA con:
1. Co-Docencia sincrónica PIE y atención en Aula de Recursos (AR).
2. Desglose Contractual Docente en Tiempo Real (Ley 20.903, Coordinación, Apoderados, Trabajo Pedagógico).
3. Grupos de Trabajo Colaborativo Multi-Docente (Decreto 170).
4. Bandas de Electivos Simultáneos para 3° y 4° Medio (Plan Diferenciado).
5. Jornada Diurna y Vespertina para EPJA.
"""

import asyncio
from typing import List, Optional, Dict, Any
import uuid
import threading
import time
import json
from datetime import datetime
import os
import sys
import base64
import shutil
import sqlite3
import tempfile
from fastapi import FastAPI, Depends, HTTPException, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse, Response, FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text as sa_text
from sqlalchemy.orm import Session, joinedload

from database import engine, Base, get_db, ejecutar_migraciones
import database
import models
import schemas
from services.solver import TimetableSolverService
from services.compliance import ComplianceValidatorService, BLOQUES_DIURNOS_ORDENADOS
from services.excel_exporter import ExcelExportService
from services.pdf_exporter import HorarioPDFExporter
from services import excel_importer
from services import versioning as versioning_service
from services import precarga_basica as precarga_service
from services import guia_pdf as guia_pdf_service
from services import cloud_sync as cloud_sync_service
from services.recommendations import RecommendationsService
from services import updater as updater_service

# Crear las tablas en SQLite y asegurar columnas nuevas
Base.metadata.create_all(bind=engine)
ejecutar_migraciones()
cloud_sync_service.asegurar_listener_pg()

app = FastAPI(
    title="Sistema de Generación de Horarios Escolares (MVP)",
    description="Motor de optimización con Google OR-Tools para Básica, Media y EPJA con Co-Docencia PIE, Electivos y Ley 20.903.",
    version="2.1.0",
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Middleware ASGI puro para enrutar llamadas relativas /api-backend/* a los endpoints directos de FastAPI
class ApiBackendPrefixMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http":
            path = scope.get("path", "")
            if path == "/api-backend" or path.startswith("/api-backend/"):
                new_path = path[len("/api-backend"):] or "/"
                scope = dict(scope)
                scope["path"] = new_path
                raw_path = scope.get("raw_path")
                if raw_path and raw_path.startswith(b"/api-backend"):
                    scope["raw_path"] = raw_path[len(b"/api-backend"):] or b"/"
        await self.app(scope, receive, send)


app.add_middleware(ApiBackendPrefixMiddleware)

@app.get("/api/info", tags=["General"])
def info_sistema():
    return {
        "sistema": "Sistema de Horarios Escolares con Co-Docencia PIE, Electivos y Ley 20.903",
        "niveles_soportados": ["Básica", "Media", "EPJA"],
        "estado": "En línea",
        "docs": "/docs",
    }


# =============================================================================
# UTILIDAD: CÁLCULO DE MÉTRICAS CONTRACTUALES DEL PROFESOR (BLOQUES 45M + HORAS/MINUTOS)
# =============================================================================
MINUTOS_POR_BLOQUE = 45


def formatear_minutos(minutos: int) -> str:
    signo = "-" if minutos < 0 else ""
    m_abs = abs(int(minutos))
    h = m_abs // 60
    m = m_abs % 60
    if h == 0:
        return f"{signo}{m} min"
    if m == 0:
        return f"{signo}{h}h 00m"
    return f"{signo}{h}h {m:02d}m"


def _mapear_electivos_por_profesor(db: Session) -> Dict[int, int]:
    """Calcula bloques semanales de electivos por docente en 1 sola consulta SQL (elimina N+1)."""
    rows = (
        db.query(models.BandaElectivaItem.profesor_id, models.BandaElectiva.bloques_semanales)
        .join(models.BandaElectiva, models.BandaElectivaItem.banda_id == models.BandaElectiva.id)
        .all()
    )
    mapa: Dict[int, int] = {}
    for prof_id, blq in rows:
        if prof_id is not None:
            mapa[prof_id] = mapa.get(prof_id, 0) + int(blq or 0)
    return mapa


def calcular_bloques_docente(
    p: models.Profesor,
    db: Session,
    electivos_por_prof: Optional[Dict[int, int]] = None,
):
    bloques_reg = sum((c.bloques_totales or 0) for c in (p.cargas_regulares or []))
    bloques_pie = sum(
        (c.bloques_co_docencia or 0) + (c.bloques_aula_recursos or 0)
        for c in (p.cargas_pie or [])
    )
    if electivos_por_prof is not None:
        bloques_electivos = int(electivos_por_prof.get(p.id, 0))
    else:
        items_electivos = (
            db.query(models.BandaElectivaItem)
            .options(joinedload(models.BandaElectivaItem.banda))
            .filter(models.BandaElectivaItem.profesor_id == p.id)
            .all()
        )
        bloques_electivos = sum(
            (it.banda.bloques_semanales or 0) for it in items_electivos if it.banda
        )
    bloques_colab = sum(
        (g.bloques_semanales or 0) for g in (p.grupos_colaborativos or [])
    )
    bloques_pedagogicos = bloques_reg + bloques_pie + bloques_electivos
    return bloques_pedagogicos, bloques_colab


def enriquecer_profesor(
    p: models.Profesor,
    db: Session,
    electivos_por_prof: Optional[Dict[int, int]] = None,
) -> schemas.ProfesorResponse:
    """
    Calcula en tiempo real los bloques pedagógicos (de 45 min) y el Desglose de Carga Horaria
    en Horas y Minutos exactos (Ley 20.903, Coordinación, Reunión PIE/Apoderados,
    Trabajo Pedagógico, Colaborativo PIE y Recreo).
    """
    bloques_pedagogicos, bloques_colab = calcular_bloques_docente(p, db, electivos_por_prof=electivos_por_prof)

    minutos_aula_calc = bloques_pedagogicos * MINUTOS_POR_BLOQUE
    minutos_colab_calc = bloques_colab * MINUTOS_POR_BLOQUE

    minutos_lectivos_manual = getattr(p, "minutos_lectivos_manual", None)
    minutos_aula_efectivos = (
        minutos_lectivos_manual
        if (minutos_lectivos_manual is not None and minutos_lectivos_manual > 0)
        else minutos_aula_calc
    )

    min_ley = (
        p.minutos_ley_20903
        if getattr(p, "minutos_ley_20903", None) is not None
        else (p.horas_ley_20903 or 0) * MINUTOS_POR_BLOQUE
    )
    min_coord = (
        p.minutos_coordinacion
        if getattr(p, "minutos_coordinacion", None) is not None
        else (p.horas_coordinacion or 0) * MINUTOS_POR_BLOQUE
    )
    min_reunion = (
        p.minutos_reunion_pie
        if getattr(p, "minutos_reunion_pie", None) is not None
        else (p.horas_atencion_apoderados or 0) * MINUTOS_POR_BLOQUE
    )
    min_trab_ped = (
        p.minutos_trabajo_pedagogico
        if getattr(p, "minutos_trabajo_pedagogico", None) is not None
        else (p.horas_trabajo_pedagogico or 0) * MINUTOS_POR_BLOQUE
    )
    min_colab_guardado = getattr(p, "minutos_colaborativo_pie", 0) or 0
    min_colab_efectivo = min_colab_guardado if min_colab_guardado > 0 else minutos_colab_calc
    min_recreo = (
        p.minutos_recreo
        if getattr(p, "minutos_recreo", None) is not None
        else 170
    )

    minutos_totales = (
        minutos_aula_efectivos
        + min_ley
        + min_coord
        + min_reunion
        + min_trab_ped
        + min_colab_efectivo
        + min_recreo
    )
    minutos_contrato = (p.horas_contrato or 0) * 60
    minutos_diferencia = minutos_totales - minutos_contrato

    bloques_no_lectivos = (
        (p.horas_ley_20903 or 0)
        + (p.horas_coordinacion or 0)
        + (p.horas_atencion_apoderados or 0)
        + (p.horas_trabajo_pedagogico or 0)
        + bloques_colab
    )
    total_bloques = bloques_pedagogicos + bloques_no_lectivos
    bloques_contrato_equiv = int(round(minutos_contrato / MINUTOS_POR_BLOQUE))
    diferencia_bloques = int(round(minutos_diferencia / MINUTOS_POR_BLOQUE))

    return schemas.ProfesorResponse(
        id=p.id,
        nombre=p.nombre,
        tipo=p.tipo,
        horas_contrato=p.horas_contrato,
        horas_ley_20903=p.horas_ley_20903 or 0,
        horas_coordinacion=p.horas_coordinacion or 0,
        horas_atencion_apoderados=p.horas_atencion_apoderados or 0,
        horas_trabajo_pedagogico=p.horas_trabajo_pedagogico or 0,
        minutos_lectivos_manual=minutos_lectivos_manual,
        minutos_ley_20903=min_ley,
        minutos_coordinacion=min_coord,
        minutos_reunion_pie=min_reunion,
        minutos_trabajo_pedagogico=min_trab_ped,
        minutos_colaborativo_pie=min_colab_efectivo,
        minutos_recreo=min_recreo,
        jornada_laboral=getattr(p, "jornada_laboral", "COMPLETA") or "COMPLETA",
        bloques_no_disponibles=getattr(p, "bloques_no_disponibles", None),
        horas_pedagogicas_asignadas=bloques_pedagogicos,
        bloques_colaborativos_asignados=bloques_colab,
        total_horas_asignadas=total_bloques,
        diferencia_contrato=diferencia_bloques,
        minutos_aula_asignados=minutos_aula_efectivos,
        minutos_colaborativo_calculados=minutos_colab_calc,
        minutos_totales_asignados=minutos_totales,
        minutos_contrato=minutos_contrato,
        minutos_diferencia=minutos_diferencia,
        bloques_contrato_equivalentes=bloques_contrato_equiv,
        tiempo_aula_formato=formatear_minutos(minutos_aula_efectivos),
        tiempo_total_formato=formatear_minutos(minutos_totales),
        tiempo_diferencia_formato=formatear_minutos(minutos_diferencia),
    )


def auto_rellenar_horas_profesor(p: models.Profesor, db: Session) -> None:
    """
    Rellena o equilibra automáticamente las horas/minutos restantes del docente usando
    actividades NO LECTIVAS (Trabajo Pedagógico, Recreo, Ley 20.903, Coordinación, Reunión PIE)
    sin modificar las clases de los cursos, para cuadrar exactamente su contrato.
    """
    bloques_pedagogicos, bloques_colab = calcular_bloques_docente(p, db)
    minutos_aula_calc = bloques_pedagogicos * MINUTOS_POR_BLOQUE
    minutos_colab_calc = bloques_colab * MINUTOS_POR_BLOQUE

    minutos_lectivos_manual = getattr(p, "minutos_lectivos_manual", None)
    minutos_aula = (
        minutos_lectivos_manual
        if (minutos_lectivos_manual is not None and minutos_lectivos_manual > 0)
        else minutos_aula_calc
    )

    # Si las horas de aula + base mínima superan el contrato actual, ajustar contrato a un valor realista (máx 44h)
    minutos_contrato = (p.horas_contrato or 30) * 60
    if minutos_aula + 360 > minutos_contrato:
        horas_necesarias = min(44, int((minutos_aula + 480 + 59) // 60))
        p.horas_contrato = max(p.horas_contrato or 30, horas_necesarias)
        minutos_contrato = p.horas_contrato * 60

    min_ley = p.minutos_ley_20903 if getattr(p, "minutos_ley_20903", None) is not None else 240
    min_coord = p.minutos_coordinacion if getattr(p, "minutos_coordinacion", None) is not None else 120
    min_reunion = (
        p.minutos_reunion_pie
        if getattr(p, "minutos_reunion_pie", None) is not None
        else (65 if p.tipo == "PIE" else 60)
    )
    min_colab_guardado = getattr(p, "minutos_colaborativo_pie", 0) or 0
    min_colab = min_colab_guardado if min_colab_guardado > 0 else (330 if p.tipo == "PIE" and minutos_contrato >= 2160 else minutos_colab_calc)
    min_recreo = p.minutos_recreo if getattr(p, "minutos_recreo", None) is not None else 170

    base_sin_trab_ped = minutos_aula + min_ley + min_coord + min_reunion + min_colab + min_recreo
    restante = minutos_contrato - base_sin_trab_ped

    if restante >= 0:
        min_trab_ped = restante
    else:
        # Si la base excedía el contrato, reducir recreo/colaborativo/ley proporcionalmente para cuadrar exacto
        min_trab_ped = 0
        exceso = -restante
        reduccion_recreo = min(min_recreo, exceso)
        min_recreo -= reduccion_recreo
        exceso -= reduccion_recreo
        if exceso > 0 and min_colab > minutos_colab_calc:
            red_colab = min(min_colab - minutos_colab_calc, exceso)
            min_colab -= red_colab
            exceso -= red_colab
        if exceso > 0:
            red_reun = min(min_reunion, exceso)
            min_reunion -= red_reun
            exceso -= red_reun
        if exceso > 0:
            red_coord = min(min_coord, exceso)
            min_coord -= red_coord
            exceso -= red_coord
        if exceso > 0:
            red_ley = min(min_ley, exceso)
            min_ley -= red_ley
            exceso -= red_ley

    p.minutos_ley_20903 = min_ley
    p.minutos_coordinacion = min_coord
    p.minutos_reunion_pie = min_reunion
    p.minutos_trabajo_pedagogico = min_trab_ped
    p.minutos_colaborativo_pie = min_colab
    p.minutos_recreo = min_recreo

    # Sincronizar bloques equivalentes de 45 min para el solver de horarios (respetando tope de jornada)
    p.horas_ley_20903 = max(0, min(6, int(round(min_ley / MINUTOS_POR_BLOQUE))))
    p.horas_coordinacion = max(0, min(3, int(round(min_coord / MINUTOS_POR_BLOQUE))))
    p.horas_atencion_apoderados = max(0, min(2, int(round(min_reunion / MINUTOS_POR_BLOQUE))))
    p.horas_trabajo_pedagogico = max(0, min(6, int(round(min_trab_ped / MINUTOS_POR_BLOQUE))))


# =============================================================================
# PROFESORES
# =============================================================================
@app.post(
    "/profesores",
    response_model=schemas.ProfesorResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Profesores"],
)
def crear_profesor(profesor: schemas.ProfesorCreate, db: Session = Depends(get_db)):
    db_profesor = models.Profesor(
        nombre=profesor.nombre,
        tipo=profesor.tipo,
        horas_contrato=profesor.horas_contrato,
        horas_ley_20903=profesor.horas_ley_20903,
        horas_coordinacion=profesor.horas_coordinacion,
        horas_atencion_apoderados=profesor.horas_atencion_apoderados,
        horas_trabajo_pedagogico=profesor.horas_trabajo_pedagogico,
        minutos_lectivos_manual=profesor.minutos_lectivos_manual,
        minutos_ley_20903=profesor.minutos_ley_20903 if profesor.minutos_ley_20903 is not None else profesor.horas_ley_20903 * 60,
        minutos_coordinacion=profesor.minutos_coordinacion if profesor.minutos_coordinacion is not None else profesor.horas_coordinacion * 60,
        minutos_reunion_pie=profesor.minutos_reunion_pie if profesor.minutos_reunion_pie is not None else profesor.horas_atencion_apoderados * 60,
        minutos_trabajo_pedagogico=profesor.minutos_trabajo_pedagogico if profesor.minutos_trabajo_pedagogico is not None else profesor.horas_trabajo_pedagogico * 60,
        minutos_colaborativo_pie=profesor.minutos_colaborativo_pie or 0,
        minutos_recreo=profesor.minutos_recreo if profesor.minutos_recreo is not None else 170,
        jornada_laboral=profesor.jornada_laboral or "COMPLETA",
        bloques_no_disponibles=profesor.bloques_no_disponibles,
        beneficio_epja_ingreso_tardio=profesor.beneficio_epja_ingreso_tardio if profesor.beneficio_epja_ingreso_tardio is not None else False,
        asiste_consejo_profesores=profesor.asiste_consejo_profesores if profesor.asiste_consejo_profesores is not None else True,
    )
    db.add(db_profesor)
    db.commit()
    db.refresh(db_profesor)
    return enriquecer_profesor(db_profesor, db)


@app.get(
    "/profesores",
    response_model=List[schemas.ProfesorResponse],
    tags=["Profesores"],
)
def listar_profesores(tipo: Optional[str] = None, db: Session = Depends(get_db)):
    query = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
    )
    if tipo:
        query = query.filter(models.Profesor.tipo == tipo)
    profs = query.all()
    electivos_map = _mapear_electivos_por_profesor(db)
    return [enriquecer_profesor(p, db, electivos_por_prof=electivos_map) for p in profs]


@app.put(
    "/profesores/{profesor_id}",
    response_model=schemas.ProfesorResponse,
    tags=["Profesores"],
)
def actualizar_profesor(
    profesor_id: int, profesor_in: schemas.ProfesorCreate, db: Session = Depends(get_db)
):
    prof = db.query(models.Profesor).filter(models.Profesor.id == profesor_id).first()
    if not prof:
        raise HTTPException(status_code=404, detail="Profesor no encontrado.")
    prof.nombre = profesor_in.nombre
    prof.tipo = profesor_in.tipo
    prof.horas_contrato = profesor_in.horas_contrato
    prof.minutos_lectivos_manual = profesor_in.minutos_lectivos_manual
    prof.minutos_ley_20903 = (
        profesor_in.minutos_ley_20903
        if profesor_in.minutos_ley_20903 is not None
        else profesor_in.horas_ley_20903 * 60
    )
    prof.minutos_coordinacion = (
        profesor_in.minutos_coordinacion
        if profesor_in.minutos_coordinacion is not None
        else profesor_in.horas_coordinacion * 60
    )
    prof.minutos_reunion_pie = (
        profesor_in.minutos_reunion_pie
        if profesor_in.minutos_reunion_pie is not None
        else profesor_in.horas_atencion_apoderados * 60
    )
    prof.minutos_trabajo_pedagogico = (
        profesor_in.minutos_trabajo_pedagogico
        if profesor_in.minutos_trabajo_pedagogico is not None
        else profesor_in.horas_trabajo_pedagogico * 60
    )
    prof.minutos_colaborativo_pie = profesor_in.minutos_colaborativo_pie or 0
    prof.minutos_recreo = profesor_in.minutos_recreo if profesor_in.minutos_recreo is not None else 170

    # Sincronizar bloques de 45 min para el solver si se enviaron minutos
    prof.horas_ley_20903 = max(0, min(6, int(round((prof.minutos_ley_20903 or 0) / MINUTOS_POR_BLOQUE))))
    prof.horas_coordinacion = max(0, min(3, int(round((prof.minutos_coordinacion or 0) / MINUTOS_POR_BLOQUE))))
    prof.horas_atencion_apoderados = max(0, min(2, int(round((prof.minutos_reunion_pie or 0) / MINUTOS_POR_BLOQUE))))
    prof.horas_trabajo_pedagogico = max(0, min(6, int(round((prof.minutos_trabajo_pedagogico or 0) / MINUTOS_POR_BLOQUE))))

    prof.jornada_laboral = profesor_in.jornada_laboral or "COMPLETA"
    prof.bloques_no_disponibles = profesor_in.bloques_no_disponibles
    if profesor_in.beneficio_epja_ingreso_tardio is not None:
        prof.beneficio_epja_ingreso_tardio = profesor_in.beneficio_epja_ingreso_tardio
    if profesor_in.asiste_consejo_profesores is not None:
        prof.asiste_consejo_profesores = profesor_in.asiste_consejo_profesores
        if prof.asiste_consejo_profesores is False:
            # Si se desmarca, eliminar de inmediato el bloque de Consejo de Profesores si existía en su horario
            db.query(models.HorarioGenerado).filter(
                models.HorarioGenerado.profesor_id == prof.id,
                models.HorarioGenerado.tipo_actividad == "CONSEJO_PROFESORES"
            ).delete()
    db.commit()
    db.refresh(prof)
    return enriquecer_profesor(prof, db)


@app.post(
    "/profesores/{profesor_id}/auto-rellenar",
    response_model=schemas.ProfesorResponse,
    tags=["Profesores"],
)
def endpoint_auto_rellenar_profesor(profesor_id: int, db: Session = Depends(get_db)):
    prof = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
        .filter(models.Profesor.id == profesor_id)
        .first()
    )
    if not prof:
        raise HTTPException(status_code=404, detail="Profesor no encontrado.")
    auto_rellenar_horas_profesor(prof, db)
    db.commit()
    db.refresh(prof)
    return enriquecer_profesor(prof, db)


@app.post(
    "/profesores/auto-rellenar-todos",
    response_model=List[schemas.ProfesorResponse],
    tags=["Profesores"],
)
def endpoint_auto_rellenar_todos(db: Session = Depends(get_db)):
    profs = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
        .all()
    )
    for p in profs:
        auto_rellenar_horas_profesor(p, db)
    db.commit()
    return [enriquecer_profesor(p, db) for p in profs]


@app.post(
    "/profesores/{profesor_id}/compactar-ventanas",
    tags=["Profesores"],
)
def endpoint_compactar_ventanas_profesor(profesor_id: int, db: Session = Depends(get_db)):
    solver_service = TimetableSolverService(db=db)
    res = solver_service.compactar_ventanas_profesor(profesor_id)
    if res.get("status") == "ERROR":
        raise HTTPException(status_code=400, detail=res.get("message", "Error al compactar ventanas."))
    return res


@app.post(
    "/profesores/compactar-ventanas-todos",
    tags=["Profesores"],
)
def endpoint_compactar_ventanas_todos(db: Session = Depends(get_db)):
    solver_service = TimetableSolverService(db=db)
    return solver_service.compactar_ventanas_todos()


@app.post(
    "/profesores/{profesor_id}/clonar-reemplazo",
    response_model=schemas.ProfesorResponse,
    tags=["Profesores"],
)
def clonar_profesor_para_reemplazo(
    profesor_id: int,
    req: schemas.ClonarReemplazoRequest,
    db: Session = Depends(get_db)
):
    """
    Crea un docente reemplazante a partir de un docente titular con licencia médica.
    Clona sus bloques de clase y/o no lectivos seleccionados, ajusta la carga horaria
    del reemplazo y actualiza la grilla horaria sin desarmar el horario general.
    """
    titular = db.query(models.Profesor).filter(models.Profesor.id == profesor_id).first()
    if not titular:
        raise HTTPException(status_code=404, detail="Profesor titular no encontrado.")

    # 1. Crear nuevo registro para el docente reemplazante
    nuevo_reemplazo = models.Profesor(
        nombre=req.nombre_reemplazante,
        tipo=titular.tipo,
        horas_contrato=req.horas_contrato,
        jornada_laboral=titular.jornada_laboral,
        bloques_no_disponibles=titular.bloques_no_disponibles,
        beneficio_epja_ingreso_tardio=titular.beneficio_epja_ingreso_tardio,
    )
    db.add(nuevo_reemplazo)
    db.commit()
    db.refresh(nuevo_reemplazo)

    # 2. Obtener bloques del titular
    query_horarios = db.query(models.HorarioGenerado).filter(
        (models.HorarioGenerado.profesor_id == titular.id) | (models.HorarioGenerado.profesor_pie_id == titular.id)
    )
    if req.bloques_ids:
        query_horarios = query_horarios.filter(models.HorarioGenerado.id.in_(req.bloques_ids))

    horarios_titular = query_horarios.all()

    # 3. Transferir o clonar los bloques
    for h in horarios_titular:
        if not req.copiar_no_lectivos and h.tipo_actividad in (
            "LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS", "REUNION_COORDINACION"
        ):
            continue

        if req.transferir_en_horario:
            if h.profesor_id == titular.id:
                h.profesor_id = nuevo_reemplazo.id
            if h.profesor_pie_id == titular.id:
                h.profesor_pie_id = nuevo_reemplazo.id
        else:
            nuevo_bloque = models.HorarioGenerado(
                carga_academica_id=h.carga_academica_id,
                profesor_id=nuevo_reemplazo.id if h.profesor_id == titular.id else h.profesor_id,
                profesor_pie_id=nuevo_reemplazo.id if h.profesor_pie_id == titular.id else h.profesor_pie_id,
                curso_id=h.curso_id,
                banda_electiva_id=h.banda_electiva_id,
                grupo_colaborativo_id=h.grupo_colaborativo_id,
                dia=h.dia,
                bloque=h.bloque,
                tipo_actividad=h.tipo_actividad,
                titulo=f"{h.titulo} (R)" if not h.titulo.endswith("(R)") else h.titulo,
                sala=h.sala,
            )
            db.add(nuevo_bloque)

    # 4. Equilibrar desglose de horas/minutos del nuevo docente
    auto_rellenar_horas_profesor(nuevo_reemplazo, db)
    db.commit()
    db.refresh(nuevo_reemplazo)

    return enriquecer_profesor(nuevo_reemplazo, db)


@app.delete("/profesores/{profesor_id}", tags=["Profesores"])
def eliminar_profesor(profesor_id: int, db: Session = Depends(get_db)):
    prof = db.query(models.Profesor).filter(models.Profesor.id == profesor_id).first()
    if not prof:
        raise HTTPException(status_code=404, detail="Profesor no encontrado.")
    db.execute(
        models.grupo_colaborativo_profesores.delete().where(
            models.grupo_colaborativo_profesores.c.profesor_id == profesor_id
        )
    )
    db.query(models.BandaElectivaItem).filter(models.BandaElectivaItem.profesor_id == profesor_id).delete()
    cargas = db.query(models.CargaAcademica).filter(
        (models.CargaAcademica.profesor_regular_id == profesor_id)
        | (models.CargaAcademica.profesor_pie_id == profesor_id)
    ).all()
    for c in cargas:
        db.delete(c)
    db.query(models.HorarioGenerado).filter(
        (models.HorarioGenerado.profesor_id == profesor_id)
        | (models.HorarioGenerado.profesor_pie_id == profesor_id)
    ).delete()
    db.delete(prof)
    db.commit()
    return {"message": f"Profesor '{prof.nombre}' y sus asignaciones fueron eliminados."}


# =============================================================================
# CURSOS
# =============================================================================
@app.post(
    "/cursos",
    response_model=schemas.CursoResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Cursos"],
)
def crear_curso(curso: schemas.CursoCreate, db: Session = Depends(get_db)):
    db_curso = models.Curso(
        nombre=curso.nombre,
        nivel=curso.nivel,
        jornada=curso.jornada or "COMPLETA",
    )
    db.add(db_curso)
    db.commit()
    db.refresh(db_curso)
    return db_curso


@app.get(
    "/cursos",
    response_model=List[schemas.CursoResponse],
    tags=["Cursos"],
)
def listar_cursos(nivel: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(models.Curso)
    if nivel:
        query = query.filter(models.Curso.nivel == nivel)
    return query.all()


@app.put(
    "/cursos/{curso_id}",
    response_model=schemas.CursoResponse,
    tags=["Cursos"],
)
def actualizar_curso(
    curso_id: int, curso_in: schemas.CursoCreate, db: Session = Depends(get_db)
):
    curso = db.query(models.Curso).filter(models.Curso.id == curso_id).first()
    if not curso:
        raise HTTPException(status_code=404, detail="Curso no encontrado.")
    curso.nombre = curso_in.nombre
    curso.nivel = curso_in.nivel
    curso.jornada = curso_in.jornada or "COMPLETA"
    db.commit()
    db.refresh(curso)
    return curso


@app.delete("/cursos/{curso_id}", tags=["Cursos"])
def eliminar_curso(curso_id: int, db: Session = Depends(get_db)):
    curso = db.query(models.Curso).filter(models.Curso.id == curso_id).first()
    if not curso:
        raise HTTPException(status_code=404, detail="Curso no encontrado.")
    db.execute(
        models.banda_electiva_cursos.delete().where(
            models.banda_electiva_cursos.c.curso_id == curso_id
        )
    )
    db.query(models.HorarioGenerado).filter(models.HorarioGenerado.curso_id == curso_id).delete()
    db.delete(curso)
    db.commit()
    return {"message": f"Curso '{curso.nombre}' eliminado exitosamente."}


# =============================================================================
# MATERIAS / ASIGNATURAS
# =============================================================================
@app.post(
    "/materias",
    response_model=schemas.MateriaResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Materias"],
)
def crear_materia(materia: schemas.MateriaCreate, db: Session = Depends(get_db)):
    existente = db.query(models.Materia).filter(models.Materia.nombre == materia.nombre).first()
    if existente:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"La materia '{materia.nombre}' ya existe en el catálogo.",
        )
    db_materia = models.Materia(
        nombre=materia.nombre,
        area=materia.area or "General",
    )
    db.add(db_materia)
    db.commit()
    db.refresh(db_materia)
    return db_materia


@app.get(
    "/materias",
    response_model=List[schemas.MateriaResponse],
    tags=["Materias"],
)
def listar_materias(db: Session = Depends(get_db)):
    return db.query(models.Materia).order_by(models.Materia.nombre).all()


@app.put(
    "/materias/{materia_id}",
    response_model=schemas.MateriaResponse,
    tags=["Materias"],
)
def actualizar_materia(
    materia_id: int, materia_in: schemas.MateriaCreate, db: Session = Depends(get_db)
):
    materia = db.query(models.Materia).filter(models.Materia.id == materia_id).first()
    if not materia:
        raise HTTPException(status_code=404, detail="Materia no encontrada.")
    nuevo_nombre = materia_in.nombre.strip()
    duplicada = (
        db.query(models.Materia)
        .filter(models.Materia.id != materia_id, models.Materia.nombre == nuevo_nombre)
        .first()
    )
    if duplicada:
        raise HTTPException(
            status_code=400,
            detail=f"Ya existe otra asignatura llamada '{nuevo_nombre}'.",
        )
    nombre_anterior = materia.nombre
    materia.nombre = nuevo_nombre
    materia.area = (materia_in.area or "General").strip()

    # Si cambió el nombre, propagar automáticamente a Cargas y Bandas Electivas vinculadas
    if nombre_anterior != nuevo_nombre:
        db.query(models.CargaAcademica).filter(
            models.CargaAcademica.asignatura == nombre_anterior
        ).update({"asignatura": nuevo_nombre})
        db.query(models.BandaElectivaItem).filter(
            models.BandaElectivaItem.asignatura == nombre_anterior
        ).update({"asignatura": nuevo_nombre})

    db.commit()
    db.refresh(materia)
    return materia


@app.delete("/materias/{materia_id}", tags=["Materias"])
def eliminar_materia(materia_id: int, db: Session = Depends(get_db)):
    materia = db.query(models.Materia).filter(models.Materia.id == materia_id).first()
    if not materia:
        raise HTTPException(status_code=404, detail="Materia no encontrada.")
    db.delete(materia)
    db.commit()
    return {"message": f"Materia '{materia.nombre}' eliminada exitosamente."}


# =============================================================================
# CARGAS ACADÉMICAS
# =============================================================================
@app.post(
    "/cargas-academicas",
    response_model=schemas.CargaAcademicaResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Cargas Académicas"],
)
def crear_carga_academica(
    carga: schemas.CargaAcademicaCreate, db: Session = Depends(get_db)
):
    curso = db.query(models.Curso).filter(models.Curso.id == carga.curso_id).first()
    if not curso:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Curso con id {carga.curso_id} no encontrado.",
        )

    prof_reg = (
        db.query(models.Profesor)
        .filter(models.Profesor.id == carga.profesor_regular_id)
        .first()
    )
    if not prof_reg:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Profesor Regular con id {carga.profesor_regular_id} no encontrado.",
        )

    bloques_totales = carga.bloques_totales or carga.bloques_requeridos or 4
    co_doc = carga.bloques_co_docencia or 0
    ar = carga.bloques_aula_recursos or 0
    colab = carga.horas_colaborativo or 0
    requiere_pie = bool(carga.requiere_pie or co_doc > 0 or ar > 0 or colab > 0)

    if requiere_pie and not carga.profesor_pie_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Si la carga incluye Co-Docencia, Aula de Recursos o Colaborativo, debe especificar un Educador/a PIE.",
        )

    if carga.profesor_pie_id:
        prof_pie = (
            db.query(models.Profesor)
            .filter(models.Profesor.id == carga.profesor_pie_id)
            .first()
        )
        if not prof_pie:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Profesor PIE con id {carga.profesor_pie_id} no encontrado.",
            )

    nombre_asignatura = carga.asignatura
    if carga.materia_id:
        materia_obj = db.query(models.Materia).filter(models.Materia.id == carga.materia_id).first()
        if materia_obj:
            nombre_asignatura = materia_obj.nombre

    if not nombre_asignatura:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Debe indicar el nombre de la asignatura o seleccionar una materia existente.",
        )

    db_carga = models.CargaAcademica(
        profesor_regular_id=carga.profesor_regular_id,
        profesor_pie_id=carga.profesor_pie_id,
        curso_id=carga.curso_id,
        asignatura=nombre_asignatura,
        bloques_totales=bloques_totales,
        bloques_co_docencia=co_doc,
        bloques_aula_recursos=ar,
        horas_colaborativo=colab,
        requiere_pie=requiere_pie,
    )
    db.add(db_carga)
    db.commit()
    db.refresh(db_carga)
    return db_carga


@app.get(
    "/cargas-academicas",
    response_model=List[schemas.CargaAcademicaResponse],
    tags=["Cargas Académicas"],
)
def listar_cargas_academicas(
    curso_id: Optional[int] = None, db: Session = Depends(get_db)
):
    query = (
        db.query(models.CargaAcademica)
        .options(
            joinedload(models.CargaAcademica.profesor_regular),
            joinedload(models.CargaAcademica.profesor_pie),
            joinedload(models.CargaAcademica.curso),
        )
    )
    if curso_id:
        query = query.filter(models.CargaAcademica.curso_id == curso_id)
    return query.all()


@app.put(
    "/cargas-academicas/{carga_id}",
    response_model=schemas.CargaAcademicaResponse,
    tags=["Cargas Académicas"],
)
def actualizar_carga_academica(
    carga_id: int, carga_in: schemas.CargaAcademicaCreate, db: Session = Depends(get_db)
):
    carga = db.query(models.CargaAcademica).filter(models.CargaAcademica.id == carga_id).first()
    if not carga:
        raise HTTPException(status_code=404, detail="Carga académica no encontrada.")

    bloques_totales = carga_in.bloques_totales or carga_in.bloques_requeridos or 4
    co_doc = carga_in.bloques_co_docencia or 0
    ar = carga_in.bloques_aula_recursos or 0
    colab = carga_in.horas_colaborativo or 0
    requiere_pie = bool(carga_in.requiere_pie or co_doc > 0 or ar > 0 or colab > 0)

    nombre_asignatura = carga_in.asignatura
    if carga_in.materia_id:
        materia_obj = db.query(models.Materia).filter(models.Materia.id == carga_in.materia_id).first()
        if materia_obj:
            nombre_asignatura = materia_obj.nombre

    carga.curso_id = carga_in.curso_id
    carga.profesor_regular_id = carga_in.profesor_regular_id
    carga.profesor_pie_id = carga_in.profesor_pie_id if requiere_pie else None
    if nombre_asignatura:
        carga.asignatura = nombre_asignatura
    carga.bloques_totales = bloques_totales
    carga.bloques_co_docencia = co_doc
    carga.bloques_aula_recursos = ar
    carga.horas_colaborativo = colab
    carga.requiere_pie = requiere_pie
    db.commit()
    db.refresh(carga)
    return (
        db.query(models.CargaAcademica)
        .options(
            joinedload(models.CargaAcademica.profesor_regular),
            joinedload(models.CargaAcademica.profesor_pie),
            joinedload(models.CargaAcademica.curso),
        )
        .filter(models.CargaAcademica.id == carga.id)
        .first()
    )


@app.delete("/cargas-academicas/{carga_id}", tags=["Cargas Académicas"])
def eliminar_carga_academica(carga_id: int, db: Session = Depends(get_db)):
    carga = db.query(models.CargaAcademica).filter(models.CargaAcademica.id == carga_id).first()
    if not carga:
        raise HTTPException(status_code=404, detail="Carga académica no encontrada.")
    db.delete(carga)
    db.query(models.HorarioGenerado).delete()
    db.commit()
    return {"message": f"Carga de '{carga.asignatura}' eliminada exitosamente."}


# =============================================================================
# GRUPOS DE TRABAJO COLABORATIVO (Decreto 170 / Departamentos)
# =============================================================================
@app.post(
    "/grupos-colaborativos",
    response_model=schemas.GrupoColaborativoResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Trabajo Colaborativo"],
)
def crear_grupo_colaborativo(
    grupo_in: schemas.GrupoColaborativoCreate, db: Session = Depends(get_db)
):
    profesores = (
        db.query(models.Profesor)
        .filter(models.Profesor.id.in_(grupo_in.profesores_ids))
        .all()
    )
    if len(profesores) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un grupo colaborativo debe tener al menos 2 profesores registrados.",
        )

    nuevo_grupo = models.GrupoColaborativo(
        nombre=grupo_in.nombre,
        bloques_semanales=grupo_in.bloques_semanales,
        sala=grupo_in.sala or "Sala de Profesores",
        profesores=profesores,
    )
    db.add(nuevo_grupo)
    db.commit()
    db.refresh(nuevo_grupo)

    return schemas.GrupoColaborativoResponse(
        id=nuevo_grupo.id,
        nombre=nuevo_grupo.nombre,
        bloques_semanales=nuevo_grupo.bloques_semanales,
        sala=nuevo_grupo.sala or "Sala de Profesores",
        profesores=[enriquecer_profesor(p, db) for p in nuevo_grupo.profesores],
    )


@app.get(
    "/grupos-colaborativos",
    response_model=List[schemas.GrupoColaborativoResponse],
    tags=["Trabajo Colaborativo"],
)
def listar_grupos_colaborativos(db: Session = Depends(get_db)):
    grupos = (
        db.query(models.GrupoColaborativo)
        .options(
            joinedload(models.GrupoColaborativo.profesores).joinedload(models.Profesor.cargas_regulares),
            joinedload(models.GrupoColaborativo.profesores).joinedload(models.Profesor.cargas_pie),
            joinedload(models.GrupoColaborativo.profesores).joinedload(models.Profesor.grupos_colaborativos),
        )
        .all()
    )
    electivos_map = _mapear_electivos_por_profesor(db)
    cache_profs: Dict[int, schemas.ProfesorResponse] = {}

    def _get_prof_resp(p: models.Profesor) -> schemas.ProfesorResponse:
        if p.id not in cache_profs:
            cache_profs[p.id] = enriquecer_profesor(p, db, electivos_por_prof=electivos_map)
        return cache_profs[p.id]

    return [
        schemas.GrupoColaborativoResponse(
            id=g.id,
            nombre=g.nombre,
            bloques_semanales=g.bloques_semanales,
            sala=g.sala or "Sala de Profesores",
            profesores=[_get_prof_resp(p) for p in g.profesores],
        )
        for g in grupos
    ]


@app.put(
    "/grupos-colaborativos/{grupo_id}",
    response_model=schemas.GrupoColaborativoResponse,
    tags=["Trabajo Colaborativo"],
)
def actualizar_grupo_colaborativo(
    grupo_id: int, grupo_in: schemas.GrupoColaborativoCreate, db: Session = Depends(get_db)
):
    grupo = db.query(models.GrupoColaborativo).filter(models.GrupoColaborativo.id == grupo_id).first()
    if not grupo:
        raise HTTPException(status_code=404, detail="Grupo colaborativo no encontrado.")
    profesores = (
        db.query(models.Profesor)
        .filter(models.Profesor.id.in_(grupo_in.profesores_ids))
        .all()
    )
    if len(profesores) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un grupo colaborativo debe tener al menos 2 profesores registrados.",
        )
    grupo.nombre = grupo_in.nombre
    grupo.bloques_semanales = grupo_in.bloques_semanales
    grupo.sala = grupo_in.sala or "Sala de Profesores"
    grupo.profesores = profesores
    db.commit()
    db.refresh(grupo)
    return schemas.GrupoColaborativoResponse(
        id=grupo.id,
        nombre=grupo.nombre,
        bloques_semanales=grupo.bloques_semanales,
        sala=grupo.sala or "Sala de Profesores",
        profesores=[enriquecer_profesor(p, db) for p in grupo.profesores],
    )


@app.delete("/grupos-colaborativos/{grupo_id}", tags=["Trabajo Colaborativo"])
def eliminar_grupo_colaborativo(grupo_id: int, db: Session = Depends(get_db)):
    grupo = (
        db.query(models.GrupoColaborativo)
        .filter(models.GrupoColaborativo.id == grupo_id)
        .first()
    )
    if not grupo:
        raise HTTPException(status_code=404, detail="Grupo colaborativo no encontrado.")
    db.execute(
        models.grupo_colaborativo_profesores.delete().where(
            models.grupo_colaborativo_profesores.c.grupo_id == grupo_id
        )
    )
    db.query(models.HorarioGenerado).filter(models.HorarioGenerado.grupo_colaborativo_id == grupo_id).delete()
    db.delete(grupo)
    db.commit()
    return {"message": f"Grupo colaborativo '{grupo.nombre}' eliminado exitosamente."}


# =============================================================================
# BANDAS DE ELECTIVOS SIMULTÁNEOS (3° y 4° Medio)
# =============================================================================
@app.post(
    "/bandas-electivas",
    response_model=schemas.BandaElectivaResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Bandas Electivas"],
)
def crear_banda_electiva(
    banda_in: schemas.BandaElectivaCreate, db: Session = Depends(get_db)
):
    cursos = (
        db.query(models.Curso)
        .filter(models.Curso.id.in_(banda_in.cursos_ids))
        .all()
    )
    if not cursos:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Debe asociar al menos un curso a la banda electiva.",
        )

    nueva_banda = models.BandaElectiva(
        nombre=banda_in.nombre,
        bloques_semanales=banda_in.bloques_semanales,
        bloques_por_dia=banda_in.bloques_por_dia,
        preferencia_horario=banda_in.preferencia_horario,
        cursos=cursos,
    )
    db.add(nueva_banda)
    db.flush()

    for item in banda_in.items:
        prof = db.query(models.Profesor).filter(models.Profesor.id == item.profesor_id).first()
        if not prof:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Profesor con id {item.profesor_id} no encontrado para el electivo '{item.asignatura}'.",
            )
        nuevo_item = models.BandaElectivaItem(
            banda_id=nueva_banda.id,
            profesor_id=item.profesor_id,
            asignatura=item.asignatura,
            sala=item.sala,
        )
        db.add(nuevo_item)

    db.commit()
    db.refresh(nueva_banda)

    return (
        db.query(models.BandaElectiva)
        .options(
            joinedload(models.BandaElectiva.cursos),
            joinedload(models.BandaElectiva.items).joinedload(models.BandaElectivaItem.profesor),
        )
        .filter(models.BandaElectiva.id == nueva_banda.id)
        .first()
    )


@app.get(
    "/bandas-electivas",
    response_model=List[schemas.BandaElectivaResponse],
    tags=["Bandas Electivas"],
)
def listar_bandas_electivas(db: Session = Depends(get_db)):
    return (
        db.query(models.BandaElectiva)
        .options(
            joinedload(models.BandaElectiva.cursos),
            joinedload(models.BandaElectiva.items).joinedload(models.BandaElectivaItem.profesor),
        )
        .all()
    )


@app.put(
    "/bandas-electivas/{banda_id}",
    response_model=schemas.BandaElectivaResponse,
    tags=["Bandas Electivas"],
)
def actualizar_banda_electiva(
    banda_id: int, banda_in: schemas.BandaElectivaCreate, db: Session = Depends(get_db)
):
    banda = db.query(models.BandaElectiva).filter(models.BandaElectiva.id == banda_id).first()
    if not banda:
        raise HTTPException(status_code=404, detail="Banda electiva no encontrada.")
    cursos = (
        db.query(models.Curso)
        .filter(models.Curso.id.in_(banda_in.cursos_ids))
        .all()
    )
    if not cursos:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Debe asociar al menos un curso a la banda electiva.",
        )
    banda.nombre = banda_in.nombre
    banda.bloques_semanales = banda_in.bloques_semanales
    banda.bloques_por_dia = banda_in.bloques_por_dia
    banda.preferencia_horario = banda_in.preferencia_horario
    banda.cursos = cursos

    db.query(models.BandaElectivaItem).filter(models.BandaElectivaItem.banda_id == banda.id).delete()
    for item in banda_in.items:
        nuevo_item = models.BandaElectivaItem(
            banda_id=banda.id,
            profesor_id=item.profesor_id,
            asignatura=item.asignatura,
            sala=item.sala,
        )
        db.add(nuevo_item)

    db.commit()
    db.refresh(banda)
    return (
        db.query(models.BandaElectiva)
        .options(
            joinedload(models.BandaElectiva.cursos),
            joinedload(models.BandaElectiva.items).joinedload(models.BandaElectivaItem.profesor),
        )
        .filter(models.BandaElectiva.id == banda.id)
        .first()
    )


@app.delete("/bandas-electivas/{banda_id}", tags=["Bandas Electivas"])
def eliminar_banda_electiva(banda_id: int, db: Session = Depends(get_db)):
    banda = (
        db.query(models.BandaElectiva)
        .filter(models.BandaElectiva.id == banda_id)
        .first()
    )
    if not banda:
        raise HTTPException(status_code=404, detail="Banda electiva no encontrada.")
    db.execute(
        models.banda_electiva_cursos.delete().where(
            models.banda_electiva_cursos.c.banda_id == banda_id
        )
    )
    db.query(models.HorarioGenerado).filter(models.HorarioGenerado.banda_electiva_id == banda_id).delete()
    db.delete(banda)
    db.commit()
    return {"message": f"Banda electiva '{banda.nombre}' eliminada exitosamente."}


# =============================================================================
# MOTOR DE HORARIOS (Google OR-Tools Solver)
# =============================================================================
@app.get(
    "/diagnosticar-horario",
    tags=["Motor de Horarios"],
)
def diagnosticar_horario(db: Session = Depends(get_db)):
    """
    Analiza la base de datos e informa exactamente qué curso, asignatura o docente
    tiene topes o exceso de bloques antes de ejecutar el solver.
    """
    solver_service = TimetableSolverService(db=db)
    return solver_service.diagnosticar_conflictos()


@app.post(
    "/auto-ajustar-conflictos",
    tags=["Motor de Horarios"],
)
def auto_ajustar_y_generar(db: Session = Depends(get_db)):
    """
    Corrige automáticamente los topes matemáticos detectados (ej. cursos que superan el máximo
    semanal de bloques hasta su hora de salida o sobrecarga de bloques dobles) y genera el horario.
    """
    solver_service = TimetableSolverService(db=db)
    cambios = solver_service.auto_ajustar_conflictos()

    # Sincronizar el desglose de horas y minutos de todos los docentes tras ajustar bloques
    profesores = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
        .all()
    )
    for p in profesores:
        auto_rellenar_horas_profesor(p, db)
    db.commit()

    cloud_sync_service.marcar_generando(True, es_local=True)
    try:
        resultado = solver_service.resolver_y_guardar(max_time_seconds=35, auto_completar_jec=True)
        if resultado["status"] not in ("OPTIMAL", "FEASIBLE"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=resultado["message"],
            )
        compact_res = solver_service.compactar_ventanas_todos()
        resultado["total_ventanas_cerradas"] = compact_res.get("total_ventanas_cerradas", 0)
        resultado["cambios_aplicados"] = cambios
        if cambios:
            resultado["message"] = (
                f"Se corrigieron {len(cambios)} tope(s) automáticamente y se generó el horario ({resultado['status']}):\n• "
                + "\n• ".join(cambios)
            )
        return resultado
    finally:
        cloud_sync_service.marcar_generando(False, es_local=True)


@app.post(
    "/auto-configurar-todo",
    tags=["Motor de Horarios"],
)
@app.post(
    "/auto-configurar",
    tags=["Motor de Horarios"],
)
@app.post(
    "/autoconfigurar",
    tags=["Motor de Horarios"],
)
def auto_configurar_todo(db: Session = Depends(get_db)):
    """
    Pipeline integral de autoconfiguración:
    1. Ajusta topes y conflictos matemáticos de cursos.
    2. Completa cargas JEC para cubrir el 100% de la jornada de los alumnos.
    3. Auto-rellena y equilibra las horas/minutos no lectivos de toda la planta docente.
    4. Resuelve el horario óptimo (CP-SAT 35s).
    5. Compacta ventanas de todos los docentes para maximizar confort (0 ventanas).
    """
    solver_service = TimetableSolverService(db=db)
    cambios_conflictos = solver_service.auto_ajustar_conflictos()
    cambios_jec = solver_service.completar_cargas_jec_automaticas()

    profesores = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
        .all()
    )
    for p in profesores:
        auto_rellenar_horas_profesor(p, db)
    db.commit()

    cloud_sync_service.marcar_generando(True, es_local=True)
    try:
        resultado = solver_service.resolver_y_guardar(max_time_seconds=35, auto_completar_jec=True)
        if resultado["status"] not in ("OPTIMAL", "FEASIBLE"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=resultado["message"],
            )
        compact_res = solver_service.compactar_ventanas_todos()
        resultado["total_ventanas_cerradas"] = compact_res.get("total_ventanas_cerradas", 0)
        resultado["cambios_conflictos"] = cambios_conflictos
        resultado["cambios_jec"] = cambios_jec
        resultado["message"] = "Colegio autoconfigurado y horario generado exitosamente al 100% sin ventanas."
        return resultado
    finally:
        cloud_sync_service.marcar_generando(False, es_local=True)


trabajos_solver: Dict[str, Dict[str, Any]] = {}


def _ejecutar_solver_background(
    job_id: str,
    max_time_seconds: int,
    auto_completar_jec: bool,
    autor_solicitud: Optional[str] = None,
):
    cloud_sync_service.marcar_generando(True, autor=autor_solicitud, es_local=True)
    db = database.SessionLocal()
    try:
        trabajos_solver[job_id]["estado"] = "RUNNING"
        trabajos_solver[job_id]["inicio"] = time.time()
        solver_service = TimetableSolverService(db=db)
        resultado = solver_service.resolver_y_guardar(
            max_time_seconds=max_time_seconds,
            auto_completar_jec=auto_completar_jec
        )
        if resultado.get("status") not in ("OPTIMAL", "FEASIBLE"):
            cloud_sync_service.marcar_generando(False, autor=autor_solicitud, es_local=True)
            trabajos_solver[job_id]["estado"] = "ERROR"
            trabajos_solver[job_id]["error"] = resultado.get("message", "No fue posible generar el horario.")
            trabajos_solver[job_id]["resultado"] = resultado
        else:
            # Liberar candado, invalidar caché y notificar a todos los PCs ANTES de marcar COMPLETED
            cloud_sync_service.marcar_generando(False, autor=autor_solicitud, es_local=True)
            cloud_sync_service.invalidar_cache_horarios()
            nueva_rev = cloud_sync_service.incrementar_revision(
                resumen="Generó un nuevo horario completo",
                autor=autor_solicitud,
                entidad="horarios",
            )
            trabajos_solver[job_id]["revision"] = nueva_rev
            trabajos_solver[job_id]["resultado"] = resultado
            trabajos_solver[job_id]["estado"] = "COMPLETED"
    except Exception as e:
        cloud_sync_service.marcar_generando(False, autor=autor_solicitud, es_local=True)
        trabajos_solver[job_id]["estado"] = "ERROR"
        trabajos_solver[job_id]["error"] = str(e)
    finally:
        db.close()


@app.post(
    "/generar-horario",
    response_model=schemas.GenerarHorarioResponse,
    tags=["Motor de Horarios"],
)
def generar_horario(
    request: Request,
    tiempo_limite_segundos: int = 35,
    auto_completar_jec: bool = True,
    db: Session = Depends(get_db)
):
    """
    Ejecuta el solver de programación por restricciones (Google OR-Tools CP-SAT)
    con el modelo integral para Básica, Media y EPJA.
    Si auto_completar_jec=True, completa automáticamente cualquier déficit de horas
    para que ningún alumno tenga bloques vacíos antes de su hora oficial de salida.
    """
    autor_req = request.headers.get("x-usuario-nombre") or None
    cloud_sync_service.marcar_generando(True, autor=autor_req, es_local=True)
    try:
        solver_service = TimetableSolverService(db=db)
        resultado = solver_service.resolver_y_guardar(
            max_time_seconds=tiempo_limite_segundos,
            auto_completar_jec=auto_completar_jec
        )

        if resultado["status"] not in ("OPTIMAL", "FEASIBLE"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=resultado["message"],
            )

        return resultado
    finally:
        cloud_sync_service.marcar_generando(False, autor=autor_req, es_local=True)


@app.post(
    "/generar-horario-async",
    tags=["Motor de Horarios"],
)
def iniciar_generacion_asincrona(
    request: Request,
    segundos: int = 60,
    auto_completar_jec: bool = True,
):
    """
    Inicia una optimización profunda de combinaciones en segundo plano (ej. 60 segundos)
    evaluando intensivamente miles de opciones sin riesgo de timeout HTTP de red.
    """
    job_id = str(uuid.uuid4())
    autor_req = request.headers.get("x-usuario-nombre") or None
    trabajos_solver[job_id] = {
        "job_id": job_id,
        "estado": "PENDING",
        "duracion_esperada": segundos,
        "inicio": time.time(),
        "resultado": None,
        "revision": None,
        "error": None,
    }
    hilo = threading.Thread(
        target=_ejecutar_solver_background,
        args=(job_id, segundos, auto_completar_jec, autor_req),
        daemon=True,
    )
    hilo.start()
    return {"job_id": job_id, "estado": "RUNNING", "duracion_esperada": segundos}


@app.get(
    "/generar-horario-status/{job_id}",
    tags=["Motor de Horarios"],
)
def consultar_estado_generacion(job_id: str):
    job = trabajos_solver.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Trabajo de optimización no encontrado.")
    segundos_transcurridos = int(time.time() - job["inicio"]) if job.get("inicio") else 0
    return {
        "job_id": job_id,
        "estado": job["estado"],
        "segundos_transcurridos": segundos_transcurridos,
        "duracion_esperada": job.get("duracion_esperada", 60),
        "resultado": job.get("resultado"),
        "revision": job.get("revision"),
        "error": job.get("error"),
    }


@app.post(
    "/cursos/completar-cargas-jec",
    tags=["Cursos"],
)
def completar_cargas_jec(db: Session = Depends(get_db)):
    """
    Completa automáticamente los bloques faltantes de cada curso con sus talleres JEC
    y refuerzos pedagógicos asignados al profesor jefe, alcanzando el 100% de la capacidad
    semanal hasta la hora oficial de salida.
    """
    solver_service = TimetableSolverService(db=db)
    cambios = solver_service.completar_cargas_jec_automaticas()
    return {
        "status": "SUCCESS",
        "message": (
            f"Se completaron las cargas JEC de los cursos ({len(cambios)} asignaciones añadidas)."
            if cambios
            else "Todos los cursos ya cuentan con el 100% de sus bloques completos hasta la hora de salida."
        ),
        "cambios": cambios,
    }


@app.get(
    "/horarios",
    response_model=schemas.GenerarHorarioResponse,
    tags=["Motor de Horarios"],
)
def obtener_horario_actual(db: Session = Depends(get_db)):
    """
    Obtiene el horario generado persistido en la base de datos con tipificación
    de actividades (Clase Regular, Co-Docencia, AR, Electivo, Colaborativo, Ley 20.903).
    Usa caché en RAM vinculado a `sync_estado.revision` para máxima velocidad en la nube.
    """
    rev_actual = None
    try:
        r_rev = db.execute(sa_text("SELECT revision FROM sync_estado WHERE id = 1")).fetchone()
        if r_rev and r_rev[0] is not None:
            rev_actual = int(r_rev[0])
            cached = cloud_sync_service.obtener_cache_horarios(rev_actual)
            if cached is not None:
                return cached
    except Exception:
        rev_actual = None

    horarios_db = db.query(models.HorarioGenerado).all()
    profs_dict = {p.id: p for p in db.query(models.Profesor).all()}
    cursos_dict = {c.id: c for c in db.query(models.Curso).all()}
    cargas_dict = {c.id: c for c in db.query(models.CargaAcademica).all()}
    bandas_dict = {
        b.id: b
        for b in db.query(models.BandaElectiva)
        .options(joinedload(models.BandaElectiva.cursos))
        .all()
    }
    grupos_dict = {
        g.id: g
        for g in db.query(models.GrupoColaborativo)
        .options(joinedload(models.GrupoColaborativo.profesores))
        .all()
    }

    horarios_detallados = []
    for h in horarios_db:
        carga = cargas_dict.get(h.carga_academica_id)
        prof_reg = profs_dict.get(h.profesor_id)
        prof_pie = profs_dict.get(h.profesor_pie_id)
        curso = cursos_dict.get(h.curso_id)

        bnd = bandas_dict.get(h.banda_electiva_id) if h.banda_electiva_id else None
        grp = grupos_dict.get(h.grupo_colaborativo_id) if h.grupo_colaborativo_id else None

        curso_nombre = curso.nombre if curso else "Sin curso (No lectiva)"
        curso_nivel = curso.nivel if curso else "General"
        cursos_ids = [curso.id] if curso else []
        profesores_nombres = []

        if h.tipo_actividad == "CONSEJO_PROFESORES":
            curso_nombre = "Consejo de Profesores (Solo Docentes)"
            curso_nivel = "General"
            cursos_ids = []

        if bnd:
            curso_nombre = " y ".join([c.nombre for c in bnd.cursos])
            es_bnd_epja = bool(bnd.cursos) and all(
                (getattr(c, "nivel", "") == "EPJA" or getattr(c, "jornada", "") == "VESPERTINA")
                for c in bnd.cursos
            )
            curso_nivel = "EPJA" if es_bnd_epja else "Media"
            cursos_ids = [c.id for c in bnd.cursos]

        if grp:
            profesores_nombres = [p.nombre for p in grp.profesores]

        horarios_detallados.append({
            "id": h.id,
            "carga_academica_id": h.carga_academica_id,
            "banda_electiva_id": h.banda_electiva_id,
            "grupo_colaborativo_id": h.grupo_colaborativo_id,
            "dia": h.dia,
            "bloque": h.bloque,
            "posicion_anterior_dia": getattr(h, "posicion_anterior_dia", None),
            "posicion_anterior_bloque": getattr(h, "posicion_anterior_bloque", None),
            "tipo_actividad": h.tipo_actividad or "CLASE_REGULAR",
            "titulo": h.titulo,
            "sala": h.sala,
            "bloque_fijo": bool(getattr(h, "bloque_fijo", False)),
            "asignatura": carga.asignatura if carga else h.titulo,
            "curso_id": curso.id if curso else None,
            "curso_nombre": curso_nombre,
            "curso_nivel": curso_nivel,
            "profesor_regular_id": prof_reg.id if prof_reg else None,
            "profesor_regular_nombre": prof_reg.nombre if prof_reg else None,
            "profesor_pie_id": prof_pie.id if prof_pie else None,
            "profesor_pie_nombre": prof_pie.nombre if prof_pie else None,
            "requiere_pie": h.tipo_actividad in ("CO_DOCENCIA", "AULA_RECURSOS"),
            "cursos_ids": cursos_ids,
            "profesores_nombres": profesores_nombres,
        })

    respuesta = {
        "status": "OPTIMAL" if horarios_detallados else "EMPTY",
        "message": f"Se obtuvieron {len(horarios_detallados)} asignaciones.",
        "total_bloques_programados": len(horarios_detallados),
        "total_cargas": len(cargas_dict) + len(bandas_dict),
        "horarios": horarios_detallados,
    }
    if rev_actual is not None:
        cloud_sync_service.guardar_cache_horarios(rev_actual, respuesta)
    return respuesta


def validar_conflicto_profesor(
    profesor_id: Optional[int],
    dia: str,
    bloque: str,
    db: Session,
    excluir_ids: Optional[List[int]] = None
) -> None:
    """
    Verifica que el profesor no esté asignado en el mismo bloque y día
    (ni como titular, ni en co-docencia PIE, ni en electivos simultáneos).
    """
    if not profesor_id:
        return
    excluir = excluir_ids or []
    prof = db.query(models.Profesor).filter(models.Profesor.id == profesor_id).first()
    nom_profe = prof.nombre if prof else f"Docente #{profesor_id}"

    # 1. Conflicto directo en horario generado (titular o pie)
    query_c = db.query(models.HorarioGenerado).filter(
        models.HorarioGenerado.dia == dia,
        models.HorarioGenerado.bloque == bloque,
        (
            (models.HorarioGenerado.profesor_id == profesor_id) |
            (models.HorarioGenerado.profesor_pie_id == profesor_id)
        )
    )
    if excluir:
        query_c = query_c.filter(models.HorarioGenerado.id.notin_(excluir))
    conflicto = query_c.first()
    if conflicto:
        cur_nom = conflicto.curso.nombre if conflicto.curso else "Actividad docente"
        tit = conflicto.titulo or (conflicto.carga_academica.asignatura if conflicto.carga_academica else "Clase")
        sala_info = f" en {conflicto.sala}" if conflicto.sala else ""
        raise HTTPException(
            status_code=400,
            detail=f"Tope de horario docente: {nom_profe} ya tiene asignada la clase '{tit}' con {cur_nom}{sala_info} el {dia} en el {bloque}."
        )

    # 2. Conflicto en Banda Electiva
    query_banda = (
        db.query(models.BandaElectivaItem)
        .join(models.HorarioGenerado, models.HorarioGenerado.banda_electiva_id == models.BandaElectivaItem.banda_id)
        .filter(
            models.HorarioGenerado.dia == dia,
            models.HorarioGenerado.bloque == bloque,
            models.BandaElectivaItem.profesor_id == profesor_id,
        )
    )
    if excluir:
        query_banda = query_banda.filter(models.HorarioGenerado.id.notin_(excluir))
    banda_item = query_banda.first()
    if banda_item:
        raise HTTPException(
            status_code=400,
            detail=f"Tope de horario docente: {nom_profe} ya está asignado al Electivo '{banda_item.asignatura}' el {dia} en el {bloque}."
        )


def validar_conflicto_curso(
    curso_id: Optional[int],
    dia: str,
    bloque: str,
    db: Session,
    excluir_ids: Optional[List[int]] = None
) -> None:
    """
    Verifica que el curso no tenga otra clase simultánea y que no esté participando
    en electivos simultáneos (Plan Diferenciado 3° y 4° Medio) en ese mismo bloque.
    """
    if not curso_id:
        return
    excluir = excluir_ids or []
    curso = db.query(models.Curso).filter(models.Curso.id == curso_id).first()
    nom_curso = curso.nombre if curso else f"Curso #{curso_id}"

    # 1. Conflicto directo en horario generado con curso_id específico
    query_c = db.query(models.HorarioGenerado).filter(
        models.HorarioGenerado.dia == dia,
        models.HorarioGenerado.bloque == bloque,
        models.HorarioGenerado.curso_id == curso_id,
    )
    if excluir:
        query_c = query_c.filter(models.HorarioGenerado.id.notin_(excluir))
    conflicto = query_c.first()
    if conflicto:
        tit_cur = conflicto.titulo or (conflicto.carga_academica.asignatura if conflicto.carga_academica else "Clase")
        prof_cur = conflicto.profesor.nombre if conflicto.profesor else "Otro docente"
        raise HTTPException(
            status_code=400,
            detail=f"Tope de horario en curso: {nom_curso} ya tiene programada la clase '{tit_cur}' con {prof_cur} el {dia} en el {bloque}."
        )

    # 2. Conflicto con Bandas Electivas simultáneas (Plan Diferenciado 3° y 4° Medio)
    query_bnd = (
        db.query(models.HorarioGenerado, models.BandaElectiva)
        .join(models.BandaElectiva, models.HorarioGenerado.banda_electiva_id == models.BandaElectiva.id)
        .join(models.BandaElectiva.cursos)
        .filter(
            models.HorarioGenerado.dia == dia,
            models.HorarioGenerado.bloque == bloque,
            models.Curso.id == curso_id,
        )
    )
    if excluir:
        query_bnd = query_bnd.filter(models.HorarioGenerado.id.notin_(excluir))
    conflicto_bnd = query_bnd.first()
    if conflicto_bnd:
        hg, bnd = conflicto_bnd
        raise HTTPException(
            status_code=400,
            detail=f"Tope de horario en curso: {nom_curso} no puede recibir clases el {dia} en el {bloque} porque está asignado a los Electivos Simultáneos ({bnd.nombre}). Los estudiantes de {nom_curso} están distribuidos en sus asignaturas electivas."
        )


@app.post(
    "/horarios/asignar-bloque",
    response_model=schemas.HorarioDetalladoItem,
    tags=["Motor de Horarios"],
)
def asignar_bloque_manual(
    req: schemas.AsignarBloqueManualRequest,
    db: Session = Depends(get_db)
):
    """
    Asigna una actividad o bloque manual directamente en el horario generado
    (ej: Trabajo Pedagógico, Turno de Patio, Refuerzo, Clase) sin necesidad
    de re-ejecutar el solver completo.
    """
    prof = db.query(models.Profesor).filter(models.Profesor.id == req.profesor_id).first()
    if not prof:
        raise HTTPException(status_code=404, detail="Profesor no encontrado.")

    curso = db.query(models.Curso).filter(models.Curso.id == req.curso_id).first() if req.curso_id else None

    # Validaciones integrales contra topes horarios (docente y curso/electivos)
    validar_conflicto_profesor(req.profesor_id, req.dia, req.bloque, db)
    validar_conflicto_curso(req.curso_id, req.dia, req.bloque, db)

    nuevo_item = models.HorarioGenerado(
        profesor_id=req.profesor_id,
        curso_id=req.curso_id,
        dia=req.dia,
        bloque=req.bloque,
        tipo_actividad=req.tipo_actividad,
        titulo=req.titulo,
        sala=req.sala or (curso.nombre if curso else "Sala de Profesores"),
    )
    db.add(nuevo_item)
    db.commit()
    db.refresh(nuevo_item)

    # Actualizar desglose en horas/minutos del docente
    auto_rellenar_horas_profesor(prof, db)
    db.commit()

    return {
        "id": nuevo_item.id,
        "dia": nuevo_item.dia,
        "bloque": nuevo_item.bloque,
        "tipo_actividad": nuevo_item.tipo_actividad,
        "titulo": nuevo_item.titulo,
        "sala": nuevo_item.sala,
        "curso_id": nuevo_item.curso_id,
        "curso_nombre": curso.nombre if curso else None,
        "curso_nivel": curso.nivel if curso else None,
        "profesor_regular_id": prof.id,
        "profesor_regular_nombre": prof.nombre,
        "requiere_pie": False,
    }


@app.delete(
    "/horarios/{horario_id}",
    tags=["Motor de Horarios"],
)
def eliminar_bloque_manual(horario_id: int, request: Request, db: Session = Depends(get_db)):
    """
    Elimina un bloque asignado del horario generado sin tocar los demás.
    """
    item = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == horario_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Bloque de horario no encontrado.")

    prof_id = item.profesor_id
    db.delete(item)
    db.commit()

    if prof_id:
        prof = db.query(models.Profesor).filter(models.Profesor.id == prof_id).first()
        if prof:
            auto_rellenar_horas_profesor(prof, db)
            db.commit()

    request.state.sync_delta = {"tipo": "ELIMINAR_BLOQUE", "id": horario_id}
    return {"status": "SUCCESS", "message": "Bloque eliminado del horario correctamente."}


@app.put(
    "/horarios/{horario_id}",
    tags=["Motor de Horarios"],
)
def editar_bloque_manual(
    horario_id: int,
    req: schemas.AsignarBloqueManualRequest,
    db: Session = Depends(get_db)
):
    item = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == horario_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Bloque no encontrado.")

    prof = db.query(models.Profesor).filter(models.Profesor.id == req.profesor_id).first()
    if not prof:
        raise HTTPException(status_code=404, detail="Profesor no encontrado.")

    # Validar choques excluyendo el bloque actual
    validar_conflicto_profesor(req.profesor_id, req.dia, req.bloque, db, excluir_ids=[horario_id])
    validar_conflicto_curso(req.curso_id, req.dia, req.bloque, db, excluir_ids=[horario_id])

    item.profesor_id = req.profesor_id
    item.curso_id = req.curso_id
    item.dia = req.dia
    item.bloque = req.bloque
    item.tipo_actividad = req.tipo_actividad
    item.titulo = req.titulo
    item.sala = req.sala
    db.commit()
    db.refresh(item)
    return {"status": "SUCCESS", "message": "Bloque actualizado correctamente."}


@app.post(
    "/horarios/mover-bloque",
    tags=["Motor de Horarios"],
)
def mover_bloque_manual(
    req: schemas.MoverBloqueRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    item = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == req.horario_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Bloque de horario no encontrado.")

    if item.dia == req.nuevo_dia and item.bloque == req.nuevo_bloque:
        return {"status": "SUCCESS", "message": "El bloque ya se encuentra en esa posición.", "id": item.id}

    prof_id = item.profesor_id or item.profesor_pie_id
    if prof_id:
        validar_conflicto_profesor(prof_id, req.nuevo_dia, req.nuevo_bloque, db, excluir_ids=[item.id])

    if item.curso_id:
        validar_conflicto_curso(item.curso_id, req.nuevo_dia, req.nuevo_bloque, db, excluir_ids=[item.id])

    ant_dia, ant_bloque = item.dia, item.bloque
    item.posicion_anterior_dia = ant_dia
    item.posicion_anterior_bloque = ant_bloque
    item.dia = req.nuevo_dia
    item.bloque = req.nuevo_bloque
    if req.nueva_sala:
        item.sala = req.nueva_sala
    db.commit()
    db.refresh(item)

    request.state.sync_delta = {
        "tipo": "MOVER_BLOQUE",
        "id": item.id,
        "dia": item.dia,
        "bloque": item.bloque,
        "posicion_anterior_dia": item.posicion_anterior_dia,
        "posicion_anterior_bloque": item.posicion_anterior_bloque,
        "sala": item.sala,
    }

    return {
        "status": "SUCCESS",
        "message": f"Bloque reubicado exitosamente de {ant_dia} {ant_bloque.split('(')[0].strip()} a {req.nuevo_dia} {req.nuevo_bloque.split('(')[0].strip()}.",
        "id": item.id,
        "dia": item.dia,
        "bloque": item.bloque,
        "posicion_anterior_dia": item.posicion_anterior_dia,
        "posicion_anterior_bloque": item.posicion_anterior_bloque,
    }


@app.get(
    "/horarios/prechequeo",
    tags=["Motor de Horarios"],
    summary="Pre-chequeo inteligente de factibilidad antes de generar el horario",
)
def prechequeo_horario(db: Session = Depends(get_db)):
    solver_service = TimetableSolverService(db=db)
    return solver_service.diagnosticar_conflictos()


@app.patch(
    "/horarios/{horario_id}/fijar",
    tags=["Motor de Horarios"],
    summary="Fijar o desfijar con candado un bloque del horario para que el solver lo respete al regenerar",
)
def fijar_bloque_horario(
    horario_id: int,
    req: schemas.FijarBloqueRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    item = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == horario_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Bloque de horario no encontrado.")

    nuevo_estado = bool(req.bloque_fijo)
    afectados = [item]

    # Si es una banda electiva simultánea, fijar/desfijar todos los electivos de esa banda en ese mismo bloque
    if item.tipo_actividad == "ELECTIVO" and item.banda_electiva_id:
        afectados = (
            db.query(models.HorarioGenerado)
            .filter(
                models.HorarioGenerado.banda_electiva_id == item.banda_electiva_id,
                models.HorarioGenerado.dia == item.dia,
                models.HorarioGenerado.bloque == item.bloque,
            )
            .all()
        )

    for reg in afectados:
        reg.bloque_fijo = nuevo_estado
    db.commit()

    request.state.sync_delta = {
        "tipo": "FIJAR_BLOQUE",
        "ids": [reg.id for reg in afectados],
        "bloque_fijo": nuevo_estado,
    }

    accion = "fijado con candado" if nuevo_estado else "desfijado"
    return {
        "status": "SUCCESS",
        "id": item.id,
        "bloque_fijo": nuevo_estado,
        "afectados": len(afectados),
        "message": f"Bloque '{item.titulo}' {accion} correctamente.",
    }


@app.post(
    "/horarios/desfijar-todos",
    tags=["Motor de Horarios"],
    summary="Quita el candado a todos los bloques fijados del horario actual",
)
def desfijar_todos_los_bloques(request: Request, db: Session = Depends(get_db)):
    cantidad = (
        db.query(models.HorarioGenerado)
        .filter(models.HorarioGenerado.bloque_fijo == True)
        .update({"bloque_fijo": False})
    )
    db.commit()
    request.state.sync_delta = {"tipo": "DESFIJAR_TODOS"}
    return {
        "status": "SUCCESS",
        "desfijados": cantidad,
        "message": f"Se quitó el candado a {cantidad} bloque(s)." if cantidad else "No había bloques fijados con candado.",
    }


@app.post(
    "/horarios/intercambiar-bloques",
    tags=["Motor de Horarios"],
)
def intercambiar_bloques_manual(
    req: schemas.IntercambiarBloquesRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    item1 = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == req.horario_id_1).first()
    item2 = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == req.horario_id_2).first()
    if not item1 or not item2:
        raise HTTPException(status_code=404, detail="Uno o ambos bloques no fueron encontrados.")

    dia1, bloque1 = item1.dia, item1.bloque
    dia2, bloque2 = item2.dia, item2.bloque
    excluir_ambos = [item1.id, item2.id]

    # 1. Validar que item1 pueda pasar a (dia2, bloque2)
    prof1_id = item1.profesor_id or item1.profesor_pie_id
    if prof1_id:
        validar_conflicto_profesor(prof1_id, dia2, bloque2, db, excluir_ids=excluir_ambos)
    if item1.curso_id:
        validar_conflicto_curso(item1.curso_id, dia2, bloque2, db, excluir_ids=excluir_ambos)

    # 2. Validar que item2 pueda pasar a (dia1, bloque1)
    prof2_id = item2.profesor_id or item2.profesor_pie_id
    if prof2_id:
        validar_conflicto_profesor(prof2_id, dia1, bloque1, db, excluir_ids=excluir_ambos)
    if item2.curso_id:
        validar_conflicto_curso(item2.curso_id, dia1, bloque1, db, excluir_ids=excluir_ambos)

    # Aplicar intercambio de coordenadas y registrar posiciones anteriores
    item1.posicion_anterior_dia = dia1
    item1.posicion_anterior_bloque = bloque1
    item2.posicion_anterior_dia = dia2
    item2.posicion_anterior_bloque = bloque2

    item1.dia = dia2
    item1.bloque = bloque2
    item2.dia = dia1
    item2.bloque = bloque1
    db.commit()

    request.state.sync_delta = {
        "tipo": "INTERCAMBIAR_BLOQUES",
        "id1": item1.id,
        "dia1": item1.dia,
        "bloque1": item1.bloque,
        "posicion_anterior_dia1": dia1,
        "posicion_anterior_bloque1": bloque1,
        "id2": item2.id,
        "dia2": item2.dia,
        "bloque2": item2.bloque,
        "posicion_anterior_dia2": dia2,
        "posicion_anterior_bloque2": bloque2,
    }

    return {
        "status": "SUCCESS",
        "message": f"Bloques intercambiados correctamente entre ({dia1} {bloque1.split('(')[0].strip()}) y ({dia2} {bloque2.split('(')[0].strip()})."
    }


@app.post(
    "/horarios/revertir-bloque",
    tags=["Motor de Horarios"],
)
def revertir_bloque_manual(
    req: schemas.RevertirBloqueRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Restaura un bloque que fue movido o intercambiado de vuelta a su posición previa original.
    """
    item = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == req.horario_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Bloque de horario no encontrado.")

    if not item.posicion_anterior_dia or not item.posicion_anterior_bloque:
        raise HTTPException(
            status_code=400,
            detail="Este bloque no tiene una posición anterior guardada para revertir."
        )

    ant_dia = item.posicion_anterior_dia
    ant_bloque = item.posicion_anterior_bloque

    # Validar que la posición original esté libre actualmente
    prof_id = item.profesor_id or item.profesor_pie_id
    if prof_id:
        validar_conflicto_profesor(prof_id, ant_dia, ant_bloque, db, excluir_ids=[item.id])
    if item.curso_id:
        validar_conflicto_curso(item.curso_id, ant_dia, ant_bloque, db, excluir_ids=[item.id])

    item.dia = ant_dia
    item.bloque = ant_bloque
    item.posicion_anterior_dia = None
    item.posicion_anterior_bloque = None
    db.commit()
    request.state.sync_delta = {
        "tipo": "MOVER_BLOQUE",
        "id": item.id,
        "dia": item.dia,
        "bloque": item.bloque,
        "posicion_anterior_dia": None,
        "posicion_anterior_bloque": None,
    }
    db.refresh(item)

    return {
        "status": "SUCCESS",
        "message": f"Bloque restaurado con éxito a su posición previa ({ant_dia} {ant_bloque.split('(')[0].strip()}).",
        "id": item.id,
        "dia": item.dia,
        "bloque": item.bloque,
    }


@app.post(
    "/horarios/reacomodar-bloque",
    tags=["Motor de Horarios"],
)
def reacomodar_bloque_manual(
    req: schemas.ReacomodarBloqueRequest,
    db: Session = Depends(get_db)
):
    """
    Reubica de forma inteligente un bloque en el mejor espacio disponible de la semana
    sin generar topes de horario en el profesor ni en el curso.
    Prioriza devolverlo a su posición anterior si está disponible.
    """
    item = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.id == req.horario_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Bloque de horario no encontrado.")

    prof_id = item.profesor_id or item.profesor_pie_id
    curso_id = item.curso_id

    # 1. Si tiene posición anterior y está libre, devolverlo allí
    if item.posicion_anterior_dia and item.posicion_anterior_bloque:
        ant_dia = item.posicion_anterior_dia
        ant_bloque = item.posicion_anterior_bloque
        hay_choque = False
        try:
            if prof_id:
                validar_conflicto_profesor(prof_id, ant_dia, ant_bloque, db, excluir_ids=[item.id])
            if curso_id:
                validar_conflicto_curso(curso_id, ant_dia, ant_bloque, db, excluir_ids=[item.id])
        except HTTPException:
            hay_choque = True

        if not hay_choque:
            item.dia = ant_dia
            item.bloque = ant_bloque
            item.posicion_anterior_dia = None
            item.posicion_anterior_bloque = None
            db.commit()
            return {
                "status": "SUCCESS",
                "message": f"Bloque reacomodado en su posición original previa ({ant_dia} {ant_bloque.split('(')[0].strip()}).",
                "dia": ant_dia,
                "bloque": ant_bloque,
            }

    # 2. Buscar en la semana el mejor bloque libre sin colisiones
    dias_semana = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"]
    candidatos = []

    for d in dias_semana:
        for b in BLOQUES_DIURNOS_ORDENADOS:
            if d == item.dia and b == item.bloque:
                continue
            try:
                if prof_id:
                    validar_conflicto_profesor(prof_id, d, b, db, excluir_ids=[item.id])
                if curso_id:
                    validar_conflicto_curso(curso_id, d, b, db, excluir_ids=[item.id])
                candidatos.append((d, b))
            except HTTPException:
                continue

    if not candidatos:
        raise HTTPException(
            status_code=400,
            detail="No se encontró ningún bloque libre simultáneo para el docente y el curso donde reacomodar este bloque sin colisiones."
        )

    # Preferir un día donde el profesor o curso ya tenga clases para consolidar jornada
    dias_prof = {
        h.dia for h in db.query(models.HorarioGenerado).filter(
            (models.HorarioGenerado.profesor_id == prof_id) | (models.HorarioGenerado.profesor_pie_id == prof_id)
        ).all()
    } if prof_id else set()

    candidato_elegido = None
    for d, b in candidatos:
        if d in dias_prof:
            candidato_elegido = (d, b)
            break
    if not candidato_elegido:
        candidato_elegido = candidatos[0]

    ant_d, ant_b = item.dia, item.bloque
    item.dia = candidato_elegido[0]
    item.bloque = candidato_elegido[1]
    db.commit()

    return {
        "status": "SUCCESS",
        "message": f"Bloque reacomodado exitosamente de ({ant_d} {ant_b.split('(')[0].strip()}) a ({candidato_elegido[0]} {candidato_elegido[1].split('(')[0].strip()}).",
        "dia": candidato_elegido[0],
        "bloque": candidato_elegido[1],
    }


@app.post(
    "/solver/consolidar-dias-libres-todos",
    tags=["Motor de Horarios"],
)
def endpoint_consolidar_dias_libres_todos(db: Session = Depends(get_db)):
    """
    Reubica automáticamente horas no lectivas aisladas para liberar días completos
    y otorgar días libres a los docentes según la regla de mitigación de ausentismo.
    """
    solver = TimetableSolverService(db=db)
    res = solver.consolidar_dias_libres_todos()
    return res


@app.get(
    "/auditoria/cumplimiento-normativo",
    tags=["Auditoría Normativa"],
)
def endpoint_auditoria_cumplimiento_normativo(db: Session = Depends(get_db)):
    """
    Evalúa el cumplimiento de las normativas ministeriales chilenas:
    - Ley 20.903 (Carrera Docente y proporción máxima 65/35 de aula)
    - Decreto 170 (Programa de Integración Escolar PIE: Co-Docencia y Trabajo Colaborativo)
    - Planes y Programas MINEDUC & Jornada JEC (cobertura curricular y continuidad)
    - Consejo de Profesores Institucional (Decreto 67: 2 horas semanales para el 100% de la planta)
    """
    service = ComplianceValidatorService(db=db)
    return service.auditar_cumplimiento_general()


@app.get(
    "/recomendaciones-rendimiento",
    tags=["Diagnóstico y Rendimiento"],
    summary="Obtener recomendaciones inteligentes de optimización y salud del horario",
)
def endpoint_recomendaciones_rendimiento(db: Session = Depends(get_db)):
    """
    Analiza el horario generado y la planta docente para emitir recomendaciones de optimización:
    - Mitigación de días cortos (1-3 bloques) para evitar ausentismo
    - Compactación de ventanas y confort docente
    - Saldos de horas no lectivas y proporción Ley 20.903
    - Continuidad pedagógica y bloques dobles de 90 minutos
    - Uso y colisiones en espacios e infraestructura
    """
    service = RecommendationsService(db=db)
    return service.generar_diagnostico_completo()


@app.get(
    "/exportar-excel",
    tags=["Exportación"],
    summary="Descargar Horarios Oficiales en Excel (.xlsx)",
)
def endpoint_exportar_horarios_excel(db: Session = Depends(get_db)):
    """
    Genera y descarga un archivo Microsoft Excel (.xlsx) institucional con 5 pestañas formateadas:
    - Sábana General (todos los bloques consolidada)
    - Horarios por Curso (grillas semanales de 1° Básico a 4° Medio y EPJA)
    - Horarios por Docente (fichas individuales con desglose Ley 20.903)
    - Auditoría Ley 20.903 (fiscalización de proporción 65/35)
    - Planes MINEDUC & PIE (cobertura curricular y Decreto 170)
    """
    exporter = ExcelExportService(db=db)
    stream = exporter.generar_workbook_institucional()
    fecha_hoy = datetime.now().strftime("%Y%m%d_%H%M")
    filename = f"Horarios_Oficiales_Colegio_A_Lafken_{fecha_hoy}.xlsx"

    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Access-Control-Expose-Headers": "Content-Disposition",
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


# =============================================================================
# GESTIÓN DE PERFILES / ESCENARIOS DE HORARIO (VERSIONADO)
# =============================================================================

@app.get(
    "/perfiles-horario",
    response_model=List[schemas.PerfilHorarioResponse],
    tags=["Perfiles de Horario"],
    summary="Listar todas las versiones de horarios guardadas",
)
def listar_perfiles_horario(db: Session = Depends(get_db)):
    total_perfiles = db.query(models.PerfilHorario).count()
    total_horarios = db.query(models.HorarioGenerado).count()
    if total_perfiles == 0 and total_horarios > 0:
        horarios = db.query(models.HorarioGenerado).all()
        items = []
        for h in horarios:
            items.append({
                "carga_academica_id": h.carga_academica_id,
                "profesor_id": h.profesor_id,
                "profesor_pie_id": h.profesor_pie_id,
                "curso_id": h.curso_id,
                "banda_electiva_id": h.banda_electiva_id,
                "grupo_colaborativo_id": h.grupo_colaborativo_id,
                "dia": h.dia,
                "bloque": h.bloque,
                "tipo_actividad": h.tipo_actividad,
                "titulo": h.titulo,
            })
        nuevo_perfil = models.PerfilHorario(
            nombre="Versión Base Oficial (Colegio A-Lafken 2026)",
            descripcion="Horario inicial generado con OR-Tools y optimización de confort.",
            es_activo=True,
            total_bloques=len(items),
            total_ventanas=3,
            score_confort=94.5,
            score_normativa=93.4,
            datos_json=json.dumps(items),
        )
        db.add(nuevo_perfil)
        db.commit()

    return db.query(models.PerfilHorario).order_by(models.PerfilHorario.fecha_creacion.desc()).all()


@app.get(
    "/perfiles-horario/siguiente-version",
    tags=["Perfiles de Horario"],
    summary="Calcula el siguiente número de versión sugerido (menor v1.X y mayor vX.0)",
)
def obtener_siguiente_version_horario(db: Session = Depends(get_db)):
    return {
        "menor": versioning_service.calcular_siguiente_codigo_version(db, tipo_salto="menor"),
        "mayor": versioning_service.calcular_siguiente_codigo_version(db, tipo_salto="mayor"),
    }


@app.post(
    "/perfiles-horario",
    response_model=schemas.PerfilHorarioResponse,
    tags=["Perfiles de Horario"],
    summary="Guardar horario generado actual como una nueva versión (nunca sobrescribe las anteriores)",
)
def guardar_perfil_horario(perfil_in: schemas.PerfilHorarioCreate, db: Session = Depends(get_db)):
    horarios = db.query(models.HorarioGenerado).all()
    if not horarios:
        raise HTTPException(status_code=400, detail="No hay ningún horario generado en el sistema para guardar.")

    items = versioning_service.serializar_horarios_actuales(db)
    total_ventanas, score_conf, score_norm = versioning_service._calcular_metricas_horarios(db, horarios)

    activo_anterior = db.query(models.PerfilHorario).filter(models.PerfilHorario.es_activo == True).first()
    origen_txt = (
        f"Derivado de {getattr(activo_anterior, 'codigo_version', None) or 'v1.0'} ({activo_anterior.nombre})"
        if activo_anterior
        else "Versión inicial"
    )
    codigo_v = (
        perfil_in.codigo_version.strip()
        if perfil_in.codigo_version and perfil_in.codigo_version.strip()
        else versioning_service.calcular_siguiente_codigo_version(db, tipo_salto=perfil_in.tipo_salto)
    )

    db.query(models.PerfilHorario).update({"es_activo": False})

    nuevo_perfil = models.PerfilHorario(
        codigo_version=codigo_v,
        nombre=perfil_in.nombre,
        descripcion=perfil_in.descripcion,
        estado=perfil_in.estado or "BORRADOR",
        notas_cambio=perfil_in.notas_cambio,
        es_automatico=False,
        origen_version=origen_txt,
        es_activo=True,
        total_bloques=len(items),
        total_ventanas=total_ventanas,
        score_confort=score_conf,
        score_normativa=score_norm,
        datos_json=json.dumps(items, ensure_ascii=False),
    )
    db.add(nuevo_perfil)
    db.commit()
    db.refresh(nuevo_perfil)
    return nuevo_perfil


@app.patch(
    "/perfiles-horario/{perfil_id}",
    response_model=schemas.PerfilHorarioResponse,
    tags=["Perfiles de Horario"],
    summary="Actualiza estado, nombre, notas o snapshot de una versión existente",
)
def actualizar_perfil_horario(
    perfil_id: int,
    perfil_upd: schemas.PerfilHorarioUpdate,
    db: Session = Depends(get_db),
):
    perfil = db.query(models.PerfilHorario).filter(models.PerfilHorario.id == perfil_id).first()
    if not perfil:
        raise HTTPException(status_code=404, detail="Versión de horario no encontrada.")

    if perfil_upd.nombre is not None:
        perfil.nombre = perfil_upd.nombre.strip()
    if perfil_upd.descripcion is not None:
        perfil.descripcion = perfil_upd.descripcion.strip()
    if perfil_upd.estado is not None:
        perfil.estado = perfil_upd.estado
        if perfil_upd.estado != "AUTO_RESPALDO":
            perfil.es_automatico = False
    if perfil_upd.notas_cambio is not None:
        perfil.notas_cambio = perfil_upd.notas_cambio.strip()
    if perfil_upd.actualizar_bloques_actuales:
        horarios = db.query(models.HorarioGenerado).all()
        items = versioning_service.serializar_horarios_actuales(db)
        ventanas, confort, normativa = versioning_service._calcular_metricas_horarios(db, horarios)
        perfil.total_bloques = len(items)
        perfil.total_ventanas = ventanas
        perfil.score_confort = confort
        perfil.score_normativa = normativa
        perfil.datos_json = json.dumps(items, ensure_ascii=False)

    db.commit()
    db.refresh(perfil)
    return perfil


@app.get(
    "/perfiles-horario/{perfil_id}/exportar",
    tags=["Perfiles de Horario"],
    summary="Exporta una versión específica como archivo portátil (.horario.json) para compartir con otro PC",
)
def exportar_perfil_portable(perfil_id: int, db: Session = Depends(get_db)):
    try:
        filename, contenido = versioning_service.exportar_perfil_paquete(db=db, perfil_id=perfil_id)
    except ValueError as ve:
        raise HTTPException(status_code=404, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error al exportar la versión: {exc}")

    return Response(
        content=contenido,
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@app.post(
    "/perfiles-horario/importar",
    tags=["Perfiles de Horario"],
    summary="Importa una versión portátil (.horario.json) como nueva versión sin sobrescribir las existentes",
)
def importar_perfil_portable(payload: Dict[str, Any], db: Session = Depends(get_db)):
    contenido_b64 = (payload or {}).get("contenido_base64")
    activar = bool((payload or {}).get("activar_inmediatamente", False))
    if not contenido_b64 or not isinstance(contenido_b64, str):
        raise HTTPException(status_code=400, detail="Falta el archivo de versión (.horario.json) para importar.")
    if "," in contenido_b64:
        contenido_b64 = contenido_b64.split(",", 1)[1]
    try:
        raw_bytes = base64.b64decode(contenido_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Error al decodificar el archivo de versión.")

    try:
        return versioning_service.importar_perfil_paquete(
            db=db,
            contenido_bytes=raw_bytes,
            activar_inmediatamente=activar,
        )
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error al importar versión: {exc}")


@app.post(
    "/perfiles-horario/{perfil_id}/activar",
    tags=["Perfiles de Horario"],
    summary="Restaurar y activar un perfil guardado",
)
def activar_perfil_horario(perfil_id: int, db: Session = Depends(get_db)):
    perfil = db.query(models.PerfilHorario).filter(models.PerfilHorario.id == perfil_id).first()
    if not perfil:
        raise HTTPException(status_code=404, detail="Perfil de horario no encontrado.")

    items = json.loads(perfil.datos_json)

    db.query(models.HorarioGenerado).delete()
    for it in items:
        db.add(models.HorarioGenerado(
            carga_academica_id=it.get("carga_academica_id"),
            profesor_id=it.get("profesor_id"),
            profesor_pie_id=it.get("profesor_pie_id"),
            curso_id=it.get("curso_id"),
            banda_electiva_id=it.get("banda_electiva_id"),
            grupo_colaborativo_id=it.get("grupo_colaborativo_id"),
            dia=it["dia"],
            bloque=it["bloque"],
            tipo_actividad=it.get("tipo_actividad", "CLASE_REGULAR"),
            titulo=it["titulo"],
            sala=it.get("sala"),
            bloque_fijo=bool(it.get("bloque_fijo", False)),
        ))

    db.query(models.PerfilHorario).update({"es_activo": False})
    perfil.es_activo = True
    db.commit()

    return {
        "status": "SUCCESS",
        "message": f"El horario '{perfil.nombre}' ha sido restaurado y activado exitosamente.",
        "perfil_id": perfil.id,
        "nombre": perfil.nombre,
        "total_bloques": len(items),
    }


@app.delete(
    "/perfiles-horario/{perfil_id}",
    tags=["Perfiles de Horario"],
    summary="Eliminar un perfil de horario guardado",
)
def eliminar_perfil_horario(perfil_id: int, db: Session = Depends(get_db)):
    perfil = db.query(models.PerfilHorario).filter(models.PerfilHorario.id == perfil_id).first()
    if not perfil:
        raise HTTPException(status_code=404, detail="Perfil no encontrado.")
    if perfil.es_activo:
        raise HTTPException(status_code=400, detail="No puedes eliminar el perfil que está actualmente activo. Activa otro primero.")
    db.delete(perfil)
    db.commit()
    return {"status": "SUCCESS", "message": f"Perfil '{perfil.nombre}' eliminado correctamente."}


# =============================================================================
# FASE 2: COMPARADOR DE VERSIONES, DOCENTES LIBRES Y SALAS COMPARTIDAS
# =============================================================================
@app.get(
    "/perfiles-horario/comparar",
    tags=["Perfiles de Horario"],
    summary="Compara dos versiones de horario (o una versión vs el horario actual si perfil_b_id=0)",
)
def comparar_perfiles_horario(
    perfil_a_id: int,
    perfil_b_id: int = 0,
    db: Session = Depends(get_db),
):
    perfil_a = db.query(models.PerfilHorario).filter(models.PerfilHorario.id == perfil_a_id).first()
    if not perfil_a:
        raise HTTPException(status_code=404, detail="Perfil A no encontrado.")

    profs_map = {p.id: p.nombre for p in db.query(models.Profesor).all()}
    cursos_map = {c.id: c.nombre for c in db.query(models.Curso).all()}

    items_a_raw = json.loads(perfil_a.datos_json or "[]")
    meta_a = {
        "id": perfil_a.id,
        "nombre": perfil_a.nombre,
        "total_bloques": perfil_a.total_bloques,
        "total_ventanas": perfil_a.total_ventanas,
        "score_confort": perfil_a.score_confort,
        "score_normativa": perfil_a.score_normativa,
    }

    if perfil_b_id == 0:
        horarios_act = db.query(models.HorarioGenerado).all()
        items_b_raw = [
            {
                "carga_academica_id": h.carga_academica_id,
                "profesor_id": h.profesor_id,
                "profesor_pie_id": h.profesor_pie_id,
                "curso_id": h.curso_id,
                "banda_electiva_id": h.banda_electiva_id,
                "grupo_colaborativo_id": h.grupo_colaborativo_id,
                "dia": h.dia,
                "bloque": h.bloque,
                "tipo_actividad": h.tipo_actividad,
                "titulo": h.titulo,
                "sala": h.sala,
            }
            for h in horarios_act
        ]
        meta_b = {
            "id": 0,
            "nombre": "Horario Actual (En pantalla)",
            "total_bloques": len(items_b_raw),
            "total_ventanas": None,
            "score_confort": None,
            "score_normativa": None,
        }
    else:
        perfil_b = db.query(models.PerfilHorario).filter(models.PerfilHorario.id == perfil_b_id).first()
        if not perfil_b:
            raise HTTPException(status_code=404, detail="Perfil B no encontrado.")
        items_b_raw = json.loads(perfil_b.datos_json or "[]")
        meta_b = {
            "id": perfil_b.id,
            "nombre": perfil_b.nombre,
            "total_bloques": perfil_b.total_bloques,
            "total_ventanas": perfil_b.total_ventanas,
            "score_confort": perfil_b.score_confort,
            "score_normativa": perfil_b.score_normativa,
        }

    def construir_mapa_clases(raw_list):
        mapa = {}
        for it in raw_list:
            tipo = it.get("tipo_actividad") or "CLASE_REGULAR"
            if tipo in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA"):
                continue
            dia = it.get("dia") or ""
            bloque = it.get("bloque") or ""
            curso_id = it.get("curso_id")
            prof_id = it.get("profesor_id")
            if curso_id:
                clave = f"C:{curso_id}|{dia}|{bloque}"
                entidad = cursos_map.get(curso_id, f"Curso {curso_id}")
                ambito = "CURSO"
            elif it.get("banda_electiva_id"):
                clave = f"E:{it.get('banda_electiva_id')}:{prof_id}|{dia}|{bloque}"
                entidad = "3° y 4° Medio (Electivos)"
                ambito = "ELECTIVO"
            else:
                clave = f"P:{prof_id}:{tipo}|{dia}|{bloque}"
                entidad = profs_map.get(prof_id, f"Docente {prof_id}")
                ambito = "DOCENTE"

            desc_prof = profs_map.get(prof_id, "Sin docente")
            if it.get("profesor_pie_id"):
                desc_prof += f" + PIE {profs_map.get(it.get('profesor_pie_id'), '')}"

            mapa[clave] = {
                "ambito": ambito,
                "entidad": entidad,
                "dia": dia,
                "bloque": bloque,
                "titulo": it.get("titulo") or "",
                "tipo_actividad": tipo,
                "profesor": desc_prof,
                "sala": it.get("sala") or "",
            }
        return mapa

    mapa_a = construir_mapa_clases(items_a_raw)
    mapa_b = construir_mapa_clases(items_b_raw)

    todas_claves = set(mapa_a.keys()) | set(mapa_b.keys())
    diferencias = []
    agregados = 0
    eliminados = 0
    modificados = 0

    for k in todas_claves:
        a = mapa_a.get(k)
        b = mapa_b.get(k)
        if a and not b:
            eliminados += 1
            diferencias.append({
                "tipo_cambio": "ELIMINADO",
                "ambito": a["ambito"],
                "entidad": a["entidad"],
                "dia": a["dia"],
                "bloque": a["bloque"],
                "antes": f"{a['titulo']} ({a['profesor']})",
                "despues": "— Libre —",
            })
        elif b and not a:
            agregados += 1
            diferencias.append({
                "tipo_cambio": "AGREGADO",
                "ambito": b["ambito"],
                "entidad": b["entidad"],
                "dia": b["dia"],
                "bloque": b["bloque"],
                "antes": "— Libre —",
                "despues": f"{b['titulo']} ({b['profesor']})",
            })
        elif a and b:
            if (a["titulo"], a["profesor"], a["tipo_actividad"]) != (b["titulo"], b["profesor"], b["tipo_actividad"]):
                modificados += 1
                diferencias.append({
                    "tipo_cambio": "MODIFICADO",
                    "ambito": b["ambito"],
                    "entidad": b["entidad"],
                    "dia": b["dia"],
                    "bloque": b["bloque"],
                    "antes": f"{a['titulo']} ({a['profesor']})",
                    "despues": f"{b['titulo']} ({b['profesor']})",
                })

    orden_dias = {"Lunes": 0, "Martes": 1, "Miércoles": 2, "Jueves": 3, "Viernes": 4}
    diferencias.sort(key=lambda x: (x["ambito"] != "CURSO", x["entidad"], orden_dias.get(x["dia"], 9), x["bloque"]))

    return {
        "perfil_a": meta_a,
        "perfil_b": meta_b,
        "resumen": {
            "total_cambios": len(diferencias),
            "agregados": agregados,
            "eliminados": eliminados,
            "modificados": modificados,
        },
        "diferencias": diferencias[:400],
    }


@app.get(
    "/profesores/disponibles",
    tags=["Profesores"],
    summary="Busca qué docentes están libres o en hora no lectiva en un día y bloque específico (para reemplazos rápidos)",
)
def buscar_profesores_disponibles(
    dia: str,
    bloque: str,
    db: Session = Depends(get_db),
):
    profesores = db.query(models.Profesor).order_by(models.Profesor.nombre.asc()).all()
    horarios_dia = db.query(models.HorarioGenerado).filter(models.HorarioGenerado.dia == dia).all()
    grupos_colab = (
        db.query(models.GrupoColaborativo)
        .options(joinedload(models.GrupoColaborativo.profesores))
        .all()
    )
    grupos_map = {g.id: [p.id for p in g.profesores] for g in grupos_colab}
    cursos_map = {c.id: c.nombre for c in db.query(models.Curso).all()}

    bloque_corto = bloque.split("(")[0].strip()

    # Mapear actividades por docente en este día y en este bloque exacto
    actividades_en_bloque = {}
    clases_ese_dia_count = {}

    for h in horarios_dia:
        profs_involucrados = []
        if h.profesor_id:
            profs_involucrados.append(h.profesor_id)
        if h.profesor_pie_id and h.profesor_pie_id not in profs_involucrados:
            profs_involucrados.append(h.profesor_pie_id)
        if h.grupo_colaborativo_id and h.grupo_colaborativo_id in grupos_map:
            for pid in grupos_map[h.grupo_colaborativo_id]:
                if pid not in profs_involucrados:
                    profs_involucrados.append(pid)

        for pid in profs_involucrados:
            clases_ese_dia_count[pid] = clases_ese_dia_count.get(pid, 0) + 1
            if h.bloque == bloque or h.bloque.split("(")[0].strip() == bloque_corto:
                actividades_en_bloque.setdefault(pid, []).append(h)

    no_lectivas_reubicables = {"LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS", "REUNION_COORDINACION", "DISPONIBILIDAD_REEMPLAZO"}

    disponibles_en_colegio = []
    disponibles_sin_clases_dia = []
    en_no_lectiva = []
    ocupados = []
    no_disponibles = []

    for p in profesores:
        # Revisar bloques_no_disponibles explícitos
        esta_bloqueado = False
        if getattr(p, "bloques_no_disponibles", None):
            for item in p.bloques_no_disponibles.split(","):
                if "|" in item:
                    d_exc, b_exc = item.split("|", 1)
                    d_exc, b_exc = d_exc.strip(), b_exc.strip()
                    if d_exc == dia and (
                        bloque.startswith(b_exc + " ")
                        or bloque.startswith(b_exc + "(")
                        or bloque_corto == b_exc
                    ):
                        esta_bloqueado = True
                        break

        acts = actividades_en_bloque.get(p.id, [])
        blq_dia = clases_ese_dia_count.get(p.id, 0)

        ficha = {
            "id": p.id,
            "nombre": p.nombre,
            "tipo": p.tipo,
            "jornada_laboral": getattr(p, "jornada_laboral", "COMPLETA") or "COMPLETA",
            "horas_contrato": p.horas_contrato,
            "bloques_ese_dia": blq_dia,
            "en_colegio_ese_dia": blq_dia > 0,
            "actividad_actual": None,
            "tipo_actividad": None,
            "sala": None,
        }

        if acts:
            act0 = acts[0]
            curso_nom = cursos_map.get(act0.curso_id) if act0.curso_id else None
            ficha["actividad_actual"] = f"{act0.titulo}" + (f" ({curso_nom})" if curso_nom else "")
            ficha["tipo_actividad"] = act0.tipo_actividad
            ficha["sala"] = act0.sala
            if all(a.tipo_actividad in no_lectivas_reubicables for a in acts):
                en_no_lectiva.append(ficha)
            else:
                ocupados.append(ficha)
        elif esta_bloqueado:
            ficha["actividad_actual"] = "Bloque marcado como no disponible en su ficha"
            no_disponibles.append(ficha)
        elif blq_dia > 0:
            disponibles_en_colegio.append(ficha)
        else:
            disponibles_sin_clases_dia.append(ficha)

    return {
        "dia": dia,
        "bloque": bloque,
        "resumen": {
            "disponibles_en_colegio": len(disponibles_en_colegio),
            "disponibles_sin_clases_dia": len(disponibles_sin_clases_dia),
            "en_no_lectiva": len(en_no_lectiva),
            "ocupados": len(ocupados),
            "no_disponibles": len(no_disponibles),
        },
        "disponibles_en_colegio": disponibles_en_colegio,
        "disponibles_sin_clases_dia": disponibles_sin_clases_dia,
        "en_no_lectiva": en_no_lectiva,
        "ocupados": ocupados,
        "no_disponibles": no_disponibles,
    }


@app.get("/salas", response_model=List[schemas.SalaCompartidaResponse], tags=["Salas Compartidas"])
def listar_salas_compartidas(db: Session = Depends(get_db)):
    return db.query(models.SalaCompartida).order_by(models.SalaCompartida.nombre.asc()).all()


@app.post("/salas", response_model=schemas.SalaCompartidaResponse, status_code=201, tags=["Salas Compartidas"])
def crear_sala_compartida(sala_in: schemas.SalaCompartidaCreate, db: Session = Depends(get_db)):
    existente = db.query(models.SalaCompartida).filter(models.SalaCompartida.nombre == sala_in.nombre.strip()).first()
    if existente:
        raise HTTPException(status_code=400, detail=f"Ya existe una sala compartida llamada '{sala_in.nombre}'.")
    nueva = models.SalaCompartida(
        nombre=sala_in.nombre.strip(),
        capacidad_simultanea=sala_in.capacidad_simultanea,
        activa=sala_in.activa,
    )
    db.add(nueva)
    db.commit()
    db.refresh(nueva)
    return nueva


@app.put("/salas/{sala_id}", response_model=schemas.SalaCompartidaResponse, tags=["Salas Compartidas"])
def actualizar_sala_compartida(sala_id: int, sala_in: schemas.SalaCompartidaCreate, db: Session = Depends(get_db)):
    sala = db.query(models.SalaCompartida).filter(models.SalaCompartida.id == sala_id).first()
    if not sala:
        raise HTTPException(status_code=404, detail="Sala no encontrada.")
    sala.nombre = sala_in.nombre.strip()
    sala.capacidad_simultanea = sala_in.capacidad_simultanea
    sala.activa = sala_in.activa
    db.commit()
    db.refresh(sala)
    return sala


@app.delete("/salas/{sala_id}", tags=["Salas Compartidas"])
def eliminar_sala_compartida(sala_id: int, db: Session = Depends(get_db)):
    sala = db.query(models.SalaCompartida).filter(models.SalaCompartida.id == sala_id).first()
    if not sala:
        raise HTTPException(status_code=404, detail="Sala no encontrada.")
    db.delete(sala)
    db.commit()
    return {"status": "SUCCESS", "message": f"Sala '{sala.nombre}' eliminada."}


# =============================================================================
# SEED DEMO DATA (Datos reales de cursos.md: Colegio A-Lafken Pre-Kínder a 4° Medio)
# =============================================================================
@app.post(
    "/seed-demo-data",
    tags=["Utilidades"],
)
def poblar_datos_de_prueba(db: Session = Depends(get_db)):
    """
    Puebla la base de datos con la nómina docente y malla curricular oficial de cursos.md (Colegio A-Lafken):
    - 14 Cursos (Pre-Kínder a 4° Medio, 1 curso por nivel sin letras A/B).
    - 31 Docentes reales (24 Regulares + 7 Educadoras PIE del Programa de Integración Escolar).
    - 3 Bandas de Electivos simultáneos (6 bloques semanales cada una = 18 bloques) compartidas entre 3° y 4° Medio:
      * Banda Electivo 1: Participación y Argumentación, Biología Molecular, Artes Visuales Audiovisuales y Multimedia.
      * Banda Electivo 2: Comprensión Histórica del Presente, Pensamiento Computacional.
      * Banda Electivo 3: Ciencias del Ejercicio Físico y Deportivo, Interpretación Musical.
    """
    # 1. Limpiar todas las tablas y relaciones intermedias
    db.query(models.HorarioGenerado).delete()
    db.execute(models.banda_electiva_cursos.delete())
    db.execute(models.grupo_colaborativo_profesores.delete())
    db.query(models.BandaElectivaItem).delete()
    db.query(models.BandaElectiva).delete()
    db.query(models.GrupoColaborativo).delete()
    db.query(models.CargaAcademica).delete()
    db.query(models.Curso).delete()
    db.query(models.Profesor).delete()
    db.query(models.Materia).delete()
    db.commit()

    # 2. Catálogo de Materias Oficiales (según cursos.md)
    materias_data = [
        {"nombre": "Lenguaje y Comunicación", "area": "Humanista"},
        {"nombre": "Lengua y Literatura", "area": "Humanista"},
        {"nombre": "Lenguaje y Literatura", "area": "Humanista"},
        {"nombre": "Lenguaje: Idioma Extranjero Inglés", "area": "Idiomas"},
        {"nombre": "Matemática", "area": "Científica"},
        {"nombre": "Ciencias Naturales", "area": "Científica"},
        {"nombre": "Ciencias Naturales: Biología", "area": "Científica"},
        {"nombre": "Ciencias Naturales: Química", "area": "Científica"},
        {"nombre": "Ciencias Naturales: Física", "area": "Científica"},
        {"nombre": "Ciencias para la Ciudadanía", "area": "Científica"},
        {"nombre": "Historia, Geografía y Cs. Sociales", "area": "Humanista"},
        {"nombre": "Educación Ciudadana", "area": "Humanista"},
        {"nombre": "Filosofía", "area": "Humanista"},
        {"nombre": "Educación Física y Salud", "area": "Deportiva"},
        {"nombre": "Música", "area": "Artística"},
        {"nombre": "Artes Visuales", "area": "Artística"},
        {"nombre": "Tecnología", "area": "Tecnológica"},
        {"nombre": "Orientación", "area": "Formación"},
        {"nombre": "Consejo de Curso", "area": "Formación"},
        {"nombre": "Orientación y Consejo de Curso", "area": "Formación"},
        {"nombre": "Tecnología / Orientación", "area": "Formación"},
        {"nombre": "Taller PAES", "area": "Científica"},
        # Electivos 3° y 4° Medio
        {"nombre": "Comprensión Histórica del Presente", "area": "Humanista"},
        {"nombre": "Pensamiento Computacional", "area": "Tecnológica"},
        {"nombre": "Participación y Argumentación", "area": "Humanista"},
        {"nombre": "Biología Molecular", "area": "Científica"},
        {"nombre": "Ciencias del ejercicio físico y deportivo", "area": "Deportiva"},
        {"nombre": "Interpretación Musical", "area": "Artística"},
        {"nombre": "Artes Visuales, Audiovisuales y Multimedia", "area": "Artística"},
        # Parvularia
        {"nombre": "Pensamiento Matemático Infantil", "area": "Científica"},
        {"nombre": "Lenguaje Verbal y Fomento Lector", "area": "Humanista"},
        {"nombre": "Exploración del Entorno Natural", "area": "Científica"},
        {"nombre": "Lenguaje Artístico Infantil", "area": "Artística"},
        {"nombre": "Convivencia y Ciudadanía Infantil", "area": "Humanista"},
        {"nombre": "Motricidad y Hábitos", "area": "Deportiva"},
    ]
    for m in materias_data:
        db.add(models.Materia(**m))
    db.commit()

    # 3. Planta Docente de demostración (datos ficticios anonimizados)
    profesores_data = [
        # --- Educación Media y 2° Ciclo Básica ---
        {"nombre": "Docente Lenguaje Media", "tipo": "Regular", "horas_contrato": 34, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Inglés (Jefatura 3°M)", "tipo": "Regular", "horas_contrato": 30, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Matemática Media (Jefatura 1°M)", "tipo": "Regular", "horas_contrato": 30, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Ciencias (Jefatura 6°B)", "tipo": "Regular", "horas_contrato": 34, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Ciencias Naturales y Física", "tipo": "Regular", "horas_contrato": 30, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Educación Física (Jefatura 4°M)", "tipo": "Regular", "horas_contrato": 32, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Historia y Ed. Ciudadana (Jefatura 2°M)", "tipo": "Regular", "horas_contrato": 32, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Filosofía e Historia Media", "tipo": "Regular", "horas_contrato": 36, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Tecnología y Computación", "tipo": "Regular", "horas_contrato": 22, "horas_ley_20903": 3, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Música", "tipo": "Regular", "horas_contrato": 34, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Artes Visuales", "tipo": "Regular", "horas_contrato": 14, "horas_ley_20903": 2, "horas_coordinacion": 1, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None, "asiste_consejo_profesores": False},
        {"nombre": "Docente Religión / Orientación", "tipo": "Regular", "horas_contrato": 12, "horas_ley_20903": 2, "horas_coordinacion": 1, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Inglés Básica", "tipo": "Regular", "horas_contrato": 34, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Matemática 2° Ciclo (Jefatura 7°B)", "tipo": "Regular", "horas_contrato": 36, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Lenguaje 2° Ciclo (Jefatura 8°B)", "tipo": "Regular", "horas_contrato": 30, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},

        # --- Educación Básica 1° y 2° Ciclo ---
        {"nombre": "Docente General Básica A", "tipo": "Regular", "horas_contrato": 28, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente General Básica B", "tipo": "Regular", "horas_contrato": 24, "horas_ley_20903": 3, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Básica (Jefatura 4°B)", "tipo": "Regular", "horas_contrato": 30, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Básica (Jefatura 3°B)", "tipo": "Regular", "horas_contrato": 26, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente General Básica C", "tipo": "Regular", "horas_contrato": 20, "horas_ley_20903": 3, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Básica (Jefatura 2°B)", "tipo": "Regular", "horas_contrato": 36, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Docente Básica (Jefatura 1°B)", "tipo": "Regular", "horas_contrato": 36, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},

        # --- Educación Parvularia (Pre-Kínder y Kínder) ---
        {"nombre": "Educadora Kínder (Mañana)", "tipo": "Regular", "horas_contrato": 34, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 4, "jornada_laboral": "MAÑANA", "bloques_no_disponibles": "Miércoles|Bloque 8,Miércoles|Bloque 9,Miércoles|Bloque 10,Jueves|Bloque 8,Jueves|Bloque 9,Viernes|Bloque 7,Viernes|Bloque 8,Viernes|Bloque 9,Viernes|Bloque 10"},
        {"nombre": "Educadora Pre-Kínder (Tarde)", "tipo": "Regular", "horas_contrato": 30, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 4, "jornada_laboral": "TARDE", "bloques_no_disponibles": "Viernes|Bloque 1,Viernes|Bloque 2,Viernes|Bloque 3,Viernes|Bloque 4,Viernes|Bloque 5,Viernes|Bloque 6"},

        # --- Educadoras Programa de Integración Escolar PIE ---
        {"nombre": "Educadora PIE 1°M y 2°M", "tipo": "PIE", "horas_contrato": 34, "horas_ley_20903": 5, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 4, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Educadora PIE 7°B y 8°B", "tipo": "PIE", "horas_contrato": 30, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Educadora PIE 5°B y 6°B (Jefatura 5°B)", "tipo": "PIE", "horas_contrato": 32, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Educadora PIE 3°M y 4°M", "tipo": "PIE", "horas_contrato": 24, "horas_ley_20903": 3, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Educadora PIE 3°B y 4°B", "tipo": "PIE", "horas_contrato": 24, "horas_ley_20903": 3, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 2, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Educadora PIE 1°B y 2°B", "tipo": "PIE", "horas_contrato": 32, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
        {"nombre": "Educadora PIE Parvularia", "tipo": "PIE", "horas_contrato": 28, "horas_ley_20903": 4, "horas_coordinacion": 2, "horas_atencion_apoderados": 1, "horas_trabajo_pedagogico": 3, "jornada_laboral": "COMPLETA", "bloques_no_disponibles": None},
    ]

    p_map = {}
    for p_info in profesores_data:
        p_obj = models.Profesor(**p_info)
        db.add(p_obj)
        db.flush()
        p_map[p_info["nombre"]] = p_obj.id

    # 4. 14 Cursos únicos: NT1 Pre-Kínder a 4° Medio (1 por nivel, sin A ni B)
    cursos_data = [
        {"nombre": "NT1 Pre-Kínder", "nivel": "Parvularia", "jornada": "TARDE"},
        {"nombre": "NT2 Kínder", "nivel": "Parvularia", "jornada": "MAÑANA"},
        {"nombre": "1° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "2° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "3° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "4° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "5° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "6° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "7° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "8° Básico", "nivel": "Basica", "jornada": "COMPLETA"},
        {"nombre": "1° Medio", "nivel": "Media", "jornada": "COMPLETA"},
        {"nombre": "2° Medio", "nivel": "Media", "jornada": "COMPLETA"},
        {"nombre": "3° Medio", "nivel": "Media", "jornada": "COMPLETA"},
        {"nombre": "4° Medio", "nivel": "Media", "jornada": "COMPLETA"},
        {"nombre": "EPJA Nivel 1", "nivel": "EPJA", "jornada": "VESPERTINA", "sala": "Sala EPJA 1"},
        {"nombre": "EPJA Nivel 2", "nivel": "EPJA", "jornada": "VESPERTINA", "sala": "Sala EPJA 2"},
    ]
    c_map = {}
    cursos_objs = []
    for c_info in cursos_data:
        c_obj = models.Curso(**c_info)
        db.add(c_obj)
        db.flush()
        c_map[c_info["nombre"]] = c_obj.id
        cursos_objs.append(c_obj)

    # Alias cortos para legibilidad
    P_GAULE = p_map["Docente Lenguaje Media"]
    P_CARRASCO = p_map["Docente Inglés (Jefatura 3°M)"]
    P_FUENTES = p_map["Docente Matemática Media (Jefatura 1°M)"]
    P_CARRILLO = p_map["Docente Ciencias (Jefatura 6°B)"]
    P_RODRIGUEZ = p_map["Docente Ciencias Naturales y Física"]
    P_BRAVO = p_map["Docente Educación Física (Jefatura 4°M)"]
    P_VERDUGO = p_map["Docente Historia y Ed. Ciudadana (Jefatura 2°M)"]
    P_LLEVENES = p_map["Docente Filosofía e Historia Media"]
    P_ALARCON = p_map["Docente Tecnología y Computación"]
    P_LAVANDEROS = p_map["Docente Música"]
    P_ALEGRIA = p_map["Docente Artes Visuales"]
    P_HERMOSILLA = p_map["Docente Religión / Orientación"]
    P_UTRERAS = p_map["Docente Inglés Básica"]
    P_FAUNDEZ = p_map["Docente Matemática 2° Ciclo (Jefatura 7°B)"]
    P_ALBORNOZ = p_map["Docente Lenguaje 2° Ciclo (Jefatura 8°B)"]
    P_PCONTRERAS = p_map["Docente General Básica A"]
    P_OPAZO = p_map["Docente General Básica B"]
    P_SRAIN = p_map["Docente Básica (Jefatura 4°B)"]
    P_ORTIZ = p_map["Docente Básica (Jefatura 3°B)"]
    P_SCONTRERAS = p_map["Docente General Básica C"]
    P_GACITUA = p_map["Docente Básica (Jefatura 2°B)"]
    P_NEIRA = p_map["Docente Básica (Jefatura 1°B)"]
    P_LEMUS = p_map["Educadora Kínder (Mañana)"]
    P_DUNN = p_map["Educadora Pre-Kínder (Tarde)"]

    PIE_REYES = p_map["Educadora PIE 1°M y 2°M"]
    PIE_JEREZ = p_map["Educadora PIE 7°B y 8°B"]
    PIE_BARRIENTOS = p_map["Educadora PIE 5°B y 6°B (Jefatura 5°B)"]
    PIE_PALMA = p_map["Educadora PIE 3°M y 4°M"]
    PIE_MUNOZ = p_map["Educadora PIE 3°B y 4°B"]
    PIE_CASTEL = p_map["Educadora PIE 1°B y 2°B"]
    PIE_ZENTENO = p_map["Educadora PIE Parvularia"]

    # 5. Cargas Académicas exactas por curso según cursos.md
    cargas_list = [
        # --- PARVULARIA ---
        # NT2 Kínder (Mañana - 30 bloques de 45m -> 6 blq Lun-Vie 13:10)
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_LEMUS, "profesor_pie_id": PIE_ZENTENO, "asignatura": "Lenguaje Verbal y Fomento Lector", "bloques_totales": 6, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_LEMUS, "profesor_pie_id": PIE_ZENTENO, "asignatura": "Pensamiento Matemático Infantil", "bloques_totales": 5, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_LEMUS, "profesor_pie_id": None, "asignatura": "Exploración del Entorno Natural", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_LEMUS, "profesor_pie_id": None, "asignatura": "Lenguaje Artístico Infantil", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_LEMUS, "profesor_pie_id": None, "asignatura": "Convivencia y Ciudadanía Infantil", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_LEMUS, "profesor_pie_id": None, "asignatura": "Taller de Autonomía y Hábitos Infantiles", "bloques_totales": 8, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT2 Kínder"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Psicomotricidad Parvularia", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # NT1 Pre-Kínder (Tarde - 20 bloques de 45m -> 4 blq Lun-Vie 16:55)
        {"curso_id": c_map["NT1 Pre-Kínder"], "profesor_regular_id": P_DUNN, "profesor_pie_id": PIE_ZENTENO, "asignatura": "Lenguaje Verbal y Fomento Lector", "bloques_totales": 4, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["NT1 Pre-Kínder"], "profesor_regular_id": P_DUNN, "profesor_pie_id": PIE_ZENTENO, "asignatura": "Pensamiento Matemático Infantil", "bloques_totales": 4, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["NT1 Pre-Kínder"], "profesor_regular_id": P_DUNN, "profesor_pie_id": None, "asignatura": "Exploración del Entorno Natural", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT1 Pre-Kínder"], "profesor_regular_id": P_DUNN, "profesor_pie_id": None, "asignatura": "Lenguaje Artístico Infantil", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT1 Pre-Kínder"], "profesor_regular_id": P_DUNN, "profesor_pie_id": None, "asignatura": "Convivencia y Ciudadanía Infantil", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["NT1 Pre-Kínder"], "profesor_regular_id": P_DUNN, "profesor_pie_id": None, "asignatura": "Taller de Juego y Psicomotricidad Infantil", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 1° BÁSICO (30 bloques de 45m = 22h 30m -> 6 blq Lun-Jue 13:10 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": PIE_CASTEL, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 8, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": PIE_CASTEL, "asignatura": "Matemática", "bloques_totales": 6, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_PCONTRERAS, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": None, "asignatura": "Tecnología / Orientación", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 2° BÁSICO (30 bloques de 45m = 22h 30m -> 6 blq Lun-Jue 13:10 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": PIE_CASTEL, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 8, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": PIE_CASTEL, "asignatura": "Matemática", "bloques_totales": 6, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_PCONTRERAS, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Básico"], "profesor_regular_id": P_GACITUA, "profesor_pie_id": None, "asignatura": "Tecnología / Orientación", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 3° BÁSICO (38 bloques de 45m = 28h 30m -> 8 blq Lun-Jue 15:25 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_ORTIZ, "profesor_pie_id": PIE_MUNOZ, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 8, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_SRAIN, "profesor_pie_id": PIE_MUNOZ, "asignatura": "Matemática", "bloques_totales": 8, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_SRAIN, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_SCONTRERAS, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_PCONTRERAS, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_SCONTRERAS, "profesor_pie_id": None, "asignatura": "Orientación", "bloques_totales": 1, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 1, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 4° BÁSICO (38 bloques de 45m = 28h 30m -> 8 blq Lun-Jue 15:25 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_ORTIZ, "profesor_pie_id": PIE_MUNOZ, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 8, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_SRAIN, "profesor_pie_id": PIE_MUNOZ, "asignatura": "Matemática", "bloques_totales": 8, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_SRAIN, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_SCONTRERAS, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_PCONTRERAS, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_NEIRA, "profesor_pie_id": None, "asignatura": "Orientación", "bloques_totales": 1, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 1, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 5° BÁSICO (38 bloques de 45m = 28h 30m -> 8 blq Lun-Jue 15:25 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_FAUNDEZ, "profesor_pie_id": PIE_BARRIENTOS, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_ALBORNOZ, "profesor_pie_id": PIE_BARRIENTOS, "asignatura": "Matemática", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_CARRILLO, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_VERDUGO, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_PCONTRERAS, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": PIE_BARRIENTOS, "profesor_pie_id": None, "asignatura": "Orientación", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["5° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 6° BÁSICO (38 bloques de 45m = 28h 30m -> 8 blq Lun-Jue 15:25 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_FAUNDEZ, "profesor_pie_id": PIE_BARRIENTOS, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_ALBORNOZ, "profesor_pie_id": PIE_BARRIENTOS, "asignatura": "Matemática", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_CARRILLO, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_VERDUGO, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_PCONTRERAS, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_OPAZO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_CARRILLO, "profesor_pie_id": None, "asignatura": "Orientación", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["6° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 7° BÁSICO (38 bloques de 45m = 28h 30m -> 8 blq Lun-Jue 15:25 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_FAUNDEZ, "profesor_pie_id": PIE_JEREZ, "asignatura": "Lengua y Literatura", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_ALARCON, "profesor_pie_id": PIE_JEREZ, "asignatura": "Matemática", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_VERDUGO, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_FAUNDEZ, "profesor_pie_id": None, "asignatura": "Orientación y Consejo de Curso", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["7° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 8° BÁSICO (38 bloques de 45m = 28h 30m -> 8 blq Lun-Jue 15:25 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_FAUNDEZ, "profesor_pie_id": PIE_JEREZ, "asignatura": "Lenguaje y Comunicación", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_ALBORNOZ, "profesor_pie_id": PIE_JEREZ, "asignatura": "Matemática", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias Naturales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_ALBORNOZ, "profesor_pie_id": None, "asignatura": "Orientación y Consejo de Curso", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["8° Básico"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 1° MEDIO (42 bloques de 45m = 31h 30m -> 9 blq Lun-Jue 16:10 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_GAULE, "profesor_pie_id": PIE_REYES, "asignatura": "Lengua y Literatura", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_FUENTES, "profesor_pie_id": PIE_REYES, "asignatura": "Matemática", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_CARRILLO, "profesor_pie_id": None, "asignatura": "Ciencias Naturales: Biología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias Naturales: Química", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias Naturales: Física", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_FUENTES, "profesor_pie_id": None, "asignatura": "Orientación y Consejo de Curso", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["1° Medio"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 2° MEDIO (42 bloques de 45m = 31h 30m -> 9 blq Lun-Jue 16:10 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_GAULE, "profesor_pie_id": PIE_REYES, "asignatura": "Lengua y Literatura", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_FUENTES, "profesor_pie_id": PIE_REYES, "asignatura": "Matemática", "bloques_totales": 7, "bloques_co_docencia": 2, "bloques_aula_recursos": 1, "requiere_pie": True},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_CARRILLO, "profesor_pie_id": None, "asignatura": "Ciencias Naturales: Biología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias Naturales: Química", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias Naturales: Física", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_VERDUGO, "profesor_pie_id": None, "asignatura": "Historia, Geografía y Cs. Sociales", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 4, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_LAVANDEROS, "profesor_pie_id": None, "asignatura": "Música", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_UTRERAS, "profesor_pie_id": None, "asignatura": "Artes Visuales", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_VERDUGO, "profesor_pie_id": None, "asignatura": "Orientación", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["2° Medio"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Tecnología", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 3° MEDIO (24 blq Plan Común + 18 blq Electivos = 42 bloques de 45m = 31h 30m -> 9 blq Lun-Jue 16:10 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_GAULE, "profesor_pie_id": PIE_PALMA, "asignatura": "Lenguaje y Literatura", "bloques_totales": 4, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_FUENTES, "profesor_pie_id": PIE_PALMA, "asignatura": "Matemática", "bloques_totales": 4, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_RODRIGUEZ, "profesor_pie_id": None, "asignatura": "Ciencias para la Ciudadanía", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Educación Ciudadana", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Filosofía", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_HERMOSILLA, "profesor_pie_id": None, "asignatura": "Taller PAES", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["3° Medio"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Orientación y Consejo de Curso", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},

        # --- 4° MEDIO (24 blq Plan Común + 18 blq Electivos = 42 bloques de 45m = 31h 30m -> 9 blq Lun-Jue 16:10 y 6 blq Vie 13:00) ---
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_GAULE, "profesor_pie_id": PIE_PALMA, "asignatura": "Lenguaje y Literatura", "bloques_totales": 4, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_FUENTES, "profesor_pie_id": PIE_PALMA, "asignatura": "Matemática", "bloques_totales": 4, "bloques_co_docencia": 2, "bloques_aula_recursos": 0, "requiere_pie": True},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_CARRASCO, "profesor_pie_id": None, "asignatura": "Lenguaje: Idioma Extranjero Inglés", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_CARRILLO, "profesor_pie_id": None, "asignatura": "Ciencias para la Ciudadanía", "bloques_totales": 3, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Educación Física y Salud", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_VERDUGO, "profesor_pie_id": None, "asignatura": "Educación Ciudadana", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_LLEVENES, "profesor_pie_id": None, "asignatura": "Filosofía", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_HERMOSILLA, "profesor_pie_id": None, "asignatura": "Taller PAES", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
        {"curso_id": c_map["4° Medio"], "profesor_regular_id": P_BRAVO, "profesor_pie_id": None, "asignatura": "Orientación y Consejo de Curso", "bloques_totales": 2, "bloques_co_docencia": 0, "bloques_aula_recursos": 0, "requiere_pie": False},
    ]

    for cg in cargas_list:
        db.add(models.CargaAcademica(**cg))
    db.commit()

    # 6. 3 Bandas Electivas de 6 Bloques Semanales (Los 7 electivos reales de 3° y 4° Medio en cursos.md)
    c3m = next(c for c in cursos_objs if c.nombre == "3° Medio")
    c4m = next(c for c in cursos_objs if c.nombre == "4° Medio")

    banda_1 = models.BandaElectiva(
        nombre="Banda Electivo 1 (3° y 4° Medio)",
        bloques_semanales=6,
        preferencia_horario="PRIMERA_HORA",
        cursos=[c3m, c4m],
    )
    banda_2 = models.BandaElectiva(
        nombre="Banda Electivo 2 (3° y 4° Medio)",
        bloques_semanales=6,
        preferencia_horario="LIBRE",
        cursos=[c3m, c4m],
    )
    banda_3 = models.BandaElectiva(
        nombre="Banda Electivo 3 (3° y 4° Medio)",
        bloques_semanales=6,
        preferencia_horario="ULTIMA_HORA",
        cursos=[c3m, c4m],
    )
    db.add_all([banda_1, banda_2, banda_3])
    db.flush()

    electivos_items = [
        # Banda Electivo 1 (6 bloques/semana)
        {"banda_id": banda_1.id, "profesor_id": P_GAULE, "asignatura": "Participación y Argumentación", "sala": "Sala Humanista 3°M"},
        {"banda_id": banda_1.id, "profesor_id": P_CARRILLO, "asignatura": "Biología Molecular", "sala": "Laboratorio de Ciencias"},
        {"banda_id": banda_1.id, "profesor_id": P_ALEGRIA, "asignatura": "Artes Visuales, Audiovisuales y Multimedia", "sala": "Taller de Artes"},

        # Banda Electivo 2 (6 bloques/semana)
        {"banda_id": banda_2.id, "profesor_id": P_LLEVENES, "asignatura": "Comprensión Histórica del Presente", "sala": "Sala Humanista 4°M"},
        {"banda_id": banda_2.id, "profesor_id": P_ALARCON, "asignatura": "Pensamiento Computacional", "sala": "Laboratorio de Informática / Enlaces"},

        # Banda Electivo 3 (6 bloques/semana)
        {"banda_id": banda_3.id, "profesor_id": P_BRAVO, "asignatura": "Ciencias del ejercicio físico y deportivo", "sala": "Gimnasio Techado / Cancha"},
        {"banda_id": banda_3.id, "profesor_id": P_LAVANDEROS, "asignatura": "Interpretación Musical", "sala": "Sala de Música y Sonido"},
    ]
    for item in electivos_items:
        db.add(models.BandaElectivaItem(**item))
    db.commit()

    # 7. Equipos de Trabajo Colaborativo (Decreto 170) según distribución oficial de grupos
    profs_parv = db.query(models.Profesor).filter(models.Profesor.id.in_([P_LEMUS, P_DUNN, PIE_ZENTENO])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo NT1 y NT2 (Parvularia)", bloques_semanales=2, sala="Sala de Profesores (Módulo Parvularia)", profesores=profs_parv))

    profs_b1 = db.query(models.Profesor).filter(models.Profesor.id.in_([P_GACITUA, P_NEIRA, PIE_CASTEL])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo 1° y 2° Básico", bloques_semanales=2, sala="Biblioteca CRA", profesores=profs_b1))

    profs_b2 = db.query(models.Profesor).filter(models.Profesor.id.in_([P_ORTIZ, P_SRAIN, PIE_MUNOZ])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo 3° y 4° Básico", bloques_semanales=2, sala="Sala de Reuniones UTP", profesores=profs_b2))

    profs_56 = db.query(models.Profesor).filter(models.Profesor.id.in_([P_FAUNDEZ, P_ALBORNOZ, P_VERDUGO, P_CARRILLO, P_OPAZO, PIE_BARRIENTOS])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo 5° y 6° Básico", bloques_semanales=2, sala="Sala de Profesores", profesores=profs_56))

    profs_78 = db.query(models.Profesor).filter(models.Profesor.id.in_([P_CARRASCO, P_RODRIGUEZ, P_BRAVO, P_VERDUGO, P_FAUNDEZ, P_ALBORNOZ, PIE_JEREZ])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo 7° y 8° Básico", bloques_semanales=2, sala="Laboratorio de Enlaces", profesores=profs_78))

    profs_m12 = db.query(models.Profesor).filter(models.Profesor.id.in_([P_GAULE, P_FUENTES, P_CARRILLO, P_RODRIGUEZ, P_LLEVENES, PIE_REYES])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo 1° y 2° Medio", bloques_semanales=2, sala="Oficina de Inclusión PIE", profesores=profs_m12))

    profs_m34 = db.query(models.Profesor).filter(models.Profesor.id.in_([P_GAULE, P_CARRASCO, P_FUENTES, P_RODRIGUEZ, P_VERDUGO, P_LLEVENES, PIE_PALMA])).all()
    db.add(models.GrupoColaborativo(nombre="Equipo Colaborativo 3° y 4° Medio", bloques_semanales=2, sala="Sala Multitaller", profesores=profs_m34))

    db.commit()

    # 8. Configurar el Desglose en Horas y Minutos de cada docente y auto-rellenar su saldo no lectivo
    todos_profs = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
        .all()
    )
    for pr in todos_profs:
        if "PIE 7°B y 8°B" in pr.nombre:
            pr.horas_contrato = 40
            pr.minutos_lectivos_manual = 22 * 60  # 22h cronológicas (~29 blq) + 18h no lectivas = 40h 00m
            pr.minutos_ley_20903 = 4 * 60         # 4 horas
            pr.minutos_coordinacion = 2 * 60      # 2 horas
            pr.minutos_reunion_pie = 65           # 1 hora 05 minutos
            pr.minutos_trabajo_pedagogico = 155   # 2 horas 35 minutos
            pr.minutos_colaborativo_pie = 330     # 5 horas 30 minutos
            pr.minutos_recreo = 170               # 2 horas 50 minutos
        else:
            auto_rellenar_horas_profesor(pr, db)
    db.commit()

    return {
        "message": "Base de datos actualizada con todos los profesores, asignaturas, jefaturas, PIE y electivos reales de cursos.md (Colegio A-Lafken).",
        "profesores_creados": len(profesores_data),
        "cursos_creados": len(cursos_data),
        "cargas_creadas": len(cargas_list),
        "bandas_creadas": 3,
        "grupos_colaborativos_creados": 7,
    }


@app.get("/dashboard/bootstrap", tags=["Utilidades"])
def obtener_bootstrap_dashboard(db: Session = Depends(get_db)):
    """
    Endpoint unificado de alta velocidad para DashboardGestion y DatabaseEditor:
    retorna materias, cursos, profesores, cargas, bandas, grupos y stats en 1 sola petición HTTP,
    sin consultas N+1 y con caché en RAM vinculado a `sync_estado.revision`.
    """
    rev_actual = None
    try:
        r_rev = db.execute(sa_text("SELECT revision FROM sync_estado WHERE id = 1")).fetchone()
        if r_rev and r_rev[0] is not None:
            rev_actual = int(r_rev[0])
            cached = cloud_sync_service.obtener_cache_bootstrap(rev_actual)
            if cached is not None:
                return cached
    except Exception:
        rev_actual = None

    materias = db.query(models.Materia).order_by(models.Materia.nombre).all()
    cursos = db.query(models.Curso).all()
    profs = (
        db.query(models.Profesor)
        .options(
            joinedload(models.Profesor.cargas_regulares),
            joinedload(models.Profesor.cargas_pie),
            joinedload(models.Profesor.grupos_colaborativos),
        )
        .all()
    )
    cargas = (
        db.query(models.CargaAcademica)
        .options(
            joinedload(models.CargaAcademica.profesor_regular),
            joinedload(models.CargaAcademica.profesor_pie),
            joinedload(models.CargaAcademica.curso),
        )
        .all()
    )
    bandas = (
        db.query(models.BandaElectiva)
        .options(
            joinedload(models.BandaElectiva.cursos),
            joinedload(models.BandaElectiva.items).joinedload(models.BandaElectivaItem.profesor),
        )
        .all()
    )
    grupos = (
        db.query(models.GrupoColaborativo)
        .options(joinedload(models.GrupoColaborativo.profesores))
        .all()
    )
    horarios_count = int(db.execute(sa_text("SELECT COUNT(*) FROM horarios_generados")).scalar() or 0)

    # Calcular electivos por profesor en memoria usando las bandas ya cargadas (0 consultas extra)
    electivos_map: Dict[int, int] = {}
    for b in bandas:
        blq = int(b.bloques_semanales or 0)
        for it in (b.items or []):
            if it.profesor_id is not None:
                electivos_map[it.profesor_id] = electivos_map.get(it.profesor_id, 0) + blq

    profs_resp = [enriquecer_profesor(p, db, electivos_por_prof=electivos_map) for p in profs]
    profs_resp_by_id = {pr.id: pr for pr in profs_resp}

    grupos_resp = [
        schemas.GrupoColaborativoResponse(
            id=g.id,
            nombre=g.nombre,
            bloques_semanales=g.bloques_semanales,
            sala=g.sala or "Sala de Profesores",
            profesores=[
                profs_resp_by_id[p.id] if p.id in profs_resp_by_id else enriquecer_profesor(p, db, electivos_por_prof=electivos_map)
                for p in (g.profesores or [])
            ],
        )
        for g in grupos
    ]

    total_demandados = sum(int(c.bloques_totales or 0) for c in cargas) + sum(int(b.bloques_semanales or 0) for b in bandas)
    stats_obj = {
        "total_profesores": len(profs),
        "profesores_regulares": sum(1 for p in profs if p.tipo == "Regular"),
        "profesores_pie": sum(1 for p in profs if p.tipo == "PIE"),
        "total_cursos": len(cursos),
        "cursos_parvularia": sum(1 for c in cursos if c.nivel == "Parvularia"),
        "cursos_basica": sum(1 for c in cursos if c.nivel == "Basica"),
        "cursos_media": sum(1 for c in cursos if c.nivel == "Media"),
        "cursos_epja": sum(1 for c in cursos if c.nivel == "EPJA"),
        "total_materias": len(materias),
        "total_cargas": len(cargas),
        "cargas_pie": sum(1 for c in cargas if (c.requiere_pie or (c.bloques_co_docencia or 0) > 0)),
        "total_bandas_electivas": len(bandas),
        "total_grupos_colaborativos": len(grupos),
        "total_bloques_demandados": total_demandados,
        "total_bloques_programados": horarios_count,
    }

    payload = jsonable_encoder({
        "materias": [schemas.MateriaResponse.from_orm(m) for m in materias],
        "cursos": [schemas.CursoResponse.from_orm(c) for c in cursos],
        "profesores": profs_resp,
        "cargas": [schemas.CargaAcademicaResponse.from_orm(c) for c in cargas],
        "bandas": [schemas.BandaElectivaResponse.from_orm(b) for b in bandas],
        "grupos": grupos_resp,
        "stats": stats_obj,
    })

    if rev_actual is not None:
        cloud_sync_service.guardar_cache_bootstrap(rev_actual, payload)
    return payload


@app.get("/stats", response_model=schemas.ResumenEstadisticas, tags=["Utilidades"])
def obtener_estadisticas(db: Session = Depends(get_db)):
    """Métricas agregadas del colegio para el Dashboard en 1 sola consulta SQL (alta velocidad en la nube)."""
    row = db.execute(
        sa_text(
            """
            SELECT
                (SELECT COUNT(*) FROM profesores) AS total_profesores,
                (SELECT COUNT(*) FROM profesores WHERE tipo = 'Regular') AS profesores_regulares,
                (SELECT COUNT(*) FROM profesores WHERE tipo = 'PIE') AS profesores_pie,
                (SELECT COUNT(*) FROM cursos) AS total_cursos,
                (SELECT COUNT(*) FROM cursos WHERE nivel = 'Parvularia') AS cursos_parvularia,
                (SELECT COUNT(*) FROM cursos WHERE nivel = 'Basica') AS cursos_basica,
                (SELECT COUNT(*) FROM cursos WHERE nivel = 'Media') AS cursos_media,
                (SELECT COUNT(*) FROM cursos WHERE nivel = 'EPJA') AS cursos_epja,
                (SELECT COUNT(*) FROM materias) AS total_materias,
                (SELECT COUNT(*) FROM cargas_academicas) AS total_cargas,
                (SELECT COUNT(*) FROM cargas_academicas WHERE requiere_pie = TRUE OR COALESCE(bloques_co_docencia, 0) > 0) AS cargas_pie,
                (SELECT COUNT(*) FROM bandas_electivas) AS total_bandas_electivas,
                (SELECT COUNT(*) FROM grupos_colaborativos) AS total_grupos_colaborativos,
                COALESCE((SELECT SUM(COALESCE(bloques_totales, 0)) FROM cargas_academicas), 0)
                  + COALESCE((SELECT SUM(COALESCE(bloques_semanales, 0)) FROM bandas_electivas), 0) AS total_bloques_demandados,
                (SELECT COUNT(*) FROM horarios_generados) AS total_bloques_programados
            """
        )
    ).fetchone()

    return {
        "total_profesores": int(row[0] or 0),
        "profesores_regulares": int(row[1] or 0),
        "profesores_pie": int(row[2] or 0),
        "total_cursos": int(row[3] or 0),
        "cursos_parvularia": int(row[4] or 0),
        "cursos_basica": int(row[5] or 0),
        "cursos_media": int(row[6] or 0),
        "cursos_epja": int(row[7] or 0),
        "total_materias": int(row[8] or 0),
        "total_cargas": int(row[9] or 0),
        "cargas_pie": int(row[10] or 0),
        "total_bandas_electivas": int(row[11] or 0),
        "total_grupos_colaborativos": int(row[12] or 0),
        "total_bloques_demandados": int(row[13] or 0),
        "total_bloques_programados": int(row[14] or 0),
    }


@app.delete("/limpiar-todo", tags=["Utilidades"])
def limpiar_toda_la_base_de_datos(db: Session = Depends(get_db)):
    db.query(models.HorarioGenerado).delete()
    db.execute(models.banda_electiva_cursos.delete())
    db.execute(models.grupo_colaborativo_profesores.delete())
    db.query(models.BandaElectivaItem).delete()
    db.query(models.BandaElectiva).delete()
    db.query(models.GrupoColaborativo).delete()
    db.query(models.CargaAcademica).delete()
    db.query(models.Curso).delete()
    db.query(models.Profesor).delete()
    db.query(models.Materia).delete()
    db.commit()
    return {"message": "Toda la base de datos ha sido limpiada exitosamente."}


# =============================================================================
# ACTUALIZACIONES DESDE GITHUB (MODO ACTUALIZACIÓN SEGURA SIN BORRAR horarios.db)
# =============================================================================
@app.get("/sistema/verificar-actualizacion", tags=["Sistema"])
def verificar_actualizacion_sistema(token: Optional[str] = None):
    try:
        return updater_service.verificar_actualizacion(token=token)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/sistema/aplicar-actualizacion", tags=["Sistema"])
def aplicar_actualizacion_sistema(payload: Optional[Dict[str, Any]] = None):
    token = (payload or {}).get("token") if isinstance(payload, dict) else None
    try:
        return updater_service.aplicar_actualizacion(token=token)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.middleware("http")
async def sync_revision_middleware(request, call_next):
    """
    1. Si otro PC está generando un nuevo horario (`generando_activo=True`), bloquea
       temporalmente las escrituras con HTTP 423 para evitar colisiones o corrupción.
    2. Tras cada escritura exitosa, incrementa `sync_estado.revision` y dispara `pg_notify`.
    """
    metodo_pre = request.method.upper()
    ruta_pre = request.url.path or ""
    if (
        metodo_pre in ("POST", "PUT", "PATCH", "DELETE")
        and not ruta_pre.startswith("/sistema/nube")
        and not ruta_pre.startswith("/sistema/sync/desbloquear")
        and not ruta_pre.startswith("/sistema/verificar")
        and not ruta_pre.startswith("/sistema/aplicar")
    ):
        bloqueado, quien = cloud_sync_service.esta_bloqueado_por_otra_generacion()
        if bloqueado:
            return JSONResponse(
                status_code=423,
                content={
                    "detail": (
                        f"{quien} está generando un nuevo horario en este momento. "
                        "Las modificaciones están pausadas temporalmente hasta que la nueva grilla quede lista."
                    )
                },
            )

    response = await call_next(request)
    try:
        metodo = request.method.upper()
        ruta = request.url.path or ""
        if (
            metodo in ("POST", "PUT", "PATCH", "DELETE")
            and 200 <= response.status_code < 300
            and not ruta.startswith("/sistema/nube")
            and not ruta.startswith("/sistema/sync/desbloquear")
            and not ruta.startswith("/sistema/verificar")
            and not ruta.startswith("/sistema/aplicar")
            and not ruta.startswith("/generar-horario-async")
        ):
            autor = request.headers.get("x-usuario-nombre") or None
            etiquetas = [
                ("/horarios/mover-bloque", "Movió un bloque en la grilla"),
                ("/horarios/intercambiar-bloques", "Intercambió dos bloques"),
                ("/fijar", "Cambió candado de bloque"),
                ("/horarios/desfijar-todos", "Quitó todos los candados"),
                ("/generar-horario", "Generó un nuevo horario"),
                ("/auto-configurar", "Autoconfiguró y generó horario"),
                ("/auto-ajustar", "Auto-ajustó conflictos y generó horario"),
                ("/perfiles-horario", "Actualizó versiones del horario"),
                ("/profesores", "Modificó docentes"),
                ("/cursos", "Modificó cursos"),
                ("/materias", "Modificó asignaturas"),
                ("/cargas-academicas", "Modificó cargas horarias"),
                ("/bandas-electivas", "Modificó electivos"),
                ("/grupos-colaborativos", "Modificó grupos colaborativos"),
                ("/salas", "Modificó salas compartidas"),
                ("/sistema/precarga-basica", "Ejecutó precarga básica"),
                ("/sistema/importar-excel", "Importó datos desde Excel"),
            ]
            entidad_mapa = [
                ("/horarios", "horarios"),
                ("/generar-horario", "horarios"),
                ("/auto-configurar", "todo"),
                ("/auto-ajustar", "todo"),
                ("/perfiles-horario", "horarios"),
                ("/profesores", "profesores"),
                ("/cursos", "cursos"),
                ("/materias", "materias"),
                ("/cargas-academicas", "cargas"),
                ("/bandas-electivas", "electivos"),
                ("/grupos-colaborativos", "colaborativos"),
                ("/salas", "todo"),
            ]
            entidad = next((ent for pref, ent in entidad_mapa if pref in ruta), "todo")
            delta = getattr(request.state, "sync_delta", None)
            resumen = next((txt for pref, txt in etiquetas if pref in ruta), f"Actualizó {ruta}")

            # En operaciones masivas (generar horario, activar versión, demo, limpiar) actualizar revisión síncronamente
            # para que ningún caché en RAM sirva el horario anterior inmediatamente después.
            es_operacion_masiva = any(
                pref in ruta
                for pref in (
                    "/generar-horario",
                    "/auto-configurar",
                    "/auto-ajustar",
                    "/perfiles-horario",
                    "/seed-demo-data",
                    "/limpiar-todo",
                    "/solver/",
                )
            )
            if es_operacion_masiva:
                cloud_sync_service.invalidar_cache_horarios()
                cloud_sync_service.incrementar_revision(
                    resumen=resumen,
                    autor=autor,
                    delta=delta,
                    entidad=entidad,
                )
            else:
                cloud_sync_service.incrementar_revision_async(
                    resumen=resumen,
                    autor=autor,
                    delta=delta,
                    entidad=entidad,
                )
    except Exception:
        pass
    return response


# =============================================================================
# FASE 3: EXPORTACIÓN PDF, RESPALDO/RESTAURACIÓN BD E IMPORTACIÓN MASIVA EXCEL
# =============================================================================
@app.get(
    "/exportar-pdf",
    tags=["Exportación"],
    summary="Genera un PDF A4 horizontal listo para imprimir (1 hoja por curso o por docente)",
)
def exportar_horario_pdf(
    modo: str = "cursos",
    entidad_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    if modo not in ("cursos", "docentes"):
        raise HTTPException(status_code=400, detail="Parámetro 'modo' debe ser 'cursos' o 'docentes'.")
    try:
        exporter = HorarioPDFExporter(db=db)
        pdf_bytes = exporter.generar_pdf_bytes(modo=modo, entidad_id=entidad_id)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"No se pudo generar el PDF: {exc}")

    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    sufijo = f"_{entidad_id}" if entidad_id is not None else "_todos"
    filename = f"Horarios_ALafken_{modo}{sufijo}_{stamp}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
    )


@app.get(
    "/sistema/descargar-bd",
    tags=["Sistema"],
    summary="Descarga una copia de seguridad inmediata de horarios.db",
)
def descargar_respaldo_bd():
    import database as db_mod
    if db_mod.es_postgresql():
        # Si está en Modo Nube, sincroniza primero una copia local fresca desde Supabase
        try:
            cloud_sync_service.respaldar_nube_a_sqlite_local()
        except Exception as exc:
            raise HTTPException(
                status_code=500,
                detail=f"No se pudo generar copia SQLite desde la nube Supabase: {exc}",
            )
    rutas = updater_service.obtener_rutas_sistema()
    db_path = rutas["db_path"]
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="No se encontró el archivo horarios.db.")
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    filename = f"horarios_alafken_respaldo_{stamp}.db"
    return FileResponse(
        path=db_path,
        media_type="application/octet-stream",
        filename=filename,
        headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
    )


@app.post(
    "/sistema/restaurar-bd",
    tags=["Sistema"],
    summary="Restaura horarios.db desde un respaldo validando integridad SQLite y creando copia previa automática",
)
def restaurar_respaldo_bd(payload: Dict[str, Any]):
    import database as db_mod
    if db_mod.es_postgresql():
        raise HTTPException(
            status_code=400,
            detail=(
                "Actualmente estás conectado a la Nube (Supabase). "
                "Para reemplazar la nube desde un respaldo .db, desconéctate primero a Modo Local, restaura tu archivo .db y luego usa 'Subir mi horarios.db a Supabase' en Sincronización Nube."
            ),
        )
    contenido_b64 = (payload or {}).get("contenido_base64")
    if not contenido_b64 or not isinstance(contenido_b64, str):
        raise HTTPException(status_code=400, detail="Falta el contenido del archivo .db para restaurar.")

    # Admitir data URLs (data:...;base64,XXXX) o base64 puro
    if "," in contenido_b64:
        contenido_b64 = contenido_b64.split(",", 1)[1]

    try:
        raw_bytes = base64.b64decode(contenido_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="El archivo recibido no tiene una codificación válida.")

    if len(raw_bytes) < 100 or not raw_bytes.startswith(b"SQLite format 3\x00"):
        raise HTTPException(
            status_code=400,
            detail="El archivo seleccionado no es una base de datos SQLite (.db) válida.",
        )

    rutas = updater_service.obtener_rutas_sistema()
    db_path = rutas["db_path"]
    backups_dir = rutas["backups_dir"]

    tmp_dir = tempfile.mkdtemp(prefix="restore_db_")
    tmp_db = os.path.join(tmp_dir, "candidato.db")
    try:
        with open(tmp_db, "wb") as f:
            f.write(raw_bytes)

        # Validar integridad y tablas mínimas del sistema
        conn = sqlite3.connect(tmp_db)
        try:
            chk = conn.execute("PRAGMA integrity_check").fetchone()
            if not chk or str(chk[0]).lower() != "ok":
                raise HTTPException(status_code=400, detail="La base de datos seleccionada está dañada (falló integrity_check).")
            tablas = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            requeridas = {"profesores", "cursos", "cargas_academicas", "horarios_generados"}
            faltantes = requeridas - tablas
            if faltantes:
                raise HTTPException(
                    status_code=400,
                    detail=f"El archivo .db no corresponde al Sistema de Horarios (faltan tablas: {', '.join(sorted(faltantes))}).",
                )
            n_profs = conn.execute("SELECT COUNT(*) FROM profesores").fetchone()[0]
            n_cursos = conn.execute("SELECT COUNT(*) FROM cursos").fetchone()[0]
            n_horarios = conn.execute("SELECT COUNT(*) FROM horarios_generados").fetchone()[0]
        finally:
            conn.close()

        # Respaldo de seguridad automático antes de reemplazar
        respaldo_previo = None
        if os.path.exists(db_path):
            os.makedirs(backups_dir, exist_ok=True)
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            respaldo_previo = f"horarios_antes_restaurar_{stamp}.db"
            shutil.copy2(db_path, os.path.join(backups_dir, respaldo_previo))

        # Cerrar conexiones activas y sustituir horarios.db
        db_mod.engine.dispose()
        shutil.copy2(tmp_db, db_path)
        Base.metadata.create_all(bind=db_mod.engine)
        ejecutar_migraciones()

        return {
            "status": "SUCCESS",
            "message": f"Base de datos restaurada con éxito ({n_profs} docentes, {n_cursos} cursos, {n_horarios} bloques).",
            "respaldo_previo": respaldo_previo,
            "resumen": {
                "profesores": n_profs,
                "cursos": n_cursos,
                "horarios": n_horarios,
            },
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


@app.get(
    "/sistema/plantilla-excel",
    tags=["Sistema"],
    summary="Descarga la plantilla Excel oficial para importación masiva de Docentes y Cargas Horarias",
)
def descargar_plantilla_excel(
    incluir_actuales: bool = False,
    db: Session = Depends(get_db),
):
    contenido = excel_importer.generar_plantilla_excel(db=db, incluir_actuales=incluir_actuales)
    sufijo = "con_datos_actuales" if incluir_actuales else "ejemplo"
    filename = f"Plantilla_Importacion_Horarios_{sufijo}.xlsx"
    return Response(
        content=contenido,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@app.get(
    "/sistema/sync-estado",
    tags=["Sincronización Nube"],
    summary="Consulta el estado de conexión (SQLite/Supabase) y número de revisión global",
)
def obtener_estado_sync_nube(db: Session = Depends(get_db)):
    return cloud_sync_service.obtener_sync_estado(db=db)


@app.post(
    "/sistema/sync/desbloquear-generacion",
    tags=["Sincronización Nube"],
    summary="Libera manualmente el candado global de generación (en caso de cierre inesperado del otro PC)",
)
def desbloquear_candado_generacion():
    estado = cloud_sync_service.marcar_generando(False, es_local=False)
    return {
        "status": "SUCCESS",
        "estado": estado,
        "message": "Candado de generación liberado. Ya puedes volver a editar.",
    }


@app.get(
    "/sistema/sync-stream",
    tags=["Sincronización Nube"],
    summary="Canal Server-Sent Events (SSE) en tiempo real alimentado por PostgreSQL LISTEN/NOTIFY",
)
async def stream_sync_tiempo_real(request: Request):
    cloud_sync_service.asegurar_listener_pg()
    loop = asyncio.get_running_loop()
    cola = cloud_sync_service.suscribir_sse(loop)

    async def generador_eventos():
        try:
            # Enviar estado inicial inmediato
            db_init = database.SessionLocal()
            try:
                inicial = cloud_sync_service.obtener_sync_estado(db=db_init)
            finally:
                db_init.close()
            yield f"data: {json.dumps(inicial, ensure_ascii=False)}\n\n"

            while True:
                if await request.is_disconnected():
                    break
                try:
                    evento = await asyncio.wait_for(cola.get(), timeout=15.0)
                    yield f"data: {json.dumps(evento, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    # Keep-alive liviano para mantener el canal abierto sin tráfico SQL
                    yield ": ping\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            cloud_sync_service.desuscribir_sse(cola)

    return StreamingResponse(
        generador_eventos(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post(
    "/sistema/nube/probar",
    tags=["Sincronización Nube"],
    summary="Prueba una conexión PostgreSQL de Supabase sin guardarla aún",
)
def probar_conexion_supabase(payload: Dict[str, Any]):
    raw_url = (payload or {}).get("database_url") or ""
    try:
        return cloud_sync_service.probar_conexion_nube(raw_url)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post(
    "/sistema/nube/migrar",
    tags=["Sincronización Nube"],
    summary="Sube todos los datos del horarios.db local hacia la base de datos de Supabase",
)
def migrar_local_a_supabase(payload: Dict[str, Any]):
    raw_url = (payload or {}).get("database_url") or ""
    reemplazar = bool((payload or {}).get("reemplazar_nube", False))
    try:
        return cloud_sync_service.migrar_sqlite_a_nube(raw_url, reemplazar_nube=reemplazar)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post(
    "/sistema/nube/conectar",
    tags=["Sincronización Nube"],
    summary="Guarda la configuración de Supabase en cloud_config.json y activa el Modo Nube en caliente",
)
def conectar_modo_nube(payload: Dict[str, Any]):
    import database as db_mod
    raw_url = ((payload or {}).get("database_url") or "").strip()
    usuario_nombre = ((payload or {}).get("usuario_nombre") or "").strip()
    if not raw_url:
        # Permitir reconectar con la URL ya guardada en cloud_config.json
        cfg = db_mod.leer_cloud_config()
        raw_url = (cfg.get("database_url") or "").strip()
    if not raw_url:
        raise HTTPException(status_code=400, detail="Ingresa la URI de conexión de Supabase (Session Pooler).")
    try:
        estado = db_mod.reconectar_bd(raw_url)
        cloud_sync_service.invalidar_cache_horarios()
        db_mod.guardar_cloud_config("cloud", raw_url, usuario_nombre)
        cloud_sync_service.asegurar_listener_pg()
        estado["usuario_nombre"] = usuario_nombre
        return {
            "status": "SUCCESS",
            "estado": estado,
            "message": f"¡Conectado a Supabase ({estado['destino']})! Todos los cambios ahora se sincronizan en vivo.",
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=cloud_sync_service._explicar_error_pg(exc))


@app.post(
    "/sistema/nube/desconectar",
    tags=["Sincronización Nube"],
    summary="Vuelve a Modo Local (horarios.db SQLite) conservando la URI guardada para reconectar luego",
)
def desconectar_modo_nube(payload: Optional[Dict[str, Any]] = None):
    import database as db_mod
    guardar_copia = bool((payload or {}).get("guardar_copia_local", False))
    copia_msg = ""
    if guardar_copia and db_mod.es_postgresql():
        try:
            res_c = cloud_sync_service.respaldar_nube_a_sqlite_local()
            copia_msg = " " + res_c.get("message", "")
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"No se pudo copiar la nube a local antes de desconectar: {exc}")

    cfg = db_mod.leer_cloud_config()
    db_mod.guardar_cloud_config("local", cfg.get("database_url") or "", cfg.get("usuario_nombre") or "")
    estado = db_mod.reconectar_bd(None)
    cloud_sync_service.invalidar_cache_horarios()
    cloud_sync_service.detener_listener_pg()
    return {
        "status": "SUCCESS",
        "estado": estado,
        "message": f"Modo Local (horarios.db) activado correctamente.{copia_msg}",
    }


@app.post(
    "/sistema/nube/respaldar-local",
    tags=["Sincronización Nube"],
    summary="Guarda una copia offline de los datos de Supabase dentro de horarios.db local",
)
def respaldar_nube_a_local():
    try:
        return cloud_sync_service.respaldar_nube_a_sqlite_local()
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get(
    "/sistema/guia-pdf",
    tags=["Sistema"],
    summary="Descarga la Guía Rápida de Uso en formato PDF (2 páginas A4)",
)
def descargar_guia_rapida_pdf():
    try:
        pdf_bytes = guia_pdf_service.generar_guia_rapida_pdf()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"No se pudo generar la guía PDF: {exc}")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="Guia_Rapida_Horarios_ALafken.pdf"',
            "Cache-Control": "no-store",
        },
    )


@app.post(
    "/sistema/precarga-basica",
    tags=["Sistema"],
    summary="Precarga modular de Cursos, Asignaturas MINEDUC, Docentes Base y Salas para iniciar desde 0",
)
def precarga_basica_sistema(req: schemas.PrecargaBasicaRequest, db: Session = Depends(get_db)):
    try:
        return precarga_service.ejecutar_precarga_basica(db=db, req=req)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error en precarga básica: {exc}")


@app.post(
    "/sistema/importar-excel",
    tags=["Sistema"],
    summary="Simula o importa masivamente Docentes y Cargas Horarias desde una plantilla Excel (.xlsx)",
)
def importar_masivo_excel(payload: Dict[str, Any], db: Session = Depends(get_db)):
    contenido_b64 = (payload or {}).get("contenido_base64")
    solo_simular = bool((payload or {}).get("solo_simular", True))
    if not contenido_b64 or not isinstance(contenido_b64, str):
        raise HTTPException(status_code=400, detail="Falta el archivo Excel (.xlsx) para importar.")
    if "," in contenido_b64:
        contenido_b64 = contenido_b64.split(",", 1)[1]
    try:
        raw_bytes = base64.b64decode(contenido_b64)
    except Exception:
        raise HTTPException(status_code=400, detail="Error al decodificar el archivo Excel.")

    try:
        return excel_importer.importar_desde_excel(
            db=db,
            contenido_bytes=raw_bytes,
            solo_simular=solo_simular,
        )
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error al importar Excel: {exc}")


# =============================================================================
# MONTAJE DE LA INTERFAZ WEB ESTÁTICA (DISTRIBUCIÓN FRONTEND NEXT.JS / PYINSTALLER)
# =============================================================================
bundle_base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
candidatos_static = []

if getattr(sys, "frozen", False):
    import shutil as _shutil
    exe_static = os.path.join(os.path.dirname(sys.executable), "static")
    bundle_static = os.path.join(bundle_base, "static")
    if not os.path.exists(exe_static) and os.path.exists(bundle_static):
        try:
            _shutil.copytree(bundle_static, exe_static)
        except Exception:
            pass
    candidatos_static.append(exe_static)

candidatos_static.extend([
    os.path.join(bundle_base, "static"),
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "out"),
    os.path.join(bundle_base, "out"),
])
STATIC_FRONTEND_DIR = next((d for d in candidatos_static if os.path.exists(d)), None)

if STATIC_FRONTEND_DIR:
    app.mount("/", StaticFiles(directory=STATIC_FRONTEND_DIR, html=True), name="frontend-estatico")
else:
    @app.get("/", tags=["General"])
    def fallback_root():
        return {
            "sistema": "Sistema de Horarios Escolares con Co-Docencia PIE, Electivos y Ley 20.903",
            "frontend_compilado": "No detectado (ejecuta npm run build en frontend)",
            "docs": "/docs",
        }

