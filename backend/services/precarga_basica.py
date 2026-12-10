"""
services/precarga_basica.py
Asistente de precarga modular para iniciar un horario desde 0 sin borrar datos existentes
(o limpiando con respaldo automático previo en `backups/`).
Permite elegir exactamente qué cargar: Cursos por nivel, Asignaturas MINEDUC,
Planta Docente base editable y Salas Compartidas estándar.
"""

import os
import shutil
from datetime import datetime
from typing import Any, Dict
from sqlalchemy.orm import Session

import models
import schemas
from services import updater as updater_service

CURSOS_PARVULARIA = [
    {"nombre": "NT1 Pre-Kínder", "nivel": "Parvularia", "jornada": "TARDE", "sala": "Sala Pre-Kínder"},
    {"nombre": "NT2 Kínder", "nivel": "Parvularia", "jornada": "MAÑANA", "sala": "Sala Kínder"},
]

CURSOS_BASICA = [
    {"nombre": "1° Básico", "nivel": "Basica", "jornada": "MAÑANA", "sala": "Sala 1° Básico"},
    {"nombre": "2° Básico", "nivel": "Basica", "jornada": "MAÑANA", "sala": "Sala 2° Básico"},
    {"nombre": "3° Básico", "nivel": "Basica", "jornada": "COMPLETA", "sala": "Sala 3° Básico"},
    {"nombre": "4° Básico", "nivel": "Basica", "jornada": "COMPLETA", "sala": "Sala 4° Básico"},
    {"nombre": "5° Básico", "nivel": "Basica", "jornada": "COMPLETA", "sala": "Sala 5° Básico"},
    {"nombre": "6° Básico", "nivel": "Basica", "jornada": "COMPLETA", "sala": "Sala 6° Básico"},
    {"nombre": "7° Básico", "nivel": "Basica", "jornada": "COMPLETA", "sala": "Sala 7° Básico"},
    {"nombre": "8° Básico", "nivel": "Basica", "jornada": "COMPLETA", "sala": "Sala 8° Básico"},
]

CURSOS_MEDIA = [
    {"nombre": "1° Medio", "nivel": "Media", "jornada": "COMPLETA", "sala": "Sala 1° Medio"},
    {"nombre": "2° Medio", "nivel": "Media", "jornada": "COMPLETA", "sala": "Sala 2° Medio"},
    {"nombre": "3° Medio", "nivel": "Media", "jornada": "COMPLETA", "sala": "Sala 3° Medio"},
    {"nombre": "4° Medio", "nivel": "Media", "jornada": "COMPLETA", "sala": "Sala 4° Medio"},
]

CURSOS_EPJA = [
    {"nombre": "EPJA Nivel 1", "nivel": "EPJA", "jornada": "VESPERTINA", "sala": "Sala EPJA 1"},
    {"nombre": "EPJA Nivel 2", "nivel": "EPJA", "jornada": "VESPERTINA", "sala": "Sala EPJA 2"},
]

ASIGNATURAS_MINEDUC = [
    # Plan Común Básica y Media
    {"nombre": "Lenguaje y Comunicación", "area": "Humanista"},
    {"nombre": "Lengua y Literatura", "area": "Humanista"},
    {"nombre": "Matemática", "area": "Científica"},
    {"nombre": "Lenguaje: Idioma Extranjero Inglés", "area": "Idiomas"},
    {"nombre": "Historia, Geografía y Ciencias Sociales", "area": "Humanista"},
    {"nombre": "Ciencias Naturales", "area": "Científica"},
    {"nombre": "Biología", "area": "Científica"},
    {"nombre": "Química", "area": "Científica"},
    {"nombre": "Física", "area": "Científica"},
    {"nombre": "Ciencias para la Ciudadanía", "area": "Científica"},
    {"nombre": "Educación Física y Salud", "area": "Deportiva"},
    {"nombre": "Artes Visuales", "area": "Artística"},
    {"nombre": "Música", "area": "Artística"},
    {"nombre": "Tecnología", "area": "Tecnológica"},
    {"nombre": "Orientación", "area": "Formación"},
    {"nombre": "Religión / Formación Ciudadana", "area": "Formación"},
    {"nombre": "Filosofía", "area": "Humanista"},
    {"nombre": "Educación Ciudadana", "area": "Humanista"},
    # Electivos Plan Diferenciado 3° y 4° Medio
    {"nombre": "Participación y Argumentación", "area": "Humanista"},
    {"nombre": "Comprensión Histórica del Presente", "area": "Humanista"},
    {"nombre": "Pensamiento Computacional", "area": "Tecnológica"},
    {"nombre": "Biología Molecular", "area": "Científica"},
    {"nombre": "Ciencias del ejercicio físico y deportivo", "area": "Deportiva"},
    {"nombre": "Artes Visuales, Audiovisuales y Multimedia", "area": "Artística"},
    {"nombre": "Interpretación Musical", "area": "Artística"},
    # Parvularia
    {"nombre": "Lenguaje Verbal y Fomento Lector", "area": "Humanista"},
    {"nombre": "Pensamiento Matemático Infantil", "area": "Científica"},
    {"nombre": "Exploración del Entorno Natural", "area": "Científica"},
]

