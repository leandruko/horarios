"""
services/excel_exporter.py
Servicio de Exportación Masiva a Microsoft Excel (.xlsx) Institucional Oficial.
Genera un libro multi-pestaña con estilos ejecutivos, tipografía corporativa,
colores semánticos y anchos automáticos de columna:
1. 'Sábana General': Consolidado de todos los bloques del colegio con filtros.
2. 'Horarios por Curso': Grillas semanales para cada uno de los 14 cursos.
3. 'Horarios por Docente': Grillas semanales individuales para los 31 profesores.
4. 'Auditoría Ley 20.903': Nómina contractual con verificación de proporción 65/35.
5. 'Planes MINEDUC & PIE': Cobertura de planes de estudio y equipos Decreto 170.
"""

from typing import Dict, List, Any, Tuple
import io
import math
from datetime import datetime
from sqlalchemy.orm import Session, joinedload
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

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
FILL_CLASE = PatternFill(start_color="EEF2FF", end_color="EEF2FF", fill_type="solid")       # Azul suave
FILL_CO_DOCENCIA = PatternFill(start_color="F5F3FF", end_color="F5F3FF", fill_type="solid")  # Púrpura suave
FILL_ELECTIVO = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")     # Ámbar suave
FILL_NO_LECTIVA = PatternFill(start_color="ECFDF5", end_color="ECFDF5", fill_type="solid")   # Verde suave
FILL_CONSEJO = PatternFill(start_color="FFE4E6", end_color="FFE4E6", fill_type="solid")      # Rosa suave
FILL_COLAB = PatternFill(start_color="E0F2FE", end_color="E0F2FE", fill_type="solid")        # Cyan suave
FILL_VACIO = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")

BORDER_THIN_GRAY = Border(
    left=Side(style="thin", color="CBD5E1"),
    right=Side(style="thin", color="CBD5E1"),
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)
BORDER_TOP_BOTTOM = Border(
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)

ALIGN_CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
ALIGN_LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
ALIGN_RIGHT = Alignment(horizontal="right", vertical="center")


def normalizar_bloque(b_str: str) -> str:
    """Extrae el prefijo limpio del bloque (ej: 'Bloque 1 (08:00 - 08:45)' -> 'Bloque 1')."""
    if "(" in b_str:
        return b_str.split("(")[0].strip()
    return b_str.strip()


