"""
services/excel_exporter.py
Servicio de Exportación Masiva a Microsoft Excel (.xlsx) Institucional Oficial.
Genera un libro multi-pestaña 100% sincronizado con la grilla activa en base de datos:
1. 'Sábana General': Consolidado de todos los bloques del colegio con filtros (cols A-J).
2. 'Horarios por Curso': Grillas semanales ordenadas escolarmente (incluye Electivos simultáneos, Co-Docencia y AR).
3. 'Horarios por Docente': Grillas individuales con Consejo de Profesores, Consejo Parvularia, EPJA y desglose real.
4. 'Auditoría Ley 20.903': Nómina contractual con verificación de proporción 65/35.
5. 'Planes MINEDUC & PIE': Cobertura de planes de estudio (incluye Electivos y EPJA) y equipos Decreto 170.
"""

from typing import Dict, List, Any, Tuple
import io
import math
import re
from datetime import datetime
from sqlalchemy.orm import Session, joinedload
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.drawing.image import Image as XLImage
from PIL import Image as PILImage
from services.pdf_exporter import _buscar_logo

from models import (
    Profesor,
    Curso,
    HorarioGenerado,
    GrupoColaborativo,
    BandaElectiva,
    CargaAcademica,
)

DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"]

BLOQUES_DIURNOS = [
    ("Bloque 1", "08:00 - 08:45"),
    ("Bloque 2", "08:45 - 09:30"),
    ("Bloque 3", "09:50 - 10:35"),
    ("Bloque 4", "10:35 - 11:20"),
    ("Bloque 5", "11:40 - 12:25"),
    ("Bloque 6", "12:25 - 13:10"),
    ("Bloque 7", "13:55 - 14:40"),
    ("Bloque 8", "14:40 - 15:25"),
    ("Bloque 9", "15:25 - 16:10"),
    ("Bloque 10 Tarde", "16:10 - 16:55"),
]

BLOQUE_CONSEJO_PARVULARIA = ("Consejo Técnico Parvularia", "15:55 - 17:00")
BLOQUE_CONSEJO = ("Consejo de Profesores", "16:30 - 18:30")

BLOQUES_EPJA = [
    ("Bloque 11 EPJA", "17:00 - 18:30"),
    ("Bloque 12 EPJA", "18:40 - 20:10"),
    ("Bloque 13 EPJA", "20:20 - 21:50"),
]

# Estilos Institucionales
FONT_NAME = "Segoe UI"

FONT_TITULO_PRINCIPAL = Font(name=FONT_NAME, size=14, bold=True, color="FFFFFF")
FONT_SUBTITULO = Font(name=FONT_NAME, size=10, italic=True, color="E2E8F0")
FONT_TH = Font(name=FONT_NAME, size=10, bold=True, color="FFFFFF")
FONT_CURSO_HEADER = Font(name=FONT_NAME, size=12, bold=True, color="FFFFFF")
FONT_DOCENTE_HEADER = Font(name=FONT_NAME, size=12, bold=True, color="FFFFFF")
FONT_INFO = Font(name=FONT_NAME, size=9.5, italic=True, color="475569")
FONT_CELDA = Font(name=FONT_NAME, size=9.5, color="0F172A")
FONT_CELDA_BOLD = Font(name=FONT_NAME, size=9.5, bold=True, color="0F172A")
FONT_ALERTA = Font(name=FONT_NAME, size=9.5, bold=True, color="991B1B")
FONT_EXITO = Font(name=FONT_NAME, size=9.5, bold=True, color="065F46")

FILL_NAVY_DARK = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
FILL_INDIGO_HEADER = PatternFill(start_color="312E81", end_color="312E81", fill_type="solid")
FILL_SLATE_HEADER = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
FILL_SUBHEADER = PatternFill(start_color="334155", end_color="334155", fill_type="solid")
FILL_TEAL_HEADER = PatternFill(start_color="0F766E", end_color="0F766E", fill_type="solid")
FILL_PURPLE_HEADER = PatternFill(start_color="581C87", end_color="581C87", fill_type="solid")

# Fills para celdas temáticas de horarios
FILL_CLASE = PatternFill(start_color="EEF2FF", end_color="EEF2FF", fill_type="solid")
FILL_CO_DOCENCIA = PatternFill(start_color="F5F3FF", end_color="F5F3FF", fill_type="solid")
FILL_ELECTIVO = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")
FILL_NO_LECTIVA = PatternFill(start_color="ECFDF5", end_color="ECFDF5", fill_type="solid")
FILL_CONSEJO = PatternFill(start_color="FFE4E6", end_color="FFE4E6", fill_type="solid")
FILL_COLAB = PatternFill(start_color="E0F2FE", end_color="E0F2FE", fill_type="solid")
FILL_VACIO = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")

BORDER_THIN_GRAY = Border(
    left=Side(style="thin", color="CBD5E1"),
    right=Side(style="thin", color="CBD5E1"),
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)

ALIGN_CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
ALIGN_LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
ALIGN_RIGHT = Alignment(horizontal="right", vertical="center")


def normalizar_bloque(b_str: str) -> str:
    """Extrae el prefijo limpio del bloque (ej: 'Bloque 1 (08:00 - 08:45)' -> 'Bloque 1')."""
    if not b_str:
        return ""
    if "(" in b_str:
        return b_str.split("(")[0].strip()
    return b_str.strip()


