"""
services/excel_importer.py
Generador de plantilla Excel oficial e importador masivo seguro para Docentes y Cargas Horarias.
Permite simular (previsualizar sin guardar) antes de confirmar, evitando duplicados.
"""

import io
from typing import Any, Dict, List, Optional
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from sqlalchemy.orm import Session

import models


def _normalizar(texto: Any) -> str:
    return str(texto or "").strip()


def _to_int(val: Any, default: int = 0) -> int:
    try:
        if val is None or str(val).strip() == "":
            return default
        return int(float(str(val).strip()))
    except Exception:
        return default


def _to_bool_si(val: Any, default: bool = True) -> bool:
    s = _normalizar(val).lower()
    if not s:
        return default
    if s in ("no", "n", "0", "false", "falso"):
        return False
    return True


def generar_plantilla_excel(db: Session, incluir_actuales: bool = False) -> bytes:
    wb = openpyxl.Workbook()

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    title_font = Font(name="Calibri", size=14, bold=True, color="0F172A")

    # 1. Hoja Instrucciones
    ws_inst = wb.active
    ws_inst.title = "Instrucciones"
    ws_inst["A1"] = "PLANTILLA DE IMPORTACIÓN MASIVA - SISTEMA DE HORARIOS COLEGIO A-LAFKEN"
    ws_inst["A1"].font = title_font
    instrucciones = [
        "",
        "1. Completa primero la pestaña 'Docentes' con el nombre, tipo (Regular o PIE), horas de contrato y jornada.",
        "2. Luego completa la pestaña 'Cargas Horarias' indicando Curso, Asignatura, Docente Titular y Bloques Semanales.",
        "3. Los nombres de cursos, asignaturas y docentes se comparan sin distinguir mayúsculas/minúsculas para evitar duplicados.",
        "4. Si un curso o asignatura aún no existe en el sistema, se creará automáticamente.",
        "5. Puedes usar 'Simular Importación' antes de guardar para revisar cuántos registros se crearán o actualizarán.",
        "6. Columnas opcionales en Cargas Horarias: Bloques Co-Docencia PIE, Docente PIE, Bloques Aula Recursos, Sala.",
    ]
    for idx, linea in enumerate(instrucciones, start=2):
        ws_inst[f"A{idx}"] = linea
        ws_inst[f"A{idx}"].font = Font(name="Calibri", size=11)
    ws_inst.column_dimensions["A"].width = 110

    # 2. Hoja Docentes
    ws_doc = wb.create_sheet("Docentes")
    headers_doc = ["Nombre", "Tipo", "Horas Contrato", "Jornada", "Asiste Consejo"]
    ws_doc.append(headers_doc)
    for col_idx in range(1, len(headers_doc) + 1):
        cell = ws_doc.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center")

    if incluir_actuales:
        for p in db.query(models.Profesor).order_by(models.Profesor.nombre.asc()).all():
            ws_doc.append([
                p.nombre,
                p.tipo or "Regular",
                p.horas_contrato or 30,
                getattr(p, "jornada_laboral", "COMPLETA") or "COMPLETA",
                "SI" if getattr(p, "asiste_consejo_profesores", True) is not False else "NO",
            ])
    else:
        ws_doc.append(["María Pérez González", "Regular", 34, "COMPLETA", "SI"])
        ws_doc.append(["Carlos Soto Rivas", "PIE", 30, "COMPLETA", "SI"])
        ws_doc.append(["Ana Rojas Díaz", "Regular", 16, "TARDE", "NO"])

    for col_letter, width in [("A", 38), ("B", 14), ("C", 16), ("D", 16), ("E", 16)]:
        ws_doc.column_dimensions[col_letter].width = width

    # 3. Hoja Cargas Horarias
    ws_car = wb.create_sheet("Cargas Horarias")
    headers_car = [
        "Curso",
        "Asignatura",
        "Docente Titular",
        "Bloques Semanales",
        "Bloques Co-Docencia PIE",
        "Docente PIE",
        "Bloques Aula Recursos",
        "Sala",
    ]
    ws_car.append(headers_car)
    for col_idx in range(1, len(headers_car) + 1):
        cell = ws_car.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center")

    if incluir_actuales:
        cargas = db.query(models.CargaAcademica).all()
        profs = {p.id: p.nombre for p in db.query(models.Profesor).all()}
        cursos = {c.id: c.nombre for c in db.query(models.Curso).all()}
        for c in cargas:
            ws_car.append([
                cursos.get(c.curso_id, ""),
                c.asignatura,
                profs.get(c.profesor_regular_id, ""),
                c.bloques_totales or 4,
                c.bloques_co_docencia or 0,
                profs.get(c.profesor_pie_id, "") if c.profesor_pie_id else "",
                c.bloques_aula_recursos or 0,
                c.sala or "",
            ])
    else:
        ws_car.append(["1° Básico", "Lenguaje y Comunicación", "María Pérez González", 8, 2, "Carlos Soto Rivas", 0, ""])
        ws_car.append(["1° Básico", "Matemática", "María Pérez González", 6, 2, "Carlos Soto Rivas", 0, ""])
        ws_car.append(["1° Medio", "Educación Física y Salud", "Ana Rojas Díaz", 2, 0, "", 0, "Gimnasio Techado / Cancha"])

    for col_letter, width in [("A", 18), ("B", 32), ("C", 34), ("D", 18), ("E", 22), ("F", 30), ("G", 20), ("H", 26)]:
        ws_car.column_dimensions[col_letter].width = width

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _inferir_nivel_y_jornada(nombre_curso: str):
    low = nombre_curso.lower()
    if "epja" in low:
        return "EPJA", "VESPERTINA"
    if "pre" in low and ("k" in low or "nt1" in low):
        return "Parvularia", "TARDE"
    if "kínder" in low or "kinder" in low or "nt2" in low:
        return "Parvularia", "MAÑANA"
    if "medio" in low:
        return "Media", "COMPLETA"
    return "Basica", "COMPLETA"


