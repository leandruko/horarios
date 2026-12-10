"""
services/versioning.py
Gestión avanzada de versiones de horarios:
- Numeración automática SemVer ligera (v1.0, v1.1, v2.0).
- Auto-respaldo automático antes de regenerar o restaurar (máx 8 auto-respaldos).
- Exportación e importación de cada versión como archivo portátil `.horario.json`
  autocontenido: permite compartir una versión e instalarla en otro PC SIN
  sobrescribir el archivo único horarios.db ni perder las versiones locales.
"""

import json
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

import models
from services.compliance import ComplianceValidatorService
from services.solver import BLOQUES_DIURNOS


def _parsear_semver(codigo: Optional[str]) -> Tuple[int, int]:
    if not codigo:
        return (1, 0)
    m = re.match(r"^\s*v?(\d+)\.(\d+)", str(codigo).strip(), re.IGNORECASE)
    if not m:
        return (1, 0)
    return (int(m.group(1)), int(m.group(2)))


def calcular_siguiente_codigo_version(db: Session, tipo_salto: str = "menor") -> str:
    perfiles = db.query(models.PerfilHorario).filter(models.PerfilHorario.es_automatico == False).all()
    if not perfiles:
        return "v1.0"
    mayores = [_parsear_semver(getattr(p, "codigo_version", None)) for p in perfiles]
    max_maj, max_min = max(mayores)
    if tipo_salto == "mayor":
        return f"v{max_maj + 1}.0"
    return f"v{max_maj}.{max_min + 1}"


def _calcular_metricas_horarios(db: Session, horarios: List[models.HorarioGenerado]) -> Tuple[int, float, float]:
    profs = db.query(models.Profesor).all()
    total_ventanas = 0
    for p in profs:
        h_p = [h for h in horarios if h.profesor_id == p.id or h.profesor_pie_id == p.id]
        for d in ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"]:
            acts = [h for h in h_p if h.dia == d and h.bloque in BLOQUES_DIURNOS]
            if not acts:
                continue
            idxs = [BLOQUES_DIURNOS.index(h.bloque) for h in acts]
            for i in range(min(idxs), max(idxs)):
                if i not in idxs:
                    if d == "Martes" and i == 9:
                        continue
                    total_ventanas += 1
    try:
        compliance_service = ComplianceValidatorService(db=db)
        res_norm = compliance_service.auditar_cumplimiento_general()
        score_norm = float(res_norm.get("score_global", 93.4))
    except Exception:
        score_norm = 90.0
    score_conf = max(10.0, round(100.0 - (total_ventanas * 1.5), 1))
    return total_ventanas, score_conf, score_norm


def serializar_horarios_actuales(db: Session) -> List[Dict[str, Any]]:
    horarios = db.query(models.HorarioGenerado).all()
    return [
        {
            "carga_academica_id": h.carga_academica_id,
            "profesor_id": h.profesor_id,
            "profesor_pie_id": h.profesor_pie_id,
            "curso_id": h.curso_id,
            "banda_electiva_id": h.banda_electiva_id,
            "grupo_colaborativo_id": h.grupo_colaborativo_id,
            "dia": h.dia,
            "bloque": h.bloque,
            "posicion_anterior_dia": getattr(h, "posicion_anterior_dia", None),
            "posicion_anterior_bloque": getattr(h, "posicion_anterior_bloque", None),
            "tipo_actividad": h.tipo_actividad,
            "titulo": h.titulo,
            "sala": h.sala,
            "bloque_fijo": bool(getattr(h, "bloque_fijo", False)),
        }
        for h in horarios
    ]


def crear_auto_respaldo_previo(db: Session, motivo: str = "Respaldo automático antes de regenerar") -> Optional[models.PerfilHorario]:
    """
    Congela automáticamente el horario actual en `perfiles_horario` antes de reemplazarlo.
    Mantiene como máximo los últimos 8 auto-respaldos para no inflar la base de datos.
    """
    horarios = db.query(models.HorarioGenerado).all()
    if not horarios:
        return None

    items = serializar_horarios_actuales(db)
    ventanas, confort, normativa = _calcular_metricas_horarios(db, horarios)
    stamp = datetime.now().strftime("%d/%m %H:%M")

    auto_p = models.PerfilHorario(
        codigo_version="auto",
        nombre=f"Auto-respaldo ({stamp})",
        descripcion=motivo,
        estado="AUTO_RESPALDO",
        notas_cambio=motivo,
        es_automatico=True,
        origen_version="Respaldo automático del sistema",
        es_activo=False,
        total_bloques=len(items),
        total_ventanas=ventanas,
        score_confort=confort,
        score_normativa=normativa,
        datos_json=json.dumps(items, ensure_ascii=False),
    )
    db.add(auto_p)
    db.flush()

    # Conservar solo los últimos 8 auto-respaldos (no activos)
    autos = (
        db.query(models.PerfilHorario)
        .filter(models.PerfilHorario.es_automatico == True, models.PerfilHorario.es_activo == False)
        .order_by(models.PerfilHorario.fecha_creacion.desc(), models.PerfilHorario.id.desc())
        .all()
    )
    for sobrante in autos[8:]:
        db.delete(sobrante)

    db.commit()
    return auto_p