def normalizar_dia(d_str: str) -> str:
    """Normaliza tildes para comparar días de forma segura (Miércoles == Miercoles)."""
    return (d_str or "").strip().lower().replace("é", "e").replace("á", "a")


def orden_escolar_curso(nombre: str) -> int:
    n = (nombre or "").lower()
    if "nt1" in n or "pre-k" in n or "prek" in n:
        return 1
    if "nt2" in n or "kínder" in n or "kinder" in n:
        return 2
    if "epja" in n:
        m = re.search(r"\d+", n)
        return 300 + (int(m.group()) if m else 9)
    m = re.search(r"\d+", n)
    num = int(m.group()) if m else 50
    if "básic" in n or "basic" in n:
        return 10 + num
    if "medio" in n:
        return 100 + num
    return 200 + num


def nombre_corto_docente(nombre: str) -> str:
    """Retorna Nombre + Apellido limpio sin paréntesis de correo/jefatura."""
    base = (nombre or "").split("(")[0].strip()
    partes = base.split()
    if len(partes) >= 2:
        return f"{partes[0]} {partes[1]}"
    return base or "—"


def formatear_minutos_corto(minutos: int) -> str:
    m = int(minutos or 0)
    h = m // 60
    rem = m % 60
    if h == 0:
        return f"{rem}m"
    if rem == 0:
        return f"{h}h"
    return f"{h}h {rem:02d}m"