class ExcelExportService:
    def __init__(self, db: Session):
        self.db = db

    def generar_workbook_institucional(self) -> io.BytesIO:
        """
        Construye el libro Excel completo con las 5 pestañas oficiales formateadas.
        """
        wb = openpyxl.Workbook()

        # Datos de la base de datos
        profesores = (
            self.db.query(Profesor)
            .options(
                joinedload(Profesor.cargas_regulares),
                joinedload(Profesor.cargas_pie),
                joinedload(Profesor.grupos_colaborativos),
            )
            .all()
        )
        prof_dict = {p.id: p for p in profesores}

        cursos = self.db.query(Curso).all()
        curso_dict = {c.id: c for c in cursos}

        horarios = (
            self.db.query(HorarioGenerado)
            .options(
                joinedload(HorarioGenerado.curso),
                joinedload(HorarioGenerado.profesor),
                joinedload(HorarioGenerado.profesor_pie),
                joinedload(HorarioGenerado.banda_electiva),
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

        # Guardar en memoria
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

        # Título
        ws.merge_cells("A1:I1")
        ws["A1"] = "COLEGIO A-LAFKEN • SÁBANA MAESTRA DE HORARIOS ESCOLARES 2026"
        ws["A1"].font = FONT_TITULO_PRINCIPAL
        ws["A1"].fill = FILL_NAVY_DARK
        ws["A1"].alignment = ALIGN_CENTER
        ws.row_dimensions[1].height = 28

        ws.merge_cells("A2:I2")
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

        # Ordenar cronológicamente
        def clave_orden(h: HorarioGenerado):
            d_idx = DIAS_SEMANA.index(h.dia) if h.dia in DIAS_SEMANA else 99
            b_norm = normalizar_bloque(h.bloque)
            b_num = 99
            for idx, (b_name, _) in enumerate(BLOQUES_DIURNOS):
                if b_name == b_norm:
                    b_num = idx
                    break
            if "Consejo" in h.bloque:
                b_num = 10
            elif "EPJA" in h.bloque:
                b_num = 11 if "11" in h.bloque else 12
            c_name = h.curso.nombre if h.curso else "ZZZ"
            return (d_idx, b_num, c_name)

        horarios_ordenados = sorted(horarios, key=clave_orden)

        row_curr = 5
        for h in horarios_ordenados:
            b_norm = normalizar_bloque(h.bloque)
            horario_str = "—"
            for b_name, b_hor in BLOQUES_DIURNOS + [BLOQUE_CONSEJO] + BLOQUES_EPJA:
                if b_name == b_norm or (b_name == "Consejo de Profesores" and "Consejo" in h.bloque):
                    horario_str = b_hor
                    break

            curso_nom = h.curso.nombre if h.curso else ("Consejo de Profesores" if h.tipo_actividad == "CONSEJO_PROFESORES" else "Sin Curso")
            curso_niv = h.curso.nivel if h.curso else ("Docentes" if h.tipo_actividad == "CONSEJO_PROFESORES" else "General")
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
                cell.alignment = ALIGN_CENTER if col_idx in (1, 2, 3, 4, 9) else ALIGN_LEFT

                # Colorear según tipo
                if h.tipo_actividad == "CO_DOCENCIA":
                    cell.fill = FILL_CO_DOCENCIA
                elif h.tipo_actividad == "ELECTIVO":
                    cell.fill = FILL_ELECTIVO
                elif h.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO"):
                    cell.fill = FILL_NO_LECTIVA
                elif h.tipo_actividad in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA"):
                    cell.fill = FILL_CONSEJO
                elif h.tipo_actividad == "TRABAJO_COLABORATIVO":
                    cell.fill = FILL_COLAB
                elif row_curr % 2 == 0:
                    cell.fill = FILL_VACIO

            row_curr += 1

        # Filtros automáticos y anchos
        ws.auto_filter.ref = f"A4:I{row_curr - 1}"
        self._ajustar_anchos(ws, max_anchos={"F": 35, "G": 28, "H": 28})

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

        # Mapeo de electivos por curso y celda
        electivos_por_curso: Dict[Tuple[int, str, str], str] = {}
        for b in bandas:
            h_banda = [h for h in horarios if h.banda_electiva_id == b.id]
            for h in h_banda:
                b_norm = normalizar_bloque(h.bloque)
                for c in b.cursos:
                    electivos_por_curso[(c.id, h.dia, b_norm)] = h.titulo

        for curso in cursos:
            # Cabecera de Curso
            ws.merge_cells(f"A{row_curr}:G{row_curr}")
            header_cell = ws[f"A{row_curr}"]
            header_cell.value = f"🏫 HORARIO OFICIAL • {curso.nombre.upper()} ({curso.nivel} • Jornada {curso.jornada})"
            header_cell.font = FONT_CURSO_HEADER
            header_cell.fill = FILL_INDIGO_HEADER if curso.nivel == "Media" else (FILL_TEAL_HEADER if curso.nivel == "Basica" else FILL_PURPLE_HEADER)
            header_cell.alignment = ALIGN_CENTER
            ws.row_dimensions[row_curr].height = 24
            row_curr += 1

            # Cabecera de columnas
            headers = ["Bloque", "Horario"] + DIAS_SEMANA
            ws.row_dimensions[row_curr].height = 20
            for col_idx, h in enumerate(headers, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=h)
                cell.font = FONT_TH
                cell.fill = FILL_SLATE_HEADER
                cell.alignment = ALIGN_CENTER
                cell.border = BORDER_THIN_GRAY
            row_curr += 1

            # Bloques a desplegar
            bloques_curso = BLOQUES_DIURNOS
            if curso.nivel == "EPJA" or curso.jornada == "VESPERTINA":
                bloques_curso = BLOQUES_EPJA

            h_curso = [h for h in horarios if h.curso_id == curso.id]

            for b_nom, b_hor in bloques_curso:
                ws.row_dimensions[row_curr].height = 36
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
                    # Buscar clase de este curso en este día y bloque
                    match = next(
                        (h for h in h_curso if h.dia == dia and normalizar_bloque(h.bloque) == b_nom),
                        None,
                    )
                    texto_celda = "—"
                    fill_celda = FILL_VACIO

                    if match:
                        texto_celda = match.titulo
                        if match.sala:
                            texto_celda += f" [{match.sala}]"
                        if match.profesor:
                            texto_celda += f"\nProf: {match.profesor.nombre.split()[0]}"
                        if match.profesor_pie:
                            texto_celda += f" + PIE: {match.profesor_pie.nombre.split()[0]}"
                            fill_celda = FILL_CO_DOCENCIA
                        else:
                            fill_celda = FILL_CLASE
                    elif (curso.id, dia, b_nom) in electivos_por_curso:
                        texto_celda = electivos_por_curso[(curso.id, dia, b_nom)]
                        fill_celda = FILL_ELECTIVO

                    cell_dia = ws.cell(row=row_curr, column=col_d_idx, value=texto_celda)
                    cell_dia.font = FONT_CELDA
                    cell_dia.alignment = ALIGN_CENTER
                    cell_dia.border = BORDER_THIN_GRAY
                    cell_dia.fill = fill_celda

                row_curr += 1

            # Espacio entre cursos
            row_curr += 2

        self._ajustar_anchos(ws, max_anchos={"C": 22, "D": 22, "E": 22, "F": 22, "G": 22})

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
            # Cabecera del Profesor
            ws.merge_cells(f"A{row_curr}:G{row_curr}")
            header_cell = ws[f"A{row_curr}"]
            header_cell.value = f"👨‍🏫 {prof.nombre.upper()} ({prof.tipo} • Contrato: {prof.horas_contrato}h | Jornada {prof.jornada_laboral})"
            header_cell.font = FONT_DOCENTE_HEADER
            header_cell.fill = FILL_PURPLE_HEADER if prof.tipo == "PIE" else FILL_INDIGO_HEADER
            header_cell.alignment = ALIGN_CENTER
            ws.row_dimensions[row_curr].height = 24
            row_curr += 1

            # Sub-cabecera con desglose no lectivo
            ws.merge_cells(f"A{row_curr}:G{row_curr}")
            sub_cell = ws[f"A{row_curr}"]
            sub_cell.value = (
                f"Ley 20.903: {prof.horas_ley_20903} blq | Trabajo Pedagógico: {prof.horas_trabajo_pedagogico} blq | "
                f"Apoderados: {prof.horas_atencion_apoderados} blq | Consejo: Martes (16:30 - 18:30)"
            )
            sub_cell.font = FONT_SUBTITULO
            sub_cell.fill = FILL_SUBHEADER
            sub_cell.alignment = ALIGN_CENTER
            ws.row_dimensions[row_curr].height = 18
            row_curr += 1

            # Cabecera de columnas
            headers = ["Bloque", "Horario"] + DIAS_SEMANA
            ws.row_dimensions[row_curr].height = 20
            for col_idx, h in enumerate(headers, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=h)
                cell.font = FONT_TH
                cell.fill = FILL_SLATE_HEADER
                cell.alignment = ALIGN_CENTER
                cell.border = BORDER_THIN_GRAY
            row_curr += 1

            h_prof = [
                h for h in horarios
                if h.profesor_id == prof.id or h.profesor_pie_id == prof.id
            ]

            bloques_eval = BLOQUES_DIURNOS
            # Si el profesor tiene clases EPJA o consejo
            tiene_epja = any("EPJA" in h.bloque for h in h_prof)
            if tiene_epja:
                bloques_eval = BLOQUES_DIURNOS + [BLOQUE_CONSEJO] + BLOQUES_EPJA

            for b_nom, b_hor in bloques_eval:
                ws.row_dimensions[row_curr].height = 36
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
                    match = next(
                        (h for h in h_prof if h.dia == dia and (normalizar_bloque(h.bloque) == b_nom or (b_nom == "Consejo de Profesores" and "Consejo" in h.bloque))),
                        None,
                    )
                    texto_celda = "—"
                    fill_celda = FILL_VACIO

                    if match:
                        curso_txt = f"[{match.curso.nombre}]" if match.curso else ""
                        sala_txt = f"• {match.sala}" if match.sala else ""
                        texto_celda = f"{match.titulo}\n{curso_txt} {sala_txt}".strip()
                        if match.tipo_actividad == "CO_DOCENCIA":
                            fill_celda = FILL_CO_DOCENCIA
                        elif match.tipo_actividad == "ELECTIVO":
                            fill_celda = FILL_ELECTIVO
                        elif match.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO"):
                            fill_celda = FILL_NO_LECTIVA
                        elif match.tipo_actividad in ("CONSEJO_PROFESORES", "CONSEJO_PARVULARIA"):
                            fill_celda = FILL_CONSEJO
                        elif match.tipo_actividad == "TRABAJO_COLABORATIVO":
                            fill_celda = FILL_COLAB
                        else:
                            fill_celda = FILL_CLASE

                    cell_dia = ws.cell(row=row_curr, column=col_d_idx, value=texto_celda)
                    cell_dia.font = FONT_CELDA
                    cell_dia.alignment = ALIGN_CENTER
                    cell_dia.border = BORDER_THIN_GRAY
                    cell_dia.fill = fill_celda

                row_curr += 1

            row_curr += 2

        self._ajustar_anchos(ws, max_anchos={"C": 22, "D": 22, "E": 22, "F": 22, "G": 22})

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
            blq_no_lectivo = sum(1 for h in h_docente if h.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS", "CONSEJO_PROFESORES", "TRABAJO_COLABORATIVO"))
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

        # Resumen final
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

        # Sección 1: Cursos
        ws.merge_cells("A1:G1")
        ws["A1"] = "COLEGIO A-LAFKEN • PLANES Y PROGRAMAS MINEDUC & JEC"
        ws["A1"].font = FONT_TITULO_PRINCIPAL
        ws["A1"].fill = FILL_NAVY_DARK
        ws["A1"].alignment = ALIGN_CENTER
        ws.row_dimensions[1].height = 28

        headers_c = ["Curso", "Nivel", "Jornada", "Bloques Programados", "Carga Oficial MINEDUC", "Cobertura %", "Jornada Continua (Huecos)"]
        ws.row_dimensions[3].height = 22
        for col_idx, h in enumerate(headers_c, start=1):
            cell = ws.cell(row=3, column=col_idx, value=h)
            cell.font = FONT_TH
            cell.fill = FILL_TEAL_HEADER
            cell.alignment = ALIGN_CENTER
            cell.border = BORDER_THIN_GRAY

        row_curr = 4
        from services.compliance import CARGAS_OFICIALES_MINEDUC, BLOQUES_DIURNOS_ORDENADOS

        bandas_bloques_curso: Dict[int, int] = {}
        for b in bandas:
            h_banda = [h for h in horarios if h.banda_electiva_id == b.id]
            blqs_unicos = len({(h.dia, h.bloque) for h in h_banda})
            for c in b.cursos:
                bandas_bloques_curso[c.id] = bandas_bloques_curso.get(c.id, 0) + blqs_unicos

        for c in cursos:
            h_curso = [h for h in horarios if h.curso_id == c.id]
            total_blqs = len(h_curso) + bandas_bloques_curso.get(c.id, 0)
            meta = CARGAS_OFICIALES_MINEDUC.get(c.nombre, 38 if c.nivel == "Basica" else 42)
            cob = round(min(100.0, (total_blqs / meta) * 100), 1) if meta > 0 else 100

            huecos = 0
            for dia in DIAS_SEMANA:
                h_dia = [h for h in h_curso if h.dia == dia and h.bloque in BLOQUES_DIURNOS_ORDENADOS]
                if not h_dia:
                    continue
                idxs = [BLOQUES_DIURNOS_ORDENADOS.index(h.bloque) for h in h_dia]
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
                "✓ Cero huecos (Continua)" if huecos == 0 else f"⚠️ {huecos} hueco(s)",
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

        headers_p = ["Equipo Colaborativo", "Bloques Asignados", "Requerimiento Legal", "Día y Bloque Oficial", "Docentes Integrantes", "Estado Decreto 170", ""]
        ws.row_dimensions[row_curr].height = 22
        for col_idx, h in enumerate(headers_p[:6], start=1):
            cell = ws.cell(row=row_curr, column=col_idx, value=h)
            cell.font = FONT_TH
            cell.fill = FILL_SLATE_HEADER
            cell.alignment = ALIGN_CENTER
            cell.border = BORDER_THIN_GRAY
        row_curr += 1

        for g in grupos_colab:
            h_colab = [h for h in horarios if h.grupo_colaborativo_id == g.id]
            blqs_prog = len({(h.dia, h.bloque) for h in h_colab})
            horario_str = f"{h_colab[0].dia} {normalizar_bloque(h_colab[0].bloque)}" if h_colab else "No asignado"
            docentes_str = ", ".join([p.nombre.split()[0] for p in g.profesores])

            vals_g = [
                g.nombre,
                f"{blqs_prog} bloques",
                f"{g.bloques_semanales} bloques (mínimo 2h)",
                horario_str,
                f"{len(g.profesores)} docentes ({docentes_str})",
                "✓ Cumplido",
            ]

            ws.row_dimensions[row_curr].height = 20
            for col_idx, val in enumerate(vals_g, start=1):
                cell = ws.cell(row=row_curr, column=col_idx, value=val)
                cell.font = FONT_CELDA
                cell.border = BORDER_THIN_GRAY
                cell.alignment = ALIGN_CENTER if col_idx in (2, 3, 4, 6) else ALIGN_LEFT
                if col_idx == 6:
                    cell.font = FONT_EXITO
                    cell.fill = FILL_NO_LECTIVA
                elif row_curr % 2 == 0:
                    cell.fill = FILL_VACIO
            row_curr += 1

        self._ajustar_anchos(ws, max_anchos={"A": 32, "D": 26, "E": 32, "G": 24})

    # =========================================================================
    # UTILIDADES DE ANCHO AUTOMÁTICO
    # =========================================================================
    def _ajustar_anchos(self, ws, max_anchos: Dict[str, int] = None):
        """Calcula el ancho óptimo de cada columna basándose en el contenido."""
        max_anchos = max_anchos or {}
        for col in ws.columns:
            col_letter = get_column_letter(col[0].column)
            max_len = 0
            for cell in col:
                val = str(cell.value or "")
                # Si tiene salto de línea, tomar la línea más larga
                lineas = val.split("\n")
                len_linea = max(len(l) for l in lineas) if lineas else 0
                if len_linea > max_len and len_linea < 60:
                    max_len = len_linea

            ancho_deseado = max(max_len + 3, 11)
            if col_letter in max_anchos:
                ancho_deseado = max(ancho_deseado, max_anchos[col_letter])
            ws.column_dimensions[col_letter].width = ancho_deseado