def importar_desde_excel(
    db: Session,
    contenido_bytes: bytes,
    solo_simular: bool = True,
) -> Dict[str, Any]:
    try:
        wb = openpyxl.load_workbook(io.BytesIO(contenido_bytes), data_only=True)
    except Exception as exc:
        raise ValueError(f"El archivo no es un Excel (.xlsx) válido: {exc}")

    # Buscar hojas por nombre flexible
    hojas_map = {name.strip().lower(): wb[name] for name in wb.sheetnames}
    ws_doc = hojas_map.get("docentes") or hojas_map.get("profesores")
    ws_car = hojas_map.get("cargas horarias") or hojas_map.get("cargas") or hojas_map.get("cargas académicas")

    if not ws_doc and not ws_car:
        raise ValueError(
            "El archivo Excel debe incluir al menos una hoja llamada 'Docentes' o 'Cargas Horarias'. "
            "Descarga primero la plantilla oficial."
        )

    profs_by_name = {p.nombre.strip().lower(): p for p in db.query(models.Profesor).all()}
    cursos_by_name = {c.nombre.strip().lower(): c for c in db.query(models.Curso).all()}
    materias_by_name = {m.nombre.strip().lower(): m for m in db.query(models.Materia).all()}
    cargas_existentes = {
        (c.curso_id, c.asignatura.strip().lower(), c.profesor_regular_id): c
        for c in db.query(models.CargaAcademica).all()
    }

    docentes_creados = 0
    docentes_actualizados = 0
    cursos_creados = 0
    materias_creadas = 0
    cargas_creadas = 0
    cargas_actualizadas = 0
    advertencias: List[str] = []
    vista_previa: List[str] = []

    # 1. Procesar hoja Docentes
    if ws_doc:
        rows = list(ws_doc.iter_rows(values_only=True))
        if len(rows) > 1:
            headers = [_normalizar(h).lower() for h in rows[0]]
            idx_nom = next((i for i, h in enumerate(headers) if "nombre" in h), 0)
            idx_tipo = next((i for i, h in enumerate(headers) if "tipo" in h), 1)
            idx_horas = next((i for i, h in enumerate(headers) if "hora" in h or "contrato" in h), 2)
            idx_jorn = next((i for i, h in enumerate(headers) if "jornada" in h), 3)
            idx_cons = next((i for i, h in enumerate(headers) if "consejo" in h), 4)

            for r_num, row in enumerate(rows[1:], start=2):
                nombre = _normalizar(row[idx_nom] if idx_nom < len(row) else "")
                if not nombre:
                    continue
                tipo_raw = _normalizar(row[idx_tipo] if idx_tipo < len(row) else "Regular").upper()
                tipo = "PIE" if tipo_raw == "PIE" else "Regular"
                horas = max(1, min(44, _to_int(row[idx_horas] if idx_horas < len(row) else 30, 30)))
                jorn_raw = _normalizar(row[idx_jorn] if idx_jorn < len(row) else "COMPLETA").upper()
                jornada = jorn_raw if jorn_raw in ("COMPLETA", "MAÑANA", "TARDE", "VESPERTINA") else "COMPLETA"
                asiste_consejo = _to_bool_si(row[idx_cons] if idx_cons < len(row) else "SI", True)

                key = nombre.lower()
                if key in profs_by_name:
                    p = profs_by_name[key]
                    p.tipo = tipo
                    p.horas_contrato = horas
                    p.jornada_laboral = jornada
                    p.asiste_consejo_profesores = asiste_consejo
                    docentes_actualizados += 1
                else:
                    nuevo_p = models.Profesor(
                        nombre=nombre,
                        tipo=tipo,
                        horas_contrato=horas,
                        jornada_laboral=jornada,
                        asiste_consejo_profesores=asiste_consejo,
                    )
                    db.add(nuevo_p)
                    db.flush()
                    profs_by_name[key] = nuevo_p
                    docentes_creados += 1
                    if len(vista_previa) < 15:
                        vista_previa.append(f"+ Docente: {nombre} ({tipo}, {horas}h)")

    # 2. Procesar hoja Cargas Horarias
    if ws_car:
        rows = list(ws_car.iter_rows(values_only=True))
        if len(rows) > 1:
            headers = [_normalizar(h).lower() for h in rows[0]]
            idx_cur = next((i for i, h in enumerate(headers) if "curso" in h), 0)
            idx_asig = next((i for i, h in enumerate(headers) if "asignatura" in h or "ramo" in h or "materia" in h), 1)
            idx_prof = next((i for i, h in enumerate(headers) if "titular" in h or ("docente" in h and "pie" not in h)), 2)
            idx_blq = next((i for i, h in enumerate(headers) if "semanal" in h or "total" in h or h == "bloques"), 3)
            idx_co = next((i for i, h in enumerate(headers) if "co-doc" in h or "codoc" in h), 4)
            idx_pie = next((i for i, h in enumerate(headers) if "pie" in h and ("docente" in h or "prof" in h or "educ" in h)), 5)
            idx_ar = next((i for i, h in enumerate(headers) if "recurso" in h or h == "ar"), 6)
            idx_sala = next((i for i, h in enumerate(headers) if "sala" in h), 7)

            for r_num, row in enumerate(rows[1:], start=2):
                curso_nom = _normalizar(row[idx_cur] if idx_cur < len(row) else "")
                asig_nom = _normalizar(row[idx_asig] if idx_asig < len(row) else "")
                prof_nom = _normalizar(row[idx_prof] if idx_prof < len(row) else "")
                if not curso_nom and not asig_nom and not prof_nom:
                    continue
                if not curso_nom or not asig_nom or not prof_nom:
                    advertencias.append(f"Fila {r_num} de 'Cargas Horarias' omitida: faltan Curso, Asignatura o Docente Titular.")
                    continue

                blq_tot = max(1, min(10, _to_int(row[idx_blq] if idx_blq < len(row) else 4, 4)))
                blq_co = max(0, min(blq_tot, _to_int(row[idx_co] if idx_co < len(row) else 0, 0)))
                pie_nom = _normalizar(row[idx_pie] if idx_pie < len(row) else "")
                blq_ar = max(0, min(6, _to_int(row[idx_ar] if idx_ar < len(row) else 0, 0)))
                sala_nom = _normalizar(row[idx_sala] if idx_sala < len(row) else "") or None

                # Curso
                c_key = curso_nom.lower()
                if c_key not in cursos_by_name:
                    nivel, jornada = _inferir_nivel_y_jornada(curso_nom)
                    nuevo_c = models.Curso(nombre=curso_nom, nivel=nivel, jornada=jornada, sala=f"Sala {curso_nom}")
                    db.add(nuevo_c)
                    db.flush()
                    cursos_by_name[c_key] = nuevo_c
                    cursos_creados += 1
                curso_obj = cursos_by_name[c_key]

                # Materia
                m_key = asig_nom.lower()
                if m_key not in materias_by_name:
                    nueva_m = models.Materia(nombre=asig_nom, area="General")
                    db.add(nueva_m)
                    db.flush()
                    materias_by_name[m_key] = nueva_m
                    materias_creadas += 1

                # Profesor Titular
                p_key = prof_nom.lower()
                if p_key not in profs_by_name:
                    nuevo_p = models.Profesor(nombre=prof_nom, tipo="Regular", horas_contrato=30, jornada_laboral="COMPLETA")
                    db.add(nuevo_p)
                    db.flush()
                    profs_by_name[p_key] = nuevo_p
                    docentes_creados += 1
                prof_obj = profs_by_name[p_key]

                # Profesor PIE (opcional)
                prof_pie_id: Optional[int] = None
                if pie_nom:
                    pie_key = pie_nom.lower()
                    if pie_key not in profs_by_name:
                        nuevo_pie = models.Profesor(nombre=pie_nom, tipo="PIE", horas_contrato=30, jornada_laboral="COMPLETA")
                        db.add(nuevo_pie)
                        db.flush()
                        profs_by_name[pie_key] = nuevo_pie
                        docentes_creados += 1
                    prof_pie_id = profs_by_name[pie_key].id

                ck = (curso_obj.id, asig_nom.lower(), prof_obj.id)
                if ck in cargas_existentes:
                    ex = cargas_existentes[ck]
                    ex.bloques_totales = blq_tot
                    ex.bloques_co_docencia = blq_co
                    ex.profesor_pie_id = prof_pie_id
                    ex.bloques_aula_recursos = blq_ar
                    ex.requiere_pie = bool(blq_co > 0 or blq_ar > 0 or prof_pie_id)
                    if sala_nom:
                        ex.sala = sala_nom
                    cargas_actualizadas += 1
                else:
                    nueva_carga = models.CargaAcademica(
                        curso_id=curso_obj.id,
                        profesor_regular_id=prof_obj.id,
                        profesor_pie_id=prof_pie_id,
                        asignatura=asig_nom,
                        bloques_totales=blq_tot,
                        bloques_co_docencia=blq_co,
                        bloques_aula_recursos=blq_ar,
                        requiere_pie=bool(blq_co > 0 or blq_ar > 0 or prof_pie_id),
                        sala=sala_nom,
                    )
                    db.add(nueva_carga)
                    db.flush()
                    cargas_existentes[ck] = nueva_carga
                    cargas_creadas += 1
                    if len(vista_previa) < 15:
                        vista_previa.append(f"+ Carga: {curso_nom} · {asig_nom} ({blq_tot} blq) — {prof_nom}")

    if solo_simular:
        db.rollback()
    else:
        db.commit()

    return {
        "status": "SIMULACION" if solo_simular else "IMPORTADO",
        "solo_simular": solo_simular,
        "resumen": {
            "docentes_creados": docentes_creados,
            "docentes_actualizados": docentes_actualizados,
            "cursos_creados": cursos_creados,
            "materias_creadas": materias_creadas,
            "cargas_creadas": cargas_creadas,
            "cargas_actualizadas": cargas_actualizadas,
        },
        "advertencias": advertencias[:30],
        "vista_previa": vista_previa,
        "mensaje": (
            "Simulación completada (sin modificar la base de datos). Revisa el resumen y confirma para importar."
            if solo_simular
            else f"¡Importación exitosa! Se crearon {docentes_creados} docentes y {cargas_creadas} cargas nuevas (actualizados: {docentes_actualizados} docentes, {cargas_actualizadas} cargas)."
        ),
    }