def exportar_perfil_paquete(db: Session, perfil_id: int) -> Tuple[str, bytes]:
    """
    Empaqueta una versión específica en un archivo JSON autocontenido y portátil
    para enviarlo a otro PC sin sobrescribir la base de datos completa.
    """
    perfil = db.query(models.PerfilHorario).filter(models.PerfilHorario.id == perfil_id).first()
    if not perfil:
        raise ValueError("Perfil de horario no encontrado.")

    cursos_map = {c.id: c for c in db.query(models.Curso).all()}
    profs_map = {p.id: p for p in db.query(models.Profesor).all()}
    cargas_map = {c.id: c for c in db.query(models.CargaAcademica).all()}

    items_raw = json.loads(perfil.datos_json or "[]")
    cursos_usados = {}
    profs_usados = {}
    bloques_portatiles = []

    for it in items_raw:
        c_obj = cursos_map.get(it.get("curso_id"))
        p_obj = profs_map.get(it.get("profesor_id"))
        pie_obj = profs_map.get(it.get("profesor_pie_id"))
        car_obj = cargas_map.get(it.get("carga_academica_id"))

        if c_obj and c_obj.id not in cursos_usados:
            cursos_usados[c_obj.id] = {
                "nombre": c_obj.nombre,
                "nivel": c_obj.nivel,
                "jornada": getattr(c_obj, "jornada", "COMPLETA") or "COMPLETA",
                "sala": c_obj.sala,
            }
        for pr in (p_obj, pie_obj):
            if pr and pr.id not in profs_usados:
                profs_usados[pr.id] = {
                    "nombre": pr.nombre,
                    "tipo": pr.tipo or "Regular",
                    "horas_contrato": pr.horas_contrato or 30,
                    "jornada_laboral": getattr(pr, "jornada_laboral", "COMPLETA") or "COMPLETA",
                    "asiste_consejo_profesores": getattr(pr, "asiste_consejo_profesores", True) is not False,
                }

        bloques_portatiles.append({
            "dia": it.get("dia"),
            "bloque": it.get("bloque"),
            "tipo_actividad": it.get("tipo_actividad", "CLASE_REGULAR"),
            "titulo": it.get("titulo") or "",
            "sala": it.get("sala"),
            "bloque_fijo": bool(it.get("bloque_fijo", False)),
            "curso_nombre": c_obj.nombre if c_obj else None,
            "profesor_nombre": p_obj.nombre if p_obj else None,
            "profesor_pie_nombre": pie_obj.nombre if pie_obj else None,
            "asignatura": car_obj.asignatura if car_obj else it.get("titulo"),
        })

    paquete = {
        "formato": "horarios-alafken-version-v1",
        "exportado_el": datetime.now().isoformat(timespec="seconds"),
        "version": {
            "codigo_version": getattr(perfil, "codigo_version", None) or "v1.0",
            "nombre": perfil.nombre,
            "descripcion": perfil.descripcion,
            "estado": getattr(perfil, "estado", None) or "BORRADOR",
            "notas_cambio": getattr(perfil, "notas_cambio", None),
            "fecha_creacion": perfil.fecha_creacion.isoformat() if perfil.fecha_creacion else None,
            "total_bloques": perfil.total_bloques,
            "total_ventanas": perfil.total_ventanas,
            "score_confort": perfil.score_confort,
            "score_normativa": perfil.score_normativa,
        },
        "catalogo": {
            "cursos": list(cursos_usados.values()),
            "profesores": list(profs_usados.values()),
        },
        "bloques": bloques_portatiles,
    }

    cod = re.sub(r"[^a-zA-Z0-9._-]+", "_", getattr(perfil, "codigo_version", None) or "v1.0")
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", (perfil.nombre or "horario").strip())[:36].strip("_") or "horario"
    stamp = datetime.now().strftime("%Y%m%d")
    filename = f"Horario_{cod}_{slug}_{stamp}.horario.json"
    contenido = json.dumps(paquete, ensure_ascii=False, indent=2).encode("utf-8")
    return filename, contenido


