"""
services/pdf_exporter.py
Generador nativo de PDF listo para imprimir (1 página A4 horizontal por Curso o por Docente)
usando `fpdf2` (100% Python puro, compatible con PyInstaller `.exe` offline).
"""

import io
import os
import sys
from datetime import datetime
from functools import lru_cache
from typing import List, Optional, Dict, Tuple
from sqlalchemy.orm import Session, joinedload
from fpdf import FPDF
from PIL import Image as PILImage

import models
from services.solver import (
    DIAS_DEFAULT,
    BLOQUES_DIURNOS,
    BLOQUES_EPJA,
    BLOQUE_CONSEJO_PROFESORES,
    BLOQUE_CONSEJO_PARVULARIA,
)


def _limpiar_texto_pdf(texto: str) -> str:
    """Convierte caracteres Unicode fuera de Latin-1/Windows-1252 para fuentes core de PDF."""
    if not texto:
        return ""
    reemplazos = {
        "•": "-",
        "·": "-",
        "—": "-",
        "–": "-",
        "“": '"',
        "”": '"',
        "‘": "'",
        "’": "'",
        "→": "->",
        "↔": "<->",
        "…": "...",
        "º": "°",
    }
    out = str(texto)
    for k, v in reemplazos.items():
        out = out.replace(k, v)
    return out.encode("latin-1", "replace").decode("latin-1")


def _buscar_logo() -> Optional[str]:
    nombres = ("logocolor.png", "Logo.png", "logo.jpg")
    directorios = []
    if getattr(sys, "frozen", False):
        exe_dir = os.path.dirname(sys.executable)
        meipass = getattr(sys, "_MEIPASS", exe_dir)
        directorios.extend([
            os.path.join(exe_dir, "static"),
            os.path.join(meipass, "static"),
        ])
    base_backend = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    root_dir = os.path.dirname(base_backend)
    directorios.extend([
        os.path.join(base_backend, "static"),
        os.path.join(root_dir, "frontend", "public"),
    ])
    for nombre in nombres:
        for d in directorios:
            path = os.path.join(d, nombre)
            if os.path.exists(path):
                return path
    return None


@lru_cache(maxsize=8)
def _generar_watermark_png_bytes(logo_path: str, opacidad: float = 0.085) -> Tuple[bytes, float]:
    """
    Genera y cachea en memoria una versión translúcida de `logocolor.png` para usar
    como marca de agua limpia y compatible con cualquier visor/impresora PDF.
    Retorna (png_bytes, ratio_alto_sobre_ancho).
    """
    with PILImage.open(logo_path) as im:
        rgba = im.convert("RGBA")
        # Redimensionar suavemente para mantener peso liviano y máxima nitidez
        max_dim = 560
        if max(rgba.size) > max_dim:
            rgba.thumbnail((max_dim, max_dim), PILImage.LANCZOS)
        r, g, b, a = rgba.split()
        a = a.point(lambda px: int(px * opacidad))
        watermark = PILImage.merge("RGBA", (r, g, b, a))
        w, h = watermark.size
        buf = io.BytesIO()
        watermark.save(buf, format="PNG")
        return buf.getvalue(), (h / float(w or 1))


def dibujar_marca_agua_pdf(
    pdf: FPDF,
    logo_path: Optional[str],
    page_w: float,
    page_h: float,
    ancho_mm: float = 88.0,
    opacidad: float = 0.085,
) -> None:
    """Dibuja la marca de agua del logo centrada y translúcida sobre la página actual."""
    if not logo_path or not os.path.exists(logo_path):
        return
    try:
        wm_bytes, ratio = _generar_watermark_png_bytes(logo_path, opacidad)
        alto_mm = ancho_mm * ratio
        x = (page_w - ancho_mm) / 2.0
        y = (page_h - alto_mm) / 2.0 + 7.0
        pdf.image(io.BytesIO(wm_bytes), x=x, y=y, w=ancho_mm, h=alto_mm)
    except Exception:
        pass