class ExcelExportService:
    def __init__(self, db: Session):
        self.db = db

    def generar_workbook_institucional(self) -> io.BytesIO:
        """
        Construye el libro Excel completo con las 5 pestañas oficiales formateadas,
        reflejando exactamente los registros vigentes de horarios_generados.
        """
        # Asegurar lectura fresca desde SQLite (evita cualquier objeto cacheado en sesión)
        self.db.expire_all()
        wb = openpyxl.Workbook()

        profesores = (
            self.db.query(Profesor)
            .options(
                joinedload(Profesor.cargas_regulares),
                joinedload(Profesor.cargas_pie),
                joinedload(Profesor.grupos_colaborativos),
            )
            .all()
        )
        profesores.sort(key=lambda p: (p.nombre or "").lower())
        prof_dict = {p.id: p for p in profesores}

        cursos = self.db.query(Curso).all()
        cursos.sort(key=lambda c: orden_escolar_curso(c.nombre))
        curso_dict = {c.id: c for c in cursos}

        horarios = (
            self.db.query(HorarioGenerado)
            .options(
                joinedload(HorarioGenerado.curso),
                joinedload(HorarioGenerado.profesor),
                joinedload(HorarioGenerado.profesor_pie),
                joinedload(HorarioGenerado.banda_electiva).joinedload(BandaElectiva.cursos),
                joinedload(HorarioGenerado.grupo_colaborativo),
            )
            .all()
        )

        grupos_colab = self.db.query(GrupoColaborativo).options(joinedload(GrupoColaborativo.profesores)).all()
        bandas = self.db.query(BandaElectiva).options(joinedload(BandaElectiva.cursos)).all()

        # 1. Pestaña: Sábana General Consolidada
        ws1 = wb.active
        ws1.title = "Sábana General"
        self._construir_sabana_general(ws1, horarios, curso_dict, prof_dict)

        # 2. Pestaña: Horarios por Curso
        ws2 = wb.create_sheet(title="Horarios por Curso")
        self._construir_horarios_por_curso(ws2, cursos, horarios, bandas)

        # 3. Pestaña: Horarios por Docente
        ws3 = wb.create_sheet(title="Horarios por Docente")
        self._construir_horarios_por_docente(ws3, profesores, horarios)

        # 4. Pestaña: Auditoría Ley 20.903
        ws4 = wb.create_sheet(title="Auditoría Ley 20.903")
        self._construir_auditoria_ley_20903(ws4, profesores, horarios)

        # 5. Pestaña: Planes MINEDUC & PIE
        ws5 = wb.create_sheet(title="Planes MINEDUC & PIE")
        self._construir_planes_y_pie(ws5, cursos, horarios, bandas, grupos_colab)

        # Insertar logocolor.png en la cabecera institucional de cada hoja del libro Excel
        logo_path = _buscar_logo()
        if logo_path:
            try:
                with PILImage.open(logo_path) as im_orig:
                    rgba = im_orig.convert("RGBA")
                    rgba.thumbnail((120, 120), PILImage.LANCZOS)
                    logo_buf_bytes = io.BytesIO()
                    rgba.save(logo_buf_bytes, format="PNG")
                    raw_logo_png = logo_buf_bytes.getvalue()
                for ws_hoja in (ws1, ws2, ws3, ws4, ws5):
                    xl_img = XLImage(io.BytesIO(raw_logo_png))
                    xl_img.height = 44
                    xl_img.width = int(44 * (rgba.size[0] / float(rgba.size[1] or 1)))
                    ws_hoja.add_image(xl_img, "A1")
                    ws_hoja.row_dimensions[1].height = max(ws_hoja.row_dimensions[1].height or 28, 34)
            except Exception:
                pass

        output = io.BytesIO()
        wb.save(output)
        output.seek(0)
        return output

    # =========================================================================
    # 1. SÁBANA GENERAL
    # =========================================================================
    def _construir_sabana_general(
        self,
        ws,
        horarios: List[HorarioGenerado],
        curso_dict: Dict[int, Curso],
        prof_dict: Dict[int, Profesor],
    ):
        ws.views.sheetView[0].showGridLines = True

        ws.merge_cells("A1:J1")
        ws["A1"] = "COLEGIO A-LAFKEN • HORARIOS ESCOLARES 2026"
        ws["A1"].font = FONT_TITULO_PRINCIPAL
        ws["A1"].fill = FILL_NAVY_DARK
        ws["A1"].alignment = ALIGN_CENTER
        ws.row_dimensions[1].height = 28

        ws.merge_cells("A2:J2")
        ws["A2"] = f"Generado con Motor OR-Tools • Total Registros: {len(horarios)} bloques • Emisión: {datetime.now().strftime('%d/%m/%Y %H:%M')}"
        ws["A2"].font = FONT_SUBTITULO
        ws["A2"].fill = FILL_SLATE_HEADER
        ws["A2"].alignment = ALIGN_CENTER
        ws.row_dimensions[2].height = 18

        headers = [
            "Día",
            "Bloque Horario",
            "Horario Oficial",
            "Nivel",
            "Curso",
            "Asignatura / Actividad",
            "Espacio / Sala",
            "Docente Regular / Responsable",
            "Co-Docencia PIE",
            "Tipo de Actividad",
        ]

        ws.row_dimensions[4].height = 24
        for col_idx, h in enumerate(headers, start=1):
            cell = ws.cell(row=4, column=col_idx, value=h)
            cell.font = FONT_TH
            cell.fill = FILL_INDIGO_HEADER
            cell.alignment = ALIGN_CENTER
            cell.border = BORDER_THIN_GRAY

        dias_norm = [normalizar_dia(d) for d in DIAS_SEMANA]

        def clave_orden(h: HorarioGenerado):
            dn = normalizar_dia(h.dia)
            d_idx = dias_norm.index(dn) if dn in dias_norm else 99
            b_norm = normalizar_bloque(h.bloque)
            b_num = 99
            for idx, (b_name, _) in enumerate(BLOQUES_DIURNOS):
                if b_name == b_norm:
                    b_num = idx
                    break
            if "Parvularia" in h.bloque:
                b_num = 10
            elif "Consejo" in h.bloque:
                b_num = 11
            elif "EPJA" in h.bloque:
                if "11" in h.bloque:
                    b_num = 12
                elif "12" in h.bloque:
                    b_num = 13
                else:
                    b_num = 14
            c_ord = orden_escolar_curso(h.curso.nombre) if h.curso else 999
            return (d_idx, b_num, c_ord, h.titulo or "")

        horarios_ordenados = sorted(horarios, key=clave_orden)
        catalogo_bloques = BLOQUES_DIURNOS + [BLOQUE_CONSEJO_PARVULARIA, BLOQUE_CONSEJO] + BLOQUES_EPJA

        row_curr = 5
        for h in horarios_ordenados:
            b_norm = normalizar_bloque(h.bloque)
            horario_str = "—"
            if "(" in (h.bloque or "") and ")" in (h.bloque or ""):
                horario_str = h.bloque.split("(", 1)[1].rsplit(")", 1)[0].strip()
            else:
                for b_name, b_hor in catalogo_bloques:
                    if b_name == b_norm:
                        horario_str = b_hor
                        break

            if h.curso:
                curso_nom = h.curso.nombre
                curso_niv = h.curso.nivel
            elif h.banda_electiva and h.banda_electiva.cursos:
                curso_nom = " / ".join(
                    c.nombre for c in sorted(h.banda_electiva.cursos, key=lambda x: orden_escolar_curso(x.nombre))
                )
                curso_niv = "Media"
            elif h.tipo_actividad == "CONSEJO_PROFESORES":
                curso_nom = "Consejo de Profesores"
                curso_niv = "Docentes"
            elif h.tipo_actividad == "CONSEJO_PARVULARIA":
                curso_nom = "Consejo Parvularia"
                curso_niv = "Parvularia"
            else:
                curso_nom = "Institucional / Docente"
                curso_niv = "General"

            prof_reg_nom = h.profesor.nombre if h.profesor else "—"
            prof_pie_nom = h.profesor_pie.nombre if h.profesor_pie else "—"

            vals = [
                h.dia,
                b_norm,
                horario_str,
                curso_niv,
                curso_nom,
                h.titulo,
                h.sala or "—",
                prof_reg_nom,
                prof_pie_nom,
                h.tipo_actividad,
            ]

            ws.row_dimensions[row_curr].height = 19
            for col_idx, val in enumerate(vals, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=val)
                cell.font = FONT_CELDA
                cell.border = BORDER_THIN_GRAY
                cell.alignment = ALIGN_CENTER if col_idx in (1, 2, 3, 4, 10) else ALIGN_LEFT

                if h.tipo_actividad == "CO_DOCENCIA":
                    cell.fill = FILL_CO_DOCENCIA
                elif h.tipo_actividad == "ELECTIVO":
                    cell.fill = FILL_ELECTIVO
                elif h.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS"):
                    cell.fill = FILL_NO_LECTIVA
                elif h.tipo_actividad in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA"):
                    cell.fill = FILL_CONSEJO
                elif h.tipo_actividad == "TRABAJO_COLABORATIVO":
                    cell.fill = FILL_COLAB
                elif row_curr % 2 == 0:
                    cell.fill = FILL_VACIO

            row_curr += 1

        ws.auto_filter.ref = f"A4:J{max(4, row_curr - 1)}"
        self._ajustar_anchos(ws, max_anchos={"F": 35, "G": 24, "H": 30, "I": 28, "J": 22})

    # =========================================================================
    # 2. HORARIOS POR CURSO
    # =========================================================================
    def _construir_horarios_por_curso(
        self,
        ws,
        cursos: List[Curso],
        horarios: List[HorarioGenerado],
        bandas: List[BandaElectiva],
    ):
        ws.views.sheetView[0].showGridLines = True
        row_curr = 1

        # Mapeo de TODOS los electivos simultáneos por (curso_id, dia_norm, b_norm)
        electivos_por_curso: Dict[Tuple[int, str, str], List[HorarioGenerado]] = {}
        for b in bandas:
            h_banda = [h for h in horarios if h.banda_electiva_id == b.id]
            for h in h_banda:
                key_b = normalizar_bloque(h.bloque)
                key_d = normalizar_dia(h.dia)
                for c in b.cursos:
                    electivos_por_curso.setdefault((c.id, key_d, key_b), []).append(h)

        for curso in cursos:
            ws.merge_cells(f"A{row_curr}:G{row_curr}")
            header_cell = ws[f"A{row_curr}"]
            header_cell.value = f"HORARIO OFICIAL • {curso.nombre.upper()} ({curso.nivel} • Jornada {curso.jornada})"
            header_cell.font = FONT_CURSO_HEADER
            header_cell.fill = (
                FILL_INDIGO_HEADER
                if curso.nivel == "Media"
                else (FILL_TEAL_HEADER if curso.nivel == "Basica" else FILL_PURPLE_HEADER)
            )
            header_cell.alignment = ALIGN_CENTER
            ws.row_dimensions[row_curr].height = 24
            row_curr += 1

            headers = ["Bloque", "Horario"] + DIAS_SEMANA
            ws.row_dimensions[row_curr].height = 20
            for col_idx, h_col in enumerate(headers, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=h_col)
                cell.font = FONT_TH
                cell.fill = FILL_SLATE_HEADER
                cell.alignment = ALIGN_CENTER
                cell.border = BORDER_THIN_GRAY
            row_curr += 1

            # Bloques visibles exactamente acordes al nivel/jornada del curso
            es_epja = curso.nivel == "EPJA" or curso.jornada == "VESPERTINA"
            if es_epja:
                bloques_curso = BLOQUES_EPJA
            elif curso.nivel == "Parvularia" and (curso.jornada == "TARDE" or "Pre" in curso.nombre):
                bloques_curso = BLOQUES_DIURNOS[6:10]  # Bloques 7 a 10
            elif curso.nivel == "Parvularia" or curso.jornada == "MAÑANA" or curso.nombre.startswith("1° B") or curso.nombre.startswith("2° B"):
                bloques_curso = BLOQUES_DIURNOS[:6]
            elif curso.nivel == "Basica":
                bloques_curso = BLOQUES_DIURNOS[:8]
            else:
                bloques_curso = BLOQUES_DIURNOS[:9]

            # Nunca mostrar Consejo de Profesores en grilla de alumnos
            h_curso = [
                h for h in horarios
                if h.curso_id == curso.id and h.tipo_actividad not in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA")
            ]

            for b_nom, b_hor in bloques_curso:
                max_lineas_fila = 2
                cell_b = ws.cell(row=row_curr, column=1, value=b_nom)
                cell_b.font = FONT_CELDA_BOLD
                cell_b.alignment = ALIGN_CENTER
                cell_b.border = BORDER_THIN_GRAY
                cell_b.fill = FILL_VACIO

                cell_h = ws.cell(row=row_curr, column=2, value=b_hor)
                cell_h.font = FONT_INFO
                cell_h.alignment = ALIGN_CENTER
                cell_h.border = BORDER_THIN_GRAY
                cell_h.fill = FILL_VACIO

                for col_d_idx, dia in enumerate(DIAS_SEMANA, start=3):
                    d_norm = normalizar_dia(dia)
                    matches = [
                        h for h in h_curso
                        if normalizar_dia(h.dia) == d_norm and normalizar_bloque(h.bloque) == b_nom
                    ]
                    elec_matches = electivos_por_curso.get((curso.id, d_norm, b_nom), [])

                    # Priorizar clases regulares / co-docencia antes de Aula de Recursos
                    matches.sort(key=lambda x: 0 if x.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA") else 1)

                    texto_celda = "—"
                    fill_celda = FILL_VACIO

                    if matches or elec_matches:
                        partes_txt = []
                        for m in matches:
                            linea = m.titulo or "Clase"
                            if m.tipo_actividad == "AULA_RECURSOS":
                                linea = f"[AR] {linea}"
                            if m.sala:
                                linea += f" ({m.sala})"
                            if m.profesor:
                                linea += f"\nProf: {nombre_corto_docente(m.profesor.nombre)}"
                            if m.profesor_pie:
                                linea += f" + PIE: {nombre_corto_docente(m.profesor_pie.nombre)}"
                            partes_txt.append(linea)

                        if elec_matches:
                            elec_lineas = []
                            for em in elec_matches:
                                prof_e = nombre_corto_docente(em.profesor.nombre) if em.profesor else ""
                                sala_e = f" [{em.sala}]" if em.sala else ""
                                elec_lineas.append(f"• {em.titulo}{sala_e}" + (f" ({prof_e})" if prof_e else ""))
                            partes_txt.append("ELECTIVOS:\n" + "\n".join(elec_lineas))

                        texto_celda = "\n---\n".join(partes_txt)
                        max_lineas_fila = max(max_lineas_fila, texto_celda.count("\n") + 1)

                        if elec_matches and not matches:
                            fill_celda = FILL_ELECTIVO
                        elif any(m.tipo_actividad == "CO_DOCENCIA" for m in matches):
                            fill_celda = FILL_CO_DOCENCIA
                        elif any(m.tipo_actividad == "CLASE_REGULAR" for m in matches):
                            fill_celda = FILL_CLASE
                        else:
                            fill_celda = FILL_NO_LECTIVA

                    cell_dia = ws.cell(row=row_curr, column=col_d_idx, value=texto_celda)
                    cell_dia.font = FONT_CELDA
                    cell_dia.alignment = ALIGN_CENTER
                    cell_dia.border = BORDER_THIN_GRAY
                    cell_dia.fill = fill_celda

                ws.row_dimensions[row_curr].height = max(36, min(115, max_lineas_fila * 15))
                row_curr += 1

            row_curr += 2

        self._ajustar_anchos(ws, max_anchos={"A": 18, "B": 15, "C": 26, "D": 26, "E": 26, "F": 26, "G": 26})

    # =========================================================================
    # 3. HORARIOS POR DOCENTE
    # =========================================================================
    def _construir_horarios_por_docente(
        self,
        ws,
        profesores: List[Profesor],
        horarios: List[HorarioGenerado],
    ):
        ws.views.sheetView[0].showGridLines = True
        row_curr = 1

        for prof in profesores:
            h_prof = [
                h for h in horarios
                if h.profesor_id == prof.id or h.profesor_pie_id == prof.id
            ]

            ws.merge_cells(f"A{row_curr}:G{row_curr}")
            header_cell = ws[f"A{row_curr}"]
            header_cell.value = f"{prof.nombre.upper()} ({prof.tipo} • Contrato: {prof.horas_contrato}h | Jornada {prof.jornada_laboral})"
            header_cell.font = FONT_DOCENTE_HEADER
            header_cell.fill = FILL_PURPLE_HEADER if prof.tipo == "PIE" else FILL_INDIGO_HEADER
            header_cell.alignment = ALIGN_CENTER
            ws.row_dimensions[row_curr].height = 24
            row_curr += 1

            # Sub-cabecera fiel a la configuración actual del docente
            asiste_consejo = getattr(prof, "asiste_consejo_profesores", True) is not False
            ley_txt = formatear_minutos_corto(getattr(prof, "minutos_ley_20903", (prof.horas_ley_20903 or 0) * 60))
            tped_txt = formatear_minutos_corto(getattr(prof, "minutos_trabajo_pedagogico", (prof.horas_trabajo_pedagogico or 0) * 60))
            coord_txt = formatear_minutos_corto(getattr(prof, "minutos_coordinacion", (prof.horas_coordinacion or 0) * 60))
            consejo_txt = "Consejo: Martes 16:30 - 18:30" if asiste_consejo else "Exento de Consejo de Profesores"

            ws.merge_cells(f"A{row_curr}:G{row_curr}")
            sub_cell = ws[f"A{row_curr}"]
            sub_cell.value = f"Ley 20.903: {ley_txt} | Coord.: {coord_txt} | Trab. Pedagógico: {tped_txt} | {consejo_txt} | Total en grilla: {len(h_prof)} blq"
            sub_cell.font = FONT_SUBTITULO
            sub_cell.fill = FILL_SUBHEADER
            sub_cell.alignment = ALIGN_CENTER
            ws.row_dimensions[row_curr].height = 18
            row_curr += 1

            headers = ["Bloque", "Horario"] + DIAS_SEMANA
            ws.row_dimensions[row_curr].height = 20
            for col_idx, h_col in enumerate(headers, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=h_col)
                cell.font = FONT_TH
                cell.fill = FILL_SLATE_HEADER
                cell.alignment = ALIGN_CENTER
                cell.border = BORDER_THIN_GRAY
            row_curr += 1

            # Construir lista exacta de bloques que utiliza este docente
            tiene_epja = any("EPJA" in (h.bloque or "") for h in h_prof)
            tiene_consejo_parv = any(h.tipo_actividad == "CONSEJO_PARVULARIA" or "Parvularia" in (h.bloque or "") for h in h_prof)
            tiene_consejo_prof = any(h.tipo_actividad == "CONSEJO_PROFESORES" or "Consejo de Profesores" in (h.bloque or "") for h in h_prof)
            tiene_diurno = any(normalizar_bloque(h.bloque) in {b[0] for b in BLOQUES_DIURNOS} for h in h_prof)

            bloques_eval = []
            if tiene_diurno or not tiene_epja:
                bloques_eval.extend(BLOQUES_DIURNOS)
            if tiene_consejo_parv:
                bloques_eval.append(BLOQUE_CONSEJO_PARVULARIA)
            if tiene_consejo_prof:
                bloques_eval.append(BLOQUE_CONSEJO)
            if tiene_epja:
                bloques_eval.extend(BLOQUES_EPJA)

            for b_nom, b_hor in bloques_eval:
                max_lineas_fila = 2
                cell_b = ws.cell(row=row_curr, column=1, value=b_nom)
                cell_b.font = FONT_CELDA_BOLD
                cell_b.alignment = ALIGN_CENTER
                cell_b.border = BORDER_THIN_GRAY
                cell_b.fill = FILL_VACIO

                cell_h = ws.cell(row=row_curr, column=2, value=b_hor)
                cell_h.font = FONT_INFO
                cell_h.alignment = ALIGN_CENTER
                cell_h.border = BORDER_THIN_GRAY
                cell_h.fill = FILL_VACIO

                for col_d_idx, dia in enumerate(DIAS_SEMANA, start=3):
                    d_norm = normalizar_dia(dia)
                    matches = [
                        h for h in h_prof
                        if normalizar_dia(h.dia) == d_norm
                        and (
                            normalizar_bloque(h.bloque) == b_nom
                            or (b_nom == "Consejo de Profesores" and h.tipo_actividad == "CONSEJO_PROFESORES")
                            or (b_nom == "Consejo Técnico Parvularia" and h.tipo_actividad == "CONSEJO_PARVULARIA")
                        )
                    ]

                    texto_celda = "—"
                    fill_celda = FILL_VACIO

                    if matches:
                        partes = []
                        for m in matches:
                            if m.curso:
                                curso_txt = f"[{m.curso.nombre}]"
                            elif m.banda_electiva and m.banda_electiva.cursos:
                                curso_txt = "[" + "/".join(c.nombre for c in m.banda_electiva.cursos) + "]"
                            else:
                                curso_txt = ""
                            sala_txt = f"• {m.sala}" if m.sala else ""
                            rol_pie = " (PIE)" if (m.profesor_pie_id == prof.id and m.profesor_id != prof.id) else ""
                            sublinea = f"{curso_txt} {sala_txt}".strip()
                            partes.append(f"{m.titulo}{rol_pie}" + (f"\n{sublinea}" if sublinea else ""))
                        texto_celda = "\n---\n".join(partes)
                        max_lineas_fila = max(max_lineas_fila, texto_celda.count("\n") + 1)

                        m0 = matches[0]
                        if m0.tipo_actividad == "CO_DOCENCIA":
                            fill_celda = FILL_CO_DOCENCIA
                        elif m0.tipo_actividad == "ELECTIVO":
                            fill_celda = FILL_ELECTIVO
                        elif m0.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS"):
                            fill_celda = FILL_NO_LECTIVA
                        elif m0.tipo_actividad in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA"):
                            fill_celda = FILL_CONSEJO
                        elif m0.tipo_actividad == "TRABAJO_COLABORATIVO":
                            fill_celda = FILL_COLAB
                        else:
                            fill_celda = FILL_CLASE

                    cell_dia = ws.cell(row=row_curr, column=col_d_idx, value=texto_celda)
                    cell_dia.font = FONT_CELDA
                    cell_dia.alignment = ALIGN_CENTER
                    cell_dia.border = BORDER_THIN_GRAY
                    cell_dia.fill = fill_celda

                ws.row_dimensions[row_curr].height = max(36, min(100, max_lineas_fila * 15))
                row_curr += 1

            row_curr += 2

        self._ajustar_anchos(ws, max_anchos={"A": 22, "B": 15, "C": 25, "D": 25, "E": 25, "F": 25, "G": 25})

    # =========================================================================
    # 4. AUDITORÍA LEY 20.903
    # =========================================================================
    def _construir_auditoria_ley_20903(
        self,
        ws,
        profesores: List[Profesor],
        horarios: List[HorarioGenerado],
    ):
        ws.views.sheetView[0].showGridLines = True

        ws.merge_cells("A1:K1")
        ws["A1"] = "COLEGIO A-LAFKEN • AUDITORÍA DE CARRERA DOCENTE (LEY 20.903)"
        ws["A1"].font = FONT_TITULO_PRINCIPAL
        ws["A1"].fill = FILL_NAVY_DARK
        ws["A1"].alignment = ALIGN_CENTER
        ws.row_dimensions[1].height = 28

        ws.merge_cells("A2:K2")
        ws["A2"] = "Fiscalización Ministerial de Proporción Máxima 65% Lectiva (Aula) y Mínimo 35% No Lectiva"
        ws["A2"].font = FONT_SUBTITULO
        ws["A2"].fill = FILL_SLATE_HEADER
        ws["A2"].alignment = ALIGN_CENTER
        ws.row_dimensions[2].height = 18

        headers = [
            "ID",
            "Docente",
            "Tipo",
            "Contrato (h)",
            "Bloques Aula",
            "Bloques No Lectivos",
            "Total Bloques",
            "Max Legal 65% (blq)",
            "% Aula Real",
            "Estado Normativo",
            "Diagnóstico UTP",
        ]

        ws.row_dimensions[4].height = 24
        for col_idx, h in enumerate(headers, start=1):
            cell = ws.cell(row=4, column=col_idx, value=h)
            cell.font = FONT_TH
            cell.fill = FILL_INDIGO_HEADER
            cell.alignment = ALIGN_CENTER
            cell.border = BORDER_THIN_GRAY

        row_curr = 5
        docentes_cumplen = 0

        for p in profesores:
            h_docente = [h for h in horarios if h.profesor_id == p.id or h.profesor_pie_id == p.id]
            blq_aula = sum(1 for h in h_docente if h.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA", "ELECTIVO", "AULA_RECURSOS"))
            blq_no_lectivo = sum(
                1 for h in h_docente
                if h.tipo_actividad in (
                    "LEY_20903",
                    "TRABAJO_PEDAGOGICO",
                    "ATENCION_APODERADOS",
                    "CONSEJO_PROFESORES",
                    "CONSEJO_PARVULARIA",
                    "TRABAJO_COLABORATIVO",
                    "DISPONIBILIDAD_REEMPLAZO",
                )
            )
            total_blq = blq_aula + blq_no_lectivo

            max_aula_legal = math.floor((p.horas_contrato * 0.65 * 60) / 45)
            pct_aula = round((blq_aula / total_blq) * 100, 1) if total_blq > 0 else 0
            cumple = blq_aula <= max_aula_legal

            if cumple:
                docentes_cumplen += 1
                estado_txt = "✓ Cumple 65/35"
                diag_txt = f"Dentro del marco legal ({pct_aula}% <= 65%)"
            else:
                exceso = blq_aula - max_aula_legal
                estado_txt = f"⚠️ Excede Aula (+{exceso} blq)"
                diag_txt = f"Supera en {exceso} bloque(s) el límite legal del 65%"

            vals = [
                p.id,
                p.nombre,
                p.tipo,
                p.horas_contrato,
                blq_aula,
                blq_no_lectivo,
                total_blq,
                max_aula_legal,
                f"{pct_aula}%",
                estado_txt,
                diag_txt,
            ]

            ws.row_dimensions[row_curr].height = 20
            for col_idx, val in enumerate(vals, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=val)
                cell.font = FONT_CELDA
                cell.border = BORDER_THIN_GRAY
                cell.alignment = ALIGN_CENTER if col_idx in (1, 3, 4, 5, 6, 7, 8, 9, 10) else ALIGN_LEFT

                if col_idx == 10:
                    cell.font = FONT_EXITO if cumple else FONT_ALERTA
                    cell.fill = FILL_NO_LECTIVA if cumple else FILL_CONSEJO
                elif row_curr % 2 == 0:
                    cell.fill = FILL_VACIO

            row_curr += 1

        ws.merge_cells(f"A{row_curr + 1}:K{row_curr + 1}")
        resumen_cell = ws[f"A{row_curr + 1}"]
        pct_colegio = round((docentes_cumplen / len(profesores)) * 100, 1) if profesores else 100
        resumen_cell.value = f"RESULTADO INSTITUCIONAL: {docentes_cumplen} de {len(profesores)} docentes cumplen la proporción 65/35 ({pct_colegio}% de cumplimiento general)."
        resumen_cell.font = FONT_CELDA_BOLD
        resumen_cell.fill = FILL_NO_LECTIVA if pct_colegio >= 90 else FILL_ELECTIVO
        resumen_cell.alignment = ALIGN_CENTER
        ws.row_dimensions[row_curr + 1].height = 24

        self._ajustar_anchos(ws, max_anchos={"B": 32, "K": 35})

    # =========================================================================
    # 5. PLANES MINEDUC & PIE
    # =========================================================================
    def _construir_planes_y_pie(
        self,
        ws,
        cursos: List[Curso],
        horarios: List[HorarioGenerado],
        bandas: List[BandaElectiva],
        grupos_colab: List[GrupoColaborativo],
    ):
        ws.views.sheetView[0].showGridLines = True

        ws.merge_cells("A1:G1")
        ws["A1"] = "COLEGIO A-LAFKEN • PLANES Y PROGRAMAS MINEDUC & JEC"
        ws["A1"].font = FONT_TITULO_PRINCIPAL
        ws["A1"].fill = FILL_NAVY_DARK
        ws["A1"].alignment = ALIGN_CENTER
        ws.row_dimensions[1].height = 28

        headers_c = ["Curso", "Nivel", "Jornada", "Bloques Programados", "Carga Oficial MINEDUC", "Cobertura %", "Jornada Continua"]
        ws.row_dimensions[3].height = 22
        for col_idx, h in enumerate(headers_c, start=1):
            cell = ws.cell(row=3, column=col_idx, value=h)
            cell.font = FONT_TH
            cell.fill = FILL_TEAL_HEADER
            cell.alignment = ALIGN_CENTER
            cell.border = BORDER_THIN_GRAY

        row_curr = 4
        from services.compliance import CARGAS_OFICIALES_MINEDUC, BLOQUES_DIURNOS_ORDENADOS, BLOQUES_EPJA_ORDENADOS

        # Mapear bloques únicos de bandas electivas por curso (para conteo y cálculo real de huecos)
        bandas_slots_curso: Dict[int, set] = {}
        for b in bandas:
            h_banda = [h for h in horarios if h.banda_electiva_id == b.id]
            slots_b = {(normalizar_dia(h.dia), h.bloque) for h in h_banda}
            for c in b.cursos:
                bandas_slots_curso.setdefault(c.id, set()).update(slots_b)

        for c in cursos:
            h_curso = [
                h for h in horarios
                if h.curso_id == c.id and h.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA")
            ]
            slots_propios = {(normalizar_dia(h.dia), h.bloque) for h in h_curso}
            slots_totales = slots_propios | bandas_slots_curso.get(c.id, set())
            total_blqs = len(slots_totales)

            es_epja = c.nivel == "EPJA" or c.jornada == "VESPERTINA"
            meta = CARGAS_OFICIALES_MINEDUC.get(c.nombre, 11 if es_epja else (38 if c.nivel == "Basica" else 42))
            cob = round(min(100.0, (total_blqs / meta) * 100), 1) if meta > 0 else 100

            orden_bloques = BLOQUES_EPJA_ORDENADOS if es_epja else BLOQUES_DIURNOS_ORDENADOS
            huecos = 0
            for dia in DIAS_SEMANA:
                d_norm = normalizar_dia(dia)
                idxs = [
                    orden_bloques.index(blq)
                    for (dn, blq) in slots_totales
                    if dn == d_norm and blq in orden_bloques
                ]
                if not idxs:
                    continue
                for i in range(min(idxs), max(idxs)):
                    if i not in idxs:
                        huecos += 1

            vals = [
                c.nombre,
                c.nivel,
                c.jornada,
                f"{total_blqs} blq",
                f"{meta} blq",
                f"{cob}%",
                "✓ Cero espacios (Continua)" if huecos == 0 else f"⚠️ {huecos} espacio(s)",
            ]

            ws.row_dimensions[row_curr].height = 19
            for col_idx, val in enumerate(vals, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=val)
                cell.font = FONT_CELDA
                cell.border = BORDER_THIN_GRAY
                cell.alignment = ALIGN_CENTER if col_idx > 1 else ALIGN_LEFT
                if col_idx == 7:
                    cell.font = FONT_EXITO if huecos == 0 else FONT_ALERTA
                elif row_curr % 2 == 0:
                    cell.fill = FILL_VACIO
            row_curr += 1

        # Sección 2: Decreto 170 (PIE)
        row_curr += 2
        ws.merge_cells(f"A{row_curr}:G{row_curr}")
        pie_header = ws[f"A{row_curr}"]
        pie_header.value = "EQUIPOS DE TRABAJO COLABORATIVO (DECRETO 170 • PIE)"
        pie_header.font = FONT_TITULO_PRINCIPAL
        pie_header.fill = FILL_PURPLE_HEADER
        pie_header.alignment = ALIGN_CENTER
        ws.row_dimensions[row_curr].height = 24
        row_curr += 1

        headers_p = ["Equipo Colaborativo", "Bloques Asignados", "Requerimiento Legal", "Día y Bloque Oficial", "Docentes Integrantes", "Estado Decreto 170"]
        ws.row_dimensions[row_curr].height = 22
        for col_idx, h in enumerate(headers_p, start=1):
            cell = ws.cell(row=row_curr, column=col_idx, value=h)
            cell.font = FONT_TH
            cell.fill = FILL_SLATE_HEADER
            cell.alignment = ALIGN_CENTER
            cell.border = BORDER_THIN_GRAY
        row_curr += 1

        for g in grupos_colab:
            h_colab = [h for h in horarios if h.grupo_colaborativo_id == g.id]
            slots_g = sorted({(h.dia, normalizar_bloque(h.bloque)) for h in h_colab})
            blqs_prog = len(slots_g)
            horario_str = ", ".join(f"{d} {b}" for d, b in slots_g) if slots_g else "No asignado"
            docentes_str = ", ".join([nombre_corto_docente(p.nombre) for p in g.profesores])
            cumple_g = blqs_prog >= (g.bloques_semanales or 2)

            vals_g = [
                g.nombre,
                f"{blqs_prog} bloques",
                f"{g.bloques_semanales} bloques (mínimo 2h)",
                horario_str,
                f"{len(g.profesores)} docentes ({docentes_str})",
                "✓ Cumplido" if cumple_g else "⚠️ Pendiente",
            ]

            ws.row_dimensions[row_curr].height = 20
            for col_idx, val in enumerate(vals_g, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=val)
                cell.font = FONT_CELDA
                cell.border = BORDER_THIN_GRAY
                cell.alignment = ALIGN_CENTER if col_idx in (2, 3, 4, 6) else ALIGN_LEFT
                if col_idx == 6:
                    cell.font = FONT_EXITO if cumple_g else FONT_ALERTA
                    cell.fill = FILL_NO_LECTIVA if cumple_g else FILL_CONSEJO
                elif row_curr % 2 == 0:
                    cell.fill = FILL_VACIO
            row_curr += 1

        self._ajustar_anchos(ws, max_anchos={"A": 32, "D": 28, "E": 34, "G": 24})

    # =========================================================================
    # UTILIDADES DE ANCHO AUTOMÁTICO
    # =========================================================================
    def _ajustar_anchos(self, ws, max_anchos: Dict[str, int] = None):
        max_anchos = max_anchos or {}
        for col in ws.columns:
            col_letter = get_column_letter(col[0].column)
            max_len = 0
            for cell in col:
                val = str(cell.value or "")
                lineas = val.split("\n")
                len_linea = max(len(l) for l in lineas) if lineas else 0
                if len_linea > max_len and len_linea < 60:
                    max_len = len_linea

            ancho_deseado = max(max_len + 3, 11)
            if col_letter in max_anchos:
                ancho_deseado = max(ancho_deseado, max_anchos[col_letter])
            ws.column_dimensions[col_letter].width = ancho_deseado