def importar_perfil_paquete(
    db: Session,
    contenido_bytes: bytes,
    activar_inmediatamente: bool = False,
) -> Dict[str, Any]:
    """
    Importa una versión portátil `.horario.json` como una NUEVA versión en el historial local,
    sin sobrescribir ni borrar versiones existentes. Remapea cursos y docentes por nombre.
    """
    try:
        paquete = json.loads(contenido_bytes.decode("utf-8"))
    except Exception as exc:
        raise ValueError(f"El archivo no es un JSON válido: {exc}")

    if not isinstance(paquete, dict) or paquete.get("formato") != "horarios-alafken-version-v1":
        raise ValueError(
            "El archivo no corresponde a una versión exportada del Sistema de Horarios (.horario.json)."
        )

    bloques_in = paquete.get("bloques")
    if not isinstance(bloques_in, list) or not bloques_in:
        raise ValueError("El archivo de versión no contiene bloques de horario.")

    ver_meta = paquete.get("version") or {}
    catalogo = paquete.get("catalogo") or {}

    cursos_by_name = {c.nombre.strip().lower(): c for c in db.query(models.Curso).all()}
    profs_by_name = {p.nombre.strip().lower(): p for p in db.query(models.Profesor).all()}
    cargas_by_key = {
        (c.curso_id, (c.asignatura or "").strip().lower(), c.profesor_regular_id): c
        for c in db.query(models.CargaAcademica).all()
    }

    cursos_creados = 0
    profs_creados = 0

    # Asegurar catálogo mínimo en el PC destino (sin duplicar ni sobrescribir existentes)
    for c_in in catalogo.get("cursos", []):
        nom = str(c_in.get("nombre") or "").strip()
        if not nom:
            continue
        k = nom.lower()
        if k not in cursos_by_name:
            nuevo_c = models.Curso(
                nombre=nom,
                nivel=c_in.get("nivel") or "Basica",
                jornada=c_in.get("jornada") or "COMPLETA",
                sala=c_in.get("sala") or f"Sala {nom}",
            )
            db.add(nuevo_c)
            db.flush()
            cursos_by_name[k] = nuevo_c
            cursos_creados += 1

    for p_in in catalogo.get("profesores", []):
        nom = str(p_in.get("nombre") or "").strip()
        if not nom:
            continue
        k = nom.lower()
        if k not in profs_by_name:
            nuevo_p = models.Profesor(
                nombre=nom,
                tipo=p_in.get("tipo") or "Regular",
                horas_contrato=int(p_in.get("horas_contrato") or 30),
                jornada_laboral=p_in.get("jornada_laboral") or "COMPLETA",
                asiste_consejo_profesores=bool(p_in.get("asiste_consejo_profesores", True)),
            )
            db.add(nuevo_p)
            db.flush()
            profs_by_name[k] = nuevo_p
            profs_creados += 1

    # Reconstruir items con los IDs reales de este PC
    items_mapeados = []
    for b in bloques_in:
        c_nom = str(b.get("curso_nombre") or "").strip()
        p_nom = str(b.get("profesor_nombre") or "").strip()
        pie_nom = str(b.get("profesor_pie_nombre") or "").strip()

        c_obj = cursos_by_name.get(c_nom.lower()) if c_nom else None
        if c_nom and not c_obj:
            c_obj = models.Curso(nombre=c_nom, nivel="Basica", jornada="COMPLETA", sala=f"Sala {c_nom}")
            db.add(c_obj)
            db.flush()
            cursos_by_name[c_nom.lower()] = c_obj
            cursos_creados += 1

        p_obj = profs_by_name.get(p_nom.lower()) if p_nom else None
        if p_nom and not p_obj:
            p_obj = models.Profesor(nombre=p_nom, tipo="Regular", horas_contrato=30, jornada_laboral="COMPLETA")
            db.add(p_obj)
            db.flush()
            profs_by_name[p_nom.lower()] = p_obj
            profs_creados += 1

        pie_obj = profs_by_name.get(pie_nom.lower()) if pie_nom else None
        if pie_nom and not pie_obj:
            pie_obj = models.Profesor(nombre=pie_nom, tipo="PIE", horas_contrato=30, jornada_laboral="COMPLETA")
            db.add(pie_obj)
            db.flush()
            profs_by_name[pie_nom.lower()] = pie_obj
            profs_creados += 1

        asig = str(b.get("asignatura") or b.get("titulo") or "").strip().lower()
        carga_obj = cargas_by_key.get((c_obj.id, asig, p_obj.id)) if (c_obj and p_obj) else None

        items_mapeados.append({
            "carga_academica_id": carga_obj.id if carga_obj else None,
            "profesor_id": p_obj.id if p_obj else None,
            "profesor_pie_id": pie_obj.id if pie_obj else None,
            "curso_id": c_obj.id if c_obj else None,
            "banda_electiva_id": None,
            "grupo_colaborativo_id": None,
            "dia": b.get("dia") or "Lunes",
            "bloque": b.get("bloque") or BLOQUES_DIURNOS[0],
            "tipo_actividad": b.get("tipo_actividad") or "CLASE_REGULAR",
            "titulo": b.get("titulo") or "Clase",
            "sala": b.get("sala"),
            "bloque_fijo": bool(b.get("bloque_fijo", False)),
        })

    nuevo_codigo = calcular_siguiente_codigo_version(db, tipo_salto="menor")
    cod_orig = ver_meta.get("codigo_version") or "v1.0"
    nombre_orig = str(ver_meta.get("nombre") or "Horario Importado").strip()
    estado_orig = ver_meta.get("estado") if ver_meta.get("estado") in ("BORRADOR", "EN_REVISION", "OFICIAL", "ARCHIVADA") else "BORRADOR"

    if activar_inmediatamente:
        crear_auto_respaldo_previo(db, motivo=f"Auto-respaldo antes de activar versión importada '{nombre_orig}'")
        db.query(models.PerfilHorario).update({"es_activo": False})

    nuevo_perfil = models.PerfilHorario(
        codigo_version=nuevo_codigo,
        nombre=nombre_orig,
        descripcion=ver_meta.get("descripcion") or f"Importado desde archivo portátil ({cod_orig})",
        estado=estado_orig,
        notas_cambio=ver_meta.get("notas_cambio") or f"Importado sin sobrescribir versiones previas (origen: {cod_orig}).",
        es_automatico=False,
        origen_version=f"Importado de {cod_orig}",
        es_activo=bool(activar_inmediatamente),
        total_bloques=len(items_mapeados),
        total_ventanas=int(ver_meta.get("total_ventanas") or 0),
        score_confort=float(ver_meta.get("score_confort") or 95.0),
        score_normativa=float(ver_meta.get("score_normativa") or 95.0),
        datos_json=json.dumps(items_mapeados, ensure_ascii=False),
    )
    db.add(nuevo_perfil)
    db.flush()

    if activar_inmediatamente:
        db.query(models.HorarioGenerado).delete()
        for it in items_mapeados:
            db.add(models.HorarioGenerado(
                carga_academica_id=it["carga_academica_id"],
                profesor_id=it["profesor_id"],
                profesor_pie_id=it["profesor_pie_id"],
                curso_id=it["curso_id"],
                banda_electiva_id=it["banda_electiva_id"],
                grupo_colaborativo_id=it["grupo_colaborativo_id"],
                dia=it["dia"],
                bloque=it["bloque"],
                tipo_actividad=it["tipo_actividad"],
                titulo=it["titulo"],
                sala=it["sala"],
                bloque_fijo=it["bloque_fijo"],
            ))

    db.commit()
    db.refresh(nuevo_perfil)

    return {
        "status": "SUCCESS",
        "perfil_id": nuevo_perfil.id,
        "codigo_version": nuevo_perfil.codigo_version,
        "nombre": nuevo_perfil.nombre,
        "activado": activar_inmediatamente,
        "total_bloques": len(items_mapeados),
        "cursos_creados": cursos_creados,
        "profesores_creados": profs_creados,
        "message": (
            f"Versión '{nuevo_perfil.nombre}' ({nuevo_perfil.codigo_version}) importada y activada en pantalla sin sobrescribir tus versiones previas."
            if activar_inmediatamente
            else f"Versión '{nuevo_perfil.nombre}' ({nuevo_perfil.codigo_version}) agregada a tu historial sin sobrescribir ninguna versión existente."
        ),
    }