def _orden_curso_escolar(curso) -> Tuple[int, str]:
    nom = (curso.nombre or "").lower()
    if "pre" in nom and "k" in nom:
        return (1, nom)
    if "kínder" in nom or "kinder" in nom or "nt2" in nom:
        return (2, nom)
    if "epja" in nom:
        return (50, nom)
    for idx, pref in enumerate(["1°", "2°", "3°", "4°", "5°", "6°", "7°", "8°"]):
        if nom.startswith(pref) or nom.startswith(pref.replace("°", "º")):
            if "medio" in nom or "m" in nom.split(" ")[-1]:
                return (20 + idx, nom)
            return (10 + idx, nom)
    return (40, nom)


class HorarioPDFExporter:
    def __init__(self, db: Session):
        self.db = db

    def generar_pdf_bytes(
        self,
        modo: str = "cursos",
        entidad_id: Optional[int] = None,
    ) -> bytes:
        self.db.expire_all()
        horarios = self.db.query(models.HorarioGenerado).all()
        cursos = sorted(self.db.query(models.Curso).all(), key=_orden_curso_escolar)
        profesores = self.db.query(models.Profesor).order_by(models.Profesor.nombre.asc()).all()
        cargas = {c.id: c for c in self.db.query(models.CargaAcademica).all()}
        profs_map = {p.id: p for p in profesores}
        cursos_map = {c.id: c for c in cursos}
        bandas = {
            b.id: b
            for b in self.db.query(models.BandaElectiva)
            .options(joinedload(models.BandaElectiva.cursos))
            .all()
        }
        grupos = {
            g.id: g
            for g in self.db.query(models.GrupoColaborativo)
            .options(joinedload(models.GrupoColaborativo.profesores))
            .all()
        }

        pdf = FPDF(orientation="L", unit="mm", format="A4")
        pdf.set_auto_page_break(auto=False)
        logo_path = _buscar_logo()
        fecha_str = datetime.now().strftime("%d/%m/%Y %H:%M")

        if modo == "docentes":
            lista_profs = [p for p in profesores if entidad_id is None or p.id == entidad_id]
            if not lista_profs:
                pdf.add_page()
                pdf.set_font("Helvetica", "B", 14)
                pdf.cell(0, 12, "No hay docentes seleccionados para exportar.", ln=True)
            for prof in lista_profs:
                self._dibujar_pagina_docente(
                    pdf, prof, horarios, cursos_map, cargas, grupos, logo_path, fecha_str
                )
        else:
            lista_cursos = [c for c in cursos if entidad_id is None or c.id == entidad_id]
            if not lista_cursos:
                pdf.add_page()
                pdf.set_font("Helvetica", "B", 14)
                pdf.cell(0, 12, "No hay cursos seleccionados para exportar.", ln=True)
            for curso in lista_cursos:
                self._dibujar_pagina_curso(
                    pdf, curso, horarios, profs_map, cargas, bandas, logo_path, fecha_str
                )

        raw = pdf.output()
        return bytes(raw) if isinstance(raw, (bytes, bytearray)) else raw.encode("latin-1")

    def _dibujar_cabecera(
        self,
        pdf: FPDF,
        titulo: str,
        subtitulo: str,
        badge_derecha: str,
        logo_path: Optional[str],
        fecha_str: str,
    ):
        pdf.add_page()
        margen_x = 10
        y_top = 8

        # Barra superior oscura institucional
        pdf.set_fill_color(15, 23, 42)
        pdf.rect(margen_x, y_top, 277, 17, "F")

        x_texto = margen_x + 4
        if logo_path:
            try:
                # Fondo blanco limpio para que logocolor.png destaque sobre la barra oscura
                pdf.set_fill_color(255, 255, 255)
                pdf.rect(margen_x + 2.5, y_top + 1.5, 13.5, 14, "F")
                pdf.image(logo_path, x=margen_x + 3.6, y=y_top + 2.2, h=12.6)
                x_texto = margen_x + 19
            except Exception:
                pass

        pdf.set_xy(x_texto, y_top + 2.5)
        pdf.set_text_color(255, 255, 255)
        pdf.set_font("Helvetica", "B", 13)
        pdf.cell(175, 6, _limpiar_texto_pdf(titulo), ln=False)

        pdf.set_xy(x_texto, y_top + 9.5)
        pdf.set_font("Helvetica", "", 8.5)
        pdf.set_text_color(203, 213, 225)
        pdf.cell(175, 5, _limpiar_texto_pdf(subtitulo), ln=False)

        # Badge derecha
        pdf.set_xy(margen_x + 195, y_top + 2.5)
        pdf.set_font("Helvetica", "B", 9.5)
        pdf.set_text_color(255, 255, 255)
        pdf.cell(78, 6, _limpiar_texto_pdf(badge_derecha), align="R")

        pdf.set_xy(margen_x + 195, y_top + 9.5)
        pdf.set_font("Helvetica", "", 7.5)
        pdf.set_text_color(148, 163, 184)
        pdf.cell(78, 5, _limpiar_texto_pdf(f"Emitido: {fecha_str}"), align="R")

        pdf.set_text_color(15, 23, 42)
        pdf.set_y(y_top + 20)

    def _dibujar_tabla_semanal(
        self,
        pdf: FPDF,
        bloques: List[str],
        celdas: Dict[Tuple[str, str], List[Tuple[str, str, Tuple[int, int, int]]]],
        pie_texto: str,
    ):
        margen_x = 10
        w_bloque = 37
        w_dia = (277 - w_bloque) / 5.0  # 48mm por día

        # Encabezado días
        y_curr = pdf.get_y()
        pdf.set_xy(margen_x, y_curr)
        pdf.set_fill_color(30, 41, 59)
        pdf.set_text_color(255, 255, 255)
        pdf.set_draw_color(148, 163, 184)
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.cell(w_bloque, 7, "HORARIO", border=1, align="C", fill=True)
        for d in DIAS_DEFAULT:
            pdf.cell(w_dia, 7, _limpiar_texto_pdf(d.upper()), border=1, align="C", fill=True)
        y_curr += 7

        # Calcular altura dinámica para que SIEMPRE quepa en 1 página A4 (210mm alto)
        espacio_disponible = 195 - y_curr
        n_filas = max(1, len(bloques))
        row_h = min(22.0, max(11.5, espacio_disponible / n_filas))

        for b in bloques:
            partes_b = b.split("(")
            nom_b = partes_b[0].strip()
            hora_b = "(" + partes_b[1] if len(partes_b) > 1 else ""

            # Columna de bloque
            pdf.set_fill_color(241, 245, 249)
            pdf.set_draw_color(148, 163, 184)
            pdf.rect(margen_x, y_curr, w_bloque, row_h, "DF")
            pdf.set_text_color(15, 23, 42)
            pdf.set_font("Helvetica", "B", 7.8)
            pdf.set_xy(margen_x + 1, y_curr + max(1.5, (row_h - 8) / 2))
            pdf.cell(w_bloque - 2, 4, _limpiar_texto_pdf(nom_b[:22]), align="C")
            if hora_b:
                pdf.set_font("Helvetica", "", 6.8)
                pdf.set_text_color(71, 85, 105)
                pdf.set_xy(margen_x + 1, y_curr + max(5.2, (row_h - 8) / 2 + 4))
                pdf.cell(w_bloque - 2, 3.5, _limpiar_texto_pdf(hora_b), align="C")

            # Celdas Lunes..Viernes
            for idx_d, d in enumerate(DIAS_DEFAULT):
                x_c = margen_x + w_bloque + idx_d * w_dia
                items = celdas.get((d, b), [])
                if items:
                    bg = items[0][2]
                    pdf.set_fill_color(*bg)
                else:
                    pdf.set_fill_color(255, 255, 255)
                pdf.rect(x_c, y_curr, w_dia, row_h, "DF")

                if items:
                    # Combinar si hay más de 1 item (ej. Electivos simultáneos)
                    linea1 = " / ".join(it[0] for it in items[:2])
                    if len(items) > 2:
                        linea1 += f" (+{len(items) - 2})"
                    linea2 = items[0][1] if len(items) == 1 else "Electivos simultáneos"

                    pdf.set_text_color(15, 23, 42)
                    pdf.set_font("Helvetica", "B", 7.2 if row_h >= 14 else 6.6)
                    pdf.set_xy(x_c + 1.2, y_curr + 1.3)
                    pdf.multi_cell(w_dia - 2.4, 3.2, _limpiar_texto_pdf(linea1[:58]), align="L")

                    if linea2 and row_h >= 12.5:
                        pdf.set_text_color(71, 85, 105)
                        pdf.set_font("Helvetica", "", 6.3)
                        pdf.set_xy(x_c + 1.2, y_curr + row_h - 4.5)
                        pdf.cell(w_dia - 2.4, 3.5, _limpiar_texto_pdf(linea2[:36]), align="L")
                else:
                    pdf.set_text_color(203, 213, 225)
                    pdf.set_font("Helvetica", "", 7)
                    pdf.set_xy(x_c, y_curr + (row_h - 4) / 2)
                    pdf.cell(w_dia, 4, "-", align="C")

            y_curr += row_h

        # Pie de página limpio
        pdf.set_xy(margen_x, 198)
        pdf.set_font("Helvetica", "I", 7.5)
        pdf.set_text_color(100, 116, 139)
        pdf.cell(277, 5, _limpiar_texto_pdf(pie_texto), align="L")

        # Marca de agua translúcida centrada con logocolor.png
        dibujar_marca_agua_pdf(pdf, _buscar_logo(), page_w=297.0, page_h=210.0, ancho_mm=84.0, opacidad=0.085)

    def _color_actividad(self, tipo: str) -> Tuple[int, int, int]:
        colores = {
            "CLASE_REGULAR": (248, 250, 252),
            "CO_DOCENCIA": (243, 232, 255),
            "AULA_RECURSOS": (209, 250, 229),
            "ELECTIVO": (224, 231, 255),
            "TRABAJO_COLABORATIVO": (224, 242, 254),
            "CONSEJO_PROFESORES": (254, 243, 199),
            "CONSEJO_PARVULARIA": (254, 243, 199),
            "LEY_20903": (254, 249, 195),
            "TRABAJO_PEDAGOGICO": (254, 249, 195),
            "REUNION_COORDINACION": (254, 243, 199),
            "ATENCION_APODERADOS": (255, 237, 213),
        }
        return colores.get(tipo, (248, 250, 252))

    def _dibujar_pagina_curso(
        self,
        pdf: FPDF,
        curso,
        horarios: List[models.HorarioGenerado],
        profs_map: dict,
        cargas: dict,
        bandas: dict,
        logo_path: Optional[str],
        fecha_str: str,
    ):
        celdas: Dict[Tuple[str, str], List[Tuple[str, str, Tuple[int, int, int]]]] = {}
        total_blq = 0
        for h in horarios:
            if h.tipo_actividad in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA"):
                continue
            es_del_curso = h.curso_id == curso.id
            if not es_del_curso and h.banda_electiva_id and h.banda_electiva_id in bandas:
                bnd = bandas[h.banda_electiva_id]
                es_del_curso = any(c.id == curso.id for c in bnd.cursos)
            if not es_del_curso:
                continue

            prof = profs_map.get(h.profesor_id)
            prof_nom = ((prof.nombre or "").split("(")[0].strip() if prof else "")
            if h.tipo_actividad == "CO_DOCENCIA" and h.profesor_pie_id in profs_map:
                pie_nom = (profs_map[h.profesor_pie_id].nombre or "").split("(")[0].strip()
                prof_nom = f"{prof_nom} + PIE {pie_nom}"

            titulo = (h.titulo or "").replace("Electivo: ", "")
            if h.carga_academica_id in cargas:
                titulo = cargas[h.carga_academica_id].asignatura or titulo
                if h.tipo_actividad == "CO_DOCENCIA":
                    titulo += " (PIE)"
            sub = prof_nom
            if h.sala:
                sub = f"{prof_nom} | {h.sala}" if prof_nom else h.sala

            tipo_act = h.tipo_actividad or "CLASE_REGULAR"
            celdas.setdefault((h.dia, h.bloque), []).append((titulo, sub, self._color_actividad(tipo_act)))
            total_blq += 1

        # Determinar bloques exactos del curso
        c_nom_seguro = curso.nombre or ""
        if curso.nivel == "EPJA" or getattr(curso, "jornada", "") == "VESPERTINA":
            bloques = list(BLOQUES_EPJA)
        elif curso.nivel == "Parvularia":
            bloques = BLOQUES_DIURNOS[6:10] if "pre" in c_nom_seguro.lower() else BLOQUES_DIURNOS[:6]
        else:
            max_idx = 5 if (c_nom_seguro.startswith("1°") or c_nom_seguro.startswith("2°")) and curso.nivel == "Basica" else (7 if curso.nivel == "Basica" else 8)
            for (_, b_k) in celdas.keys():
                if b_k in BLOQUES_DIURNOS:
                    max_idx = max(max_idx, BLOQUES_DIURNOS.index(b_k))
            bloques = BLOQUES_DIURNOS[: max_idx + 1]

        self._dibujar_cabecera(
            pdf,
            titulo=f"HORARIO DE CLASES - {curso.nombre.upper()}",
            subtitulo=f"Colegio A-Lafken  |  Nivel: {curso.nivel}  |  Sala base: {curso.sala or 'Asignada'}",
            badge_derecha=f"{len(celdas)} bloques semanales",
            logo_path=logo_path,
            fecha_str=fecha_str,
        )
        self._dibujar_tabla_semanal(
            pdf,
            bloques,
            celdas,
            pie_texto="Recreos: 09:30-09:50 y 11:20-11:40  |  Almuerzo: 13:10-13:55  |  Sistema Generador de Horarios Colegio A-Lafken",
        )

    def _dibujar_pagina_docente(
        self,
        pdf: FPDF,
        prof,
        horarios: List[models.HorarioGenerado],
        cursos_map: dict,
        cargas: dict,
        grupos: dict,
        logo_path: Optional[str],
        fecha_str: str,
    ):
        celdas: Dict[Tuple[str, str], List[Tuple[str, str, Tuple[int, int, int]]]] = {}
        tiene_epja = False
        tiene_consejo = False
        tiene_consejo_parv = False
        blq_aula = 0
        blq_no_lect = 0

        for h in horarios:
            pertenece = h.profesor_id == prof.id or h.profesor_pie_id == prof.id
            if not pertenece and h.grupo_colaborativo_id and h.grupo_colaborativo_id in grupos:
                pertenece = any(p.id == prof.id for p in grupos[h.grupo_colaborativo_id].profesores)
            if not pertenece:
                continue

            if h.bloque in BLOQUES_EPJA:
                tiene_epja = True
            if h.bloque == BLOQUE_CONSEJO_PROFESORES:
                tiene_consejo = True
            if h.bloque == BLOQUE_CONSEJO_PARVULARIA:
                tiene_consejo_parv = True

            if h.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA", "AULA_RECURSOS", "ELECTIVO"):
                blq_aula += 1
            else:
                blq_no_lect += 1

            curso = cursos_map.get(h.curso_id)
            asig = cargas[h.carga_academica_id].asignatura if h.carga_academica_id in cargas else (h.titulo or "")
            linea1 = f"{curso.nombre}: {asig}" if curso else (asig or h.titulo or "")
            tipo_act = h.tipo_actividad or "CLASE_REGULAR"
            linea2 = h.sala or tipo_act.replace("_", " ").title()
            celdas.setdefault((h.dia, h.bloque), []).append((linea1, linea2, self._color_actividad(tipo_act)))

        max_diurno = 8
        for (_, b_k) in celdas.keys():
            if b_k in BLOQUES_DIURNOS:
                max_diurno = max(max_diurno, BLOQUES_DIURNOS.index(b_k))
        bloques = list(BLOQUES_DIURNOS[: max_diurno + 1])
        if tiene_consejo_parv:
            bloques.append(BLOQUE_CONSEJO_PARVULARIA)
        if tiene_consejo:
            bloques.append(BLOQUE_CONSEJO_PROFESORES)
        if tiene_epja:
            bloques.extend(BLOQUES_EPJA)

        nombre_limpio = prof.nombre.split("(")[0].strip()
        consejo_txt = "Asiste a Consejo" if getattr(prof, "asiste_consejo_profesores", True) is not False else "Exento de Consejo"
        self._dibujar_cabecera(
            pdf,
            titulo=f"HORARIO DOCENTE - {nombre_limpio.upper()}",
            subtitulo=f"Tipo: {prof.tipo}  |  Contrato: {prof.horas_contrato}h  |  Jornada: {getattr(prof, 'jornada_laboral', 'COMPLETA')}  |  {consejo_txt}",
            badge_derecha=f"Aula: {blq_aula} blq  |  No Lectivas: {blq_no_lect} blq",
            logo_path=logo_path,
            fecha_str=fecha_str,
        )
        self._dibujar_tabla_semanal(
            pdf,
            bloques,
            celdas,
            pie_texto=f"Docente: {prof.nombre}  |  Total asignado: {blq_aula + blq_no_lect} bloques  |  Colegio A-Lafken",
        )