DOCENTES_PLANTILLA_BASE = [
    {"nombre": "Docente Lenguaje Básica (Editable)", "tipo": "Regular", "horas_contrato": 34, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Matemática Básica (Editable)", "tipo": "Regular", "horas_contrato": 34, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Lenguaje Media (Editable)", "tipo": "Regular", "horas_contrato": 34, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Matemática Media (Editable)", "tipo": "Regular", "horas_contrato": 34, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Inglés (Editable)", "tipo": "Regular", "horas_contrato": 30, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Ciencias Naturales (Editable)", "tipo": "Regular", "horas_contrato": 32, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Historia y Filosofía (Editable)", "tipo": "Regular", "horas_contrato": 32, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Educación Física (Editable)", "tipo": "Regular", "horas_contrato": 30, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Docente Artes y Música (Editable)", "tipo": "Regular", "horas_contrato": 24, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Educadora de Párvulos (Editable)", "tipo": "Regular", "horas_contrato": 34, "jornada_laboral": "MAÑANA", "asiste_consejo_profesores": False},
    {"nombre": "Educadora PIE Básica (Editable)", "tipo": "PIE", "horas_contrato": 32, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
    {"nombre": "Educadora PIE Media (Editable)", "tipo": "PIE", "horas_contrato": 30, "jornada_laboral": "COMPLETA", "asiste_consejo_profesores": True},
]

SALAS_ESTANDAR = [
    ("Gimnasio Techado / Cancha", 1),
    ("Laboratorio de Ciencias", 1),
    ("Laboratorio de Informática / Enlaces", 1),
    ("Sala de Música y Sonido", 1),
    ("Taller de Artes", 1),
    ("Biblioteca CRA", 1),
]


def ejecutar_precarga_basica(db: Session, req: schemas.PrecargaBasicaRequest) -> Dict[str, Any]:
    respaldo_previo = None

    if req.modo == "limpiar":
        rutas = updater_service.obtener_rutas_sistema()
        db_path = rutas["db_path"]
        backups_dir = rutas["backups_dir"]
        if os.path.exists(db_path):
            os.makedirs(backups_dir, exist_ok=True)
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            respaldo_previo = f"horarios_antes_precarga_{stamp}.db"
            shutil.copy2(db_path, os.path.join(backups_dir, respaldo_previo))

        # Limpiar tablas de planificación manteniendo perfiles guardados opcionalmente? No, limpiar todo para partir desde 0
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

    cursos_creados = 0
    materias_creadas = 0
    docentes_creados = 0
    salas_creadas = 0

    # 1. Cursos
    cursos_a_cargar = []
    if req.incluir_parvularia:
        cursos_a_cargar.extend(CURSOS_PARVULARIA)
    if req.incluir_basica:
        cursos_a_cargar.extend(CURSOS_BASICA)
    if req.incluir_media:
        cursos_a_cargar.extend(CURSOS_MEDIA)
    if req.incluir_epja:
        cursos_a_cargar.extend(CURSOS_EPJA)

    cursos_existentes = {c.nombre.strip().lower() for c in db.query(models.Curso).all()}
    for c_info in cursos_a_cargar:
        if c_info["nombre"].strip().lower() not in cursos_existentes:
            db.add(models.Curso(**c_info))
            cursos_existentes.add(c_info["nombre"].strip().lower())
            cursos_creados += 1

    # 2. Asignaturas oficiales MINEDUC
    if req.incluir_asignaturas:
        mats_existentes = {m.nombre.strip().lower() for m in db.query(models.Materia).all()}
        for m_info in ASIGNATURAS_MINEDUC:
            if m_info["nombre"].strip().lower() not in mats_existentes:
                db.add(models.Materia(**m_info))
                mats_existentes.add(m_info["nombre"].strip().lower())
                materias_creadas += 1

    # 3. Planta Docente base editable
    if req.incluir_docentes_base:
        profs_existentes = {p.nombre.strip().lower() for p in db.query(models.Profesor).all()}
        for p_info in DOCENTES_PLANTILLA_BASE:
            if p_info["nombre"].strip().lower() not in profs_existentes:
                db.add(models.Profesor(**p_info))
                profs_existentes.add(p_info["nombre"].strip().lower())
                docentes_creados += 1

    # 4. Salas compartidas
    if req.incluir_salas_compartidas:
        salas_existentes = {s.nombre.strip().lower() for s in db.query(models.SalaCompartida).all()}
        for nom_s, cap_s in SALAS_ESTANDAR:
            if nom_s.strip().lower() not in salas_existentes:
                db.add(models.SalaCompartida(nombre=nom_s, capacidad_simultanea=cap_s, activa=True))
                salas_existentes.add(nom_s.strip().lower())
                salas_creadas += 1

    db.commit()

    return {
        "status": "SUCCESS",
        "modo": req.modo,
        "respaldo_previo": respaldo_previo,
        "resumen": {
            "cursos_creados": cursos_creados,
            "materias_creadas": materias_creadas,
            "docentes_creados": docentes_creados,
            "salas_creadas": salas_creadas,
        },
        "message": (
            f"Precarga lista: +{cursos_creados} cursos, +{materias_creadas} asignaturas, "
            f"+{docentes_creados} docentes base y +{salas_creadas} salas compartidas."
        ),
    }
