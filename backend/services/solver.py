"""
services/solver.py
Motor de optimización matemática para Timetabling Escolar usando Google OR-Tools (CP-SAT).
Soporta:
- Clases regulares y Co-Docencia parcial (Básica y Media).
- Bandas de Electivos simultáneos (Plan Diferenciado 3° y 4° Medio) a primera o última hora.
- Grupos de Trabajo Colaborativo multi-docente (Decreto 170).
- Desglose Contractual No Lectivo (Ley 20.903, Coordinación, Apoderados).
- Jornada Diurna y Vespertina (EPJA).
"""

from typing import Dict, List, Tuple, Any
from sqlalchemy.orm import Session, joinedload
from ortools.sat.python import cp_model

from models import (
    Profesor,
    Curso,
    CargaAcademica,
    GrupoColaborativo,
    BandaElectiva,
    BandaElectivaItem,
    HorarioGenerado,
)

# Estructura temporal completa: Diurna (Bloques 1 a 10) y Vespertina EPJA (Bloques 11 y 12)
# Incluye Recreos: 09:30-09:50, 11:20-11:40, y Almuerzo: 13:10-13:55
DIAS_DEFAULT: List[str] = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"]

BLOQUES_MANANA: List[str] = [
    "Bloque 1 (08:00 - 08:45)",
    "Bloque 2 (08:45 - 09:30)",
    "Bloque 3 (09:50 - 10:35)",
    "Bloque 4 (10:35 - 11:20)",
    "Bloque 5 (11:40 - 12:25)",
    "Bloque 6 (12:25 - 13:10)",
]

BLOQUES_TARDE: List[str] = [
    "Bloque 7 (13:55 - 14:40)",
    "Bloque 8 (14:40 - 15:25)",
    "Bloque 9 (15:25 - 16:10)",
    "Bloque 10 Tarde (16:10 - 16:55)",
]

# 3° a 8° Básico (Lunes a Jueves hasta las 15:25 -> Bloques 1 al 8)
BLOQUES_HASTA_1525: List[str] = [
    "Bloque 1 (08:00 - 08:45)",
    "Bloque 2 (08:45 - 09:30)",
    "Bloque 3 (09:50 - 10:35)",
    "Bloque 4 (10:35 - 11:20)",
    "Bloque 5 (11:40 - 12:25)",
    "Bloque 6 (12:25 - 13:10)",
    "Bloque 7 (13:55 - 14:40)",
    "Bloque 8 (14:40 - 15:25)",
]

# 1° a 4° Medio (Lunes a Jueves hasta las 16:10 -> Bloques 1 al 9)
BLOQUES_COMPLETA: List[str] = [
    "Bloque 1 (08:00 - 08:45)",
    "Bloque 2 (08:45 - 09:30)",
    "Bloque 3 (09:50 - 10:35)",
    "Bloque 4 (10:35 - 11:20)",
    "Bloque 5 (11:40 - 12:25)",
    "Bloque 6 (12:25 - 13:10)",
    "Bloque 7 (13:55 - 14:40)",
    "Bloque 8 (14:40 - 15:25)",
    "Bloque 9 (15:25 - 16:10)",
]

BLOQUES_DIURNOS: List[str] = [
    "Bloque 1 (08:00 - 08:45)",
    "Bloque 2 (08:45 - 09:30)",
    # [RECREO MAÑANA 1: 09:30 - 09:50]
    "Bloque 3 (09:50 - 10:35)",
    "Bloque 4 (10:35 - 11:20)",
    # [RECREO MAÑANA 2: 11:20 - 11:40]
    "Bloque 5 (11:40 - 12:25)",
    "Bloque 6 (12:25 - 13:10)",
    # [ALMUERZO INSTITUCIONAL: 13:10 - 13:55]
    "Bloque 7 (13:55 - 14:40)",
    "Bloque 8 (14:40 - 15:25)",
    "Bloque 9 (15:25 - 16:10)",
    "Bloque 10 Tarde (16:10 - 16:55)",
]

BLOQUES_EPJA: List[str] = [
    "Bloque 11 EPJA (18:00 - 19:00)",
    "Bloque 12 EPJA (19:15 - 20:15)",
]

BLOQUES_TODOS: List[str] = BLOQUES_DIURNOS + BLOQUES_EPJA


class TimetableSolverService:
    def __init__(
        self,
        db: Session,
        dias: List[str] = None,
        bloques_diurnos: List[str] = None,
        bloques_epja: List[str] = None,
    ):
        self.db = db
        self.dias = dias or DIAS_DEFAULT
        self.bloques_diurnos = bloques_diurnos or BLOQUES_DIURNOS
        self.bloques_epja = bloques_epja or BLOQUES_EPJA
        self.bloques_todos = self.bloques_diurnos + self.bloques_epja

    def get_bloques_curso_dia(self, curso, dia: str) -> List[str]:
        jornada = getattr(curso, "jornada", None)
        nombre = (getattr(curso, "nombre", "") or "").strip()
        nivel = (getattr(curso, "nivel", "") or "").strip()

        if nivel == "EPJA" or jornada == "VESPERTINA":
            return self.bloques_epja

        if nivel == "Parvularia":
            if jornada == "TARDE" or "Pre" in nombre:
                return BLOQUES_TARDE
            return BLOQUES_MANANA

        if nivel == "Basica":
            if nombre.startswith("1°") or nombre.startswith("2°") or jornada == "MAÑANA":
                return BLOQUES_MANANA
            if dia == "Viernes":
                return BLOQUES_MANANA
            return BLOQUES_HASTA_1525

        if dia == "Viernes":
            return BLOQUES_MANANA
        return BLOQUES_COMPLETA

    def diagnosticar_conflictos(self) -> Dict[str, Any]:
        """
        Analiza todas las cargas, cursos, bandas electivas, grupos colaborativos y docentes
        para identificar exactamente qué está impidiendo generar el horario y qué se debe cambiar.
        """
        cargas = (
            self.db.query(CargaAcademica)
            .options(
                joinedload(CargaAcademica.profesor_regular),
                joinedload(CargaAcademica.profesor_pie),
                joinedload(CargaAcademica.curso),
            )
            .all()
        )
        profesores = (
            self.db.query(Profesor)
            .options(joinedload(Profesor.grupos_colaborativos))
            .all()
        )
        cursos = self.db.query(Curso).all()
        grupos_colab = (
            self.db.query(GrupoColaborativo)
            .options(joinedload(GrupoColaborativo.profesores))
            .all()
        )
        bandas_electivas = (
            self.db.query(BandaElectiva)
            .options(
                joinedload(BandaElectiva.cursos),
                joinedload(BandaElectiva.items).joinedload(BandaElectivaItem.profesor),
            )
            .all()
        )

        errores_criticos: List[str] = []
        advertencias: List[str] = []

        # 1. Revisar capacidad máxima de bloques semanales de cada curso según su hora de salida
        for curso in cursos:
            cap_semanal = sum(len(self.get_bloques_curso_dia(curso, d)) for d in self.dias)
            cargas_curso = [c for c in cargas if c.curso_id == curso.id]
            bandas_curso = [b for b in bandas_electivas if any(k.id == curso.id for k in b.cursos)]
            blq_reg = sum((c.bloques_totales or 0) for c in cargas_curso)
            blq_bnd = sum((b.bloques_semanales or 0) for b in bandas_curso)
            total_curso = blq_reg + blq_bnd

            if total_curso > cap_semanal:
                exceso = total_curso - cap_semanal
                detalle_asig = ", ".join(
                    f"{c.asignatura} ({c.bloques_totales} blq)"
                    for c in sorted(cargas_curso, key=lambda x: -(x.bloques_totales or 0))[:4]
                )
                errores_criticos.append(
                    f"• Curso {curso.nombre}: Tiene {total_curso} bloques asignados ({blq_reg} regulares"
                    + (f" + {blq_bnd} electivos" if blq_bnd else "")
                    + f"), pero su horario semanal permitido hasta su salida solo tiene {cap_semanal} bloques máximos. "
                    f"-> Solución: Debes restar {exceso} bloque(s) en {curso.nombre} (ej. en {detalle_asig})."
                )
            elif total_curso < cap_semanal and curso.nivel in ("Basica", "Media"):
                faltan = cap_semanal - total_curso
                advertencias.append(
                    f"• Curso {curso.nombre}: Tiene {total_curso} de {cap_semanal} bloques semanales (quedarán {faltan} bloques libres antes de su hora de salida)."
                )

            # Revisar asignaturas individuales que superen 10 bloques semanales (máx 2 bloques/día × 5 días = 10)
            for c in cargas_curso:
                if (c.bloques_totales or 0) > 10:
                    errores_criticos.append(
                        f"• Asignatura '{c.asignatura}' en {curso.nombre}: Tiene {c.bloques_totales} bloques semanales, pero el máximo pedagógico permitido es 10 bloques (2 por día). -> Solución: Reduce a 8 o 10 bloques."
                    )

        # 2. Revisar Bandas Electivas (profesor repetido en la misma banda)
        for bnd in bandas_electivas:
            vistos = {}
            for it in bnd.items:
                if it.profesor_id in vistos:
                    nom_p = it.profesor.nombre if it.profesor else f"ID {it.profesor_id}"
                    errores_criticos.append(
                        f"• Banda '{bnd.nombre}': El docente {nom_p} está asignado a dos electivos simultáneos ('{vistos[it.profesor_id]}' y '{it.asignatura}'). -> Solución: Cambia el profesor de uno de los dos electivos."
                    )
                vistos[it.profesor_id] = it.asignatura

        # 3. Revisar sobrecarga de bloques de aula por Profesor dentro de la ventana de sus cursos
        for p in profesores:
            cargas_titular = [c for c in cargas if c.profesor_regular_id == p.id]
            cargas_pie_prof = [c for c in cargas if c.profesor_pie_id == p.id]
            elec_prof = [
                (bnd, it)
                for bnd in bandas_electivas
                for it in bnd.items
                if it.profesor_id == p.id
            ]
            grupos_prof = [
                g for g in grupos_colab if any(pr.id == p.id for pr in g.profesores)
            ]

            blq_titular = sum((c.bloques_totales or 0) for c in cargas_titular)
            blq_pie = sum((c.bloques_co_docencia or 0) + (c.bloques_aula_recursos or 0) for c in cargas_pie_prof)
            blq_elec = sum((bnd.bloques_semanales or 0) for bnd, _ in elec_prof)
            blq_colab = sum((g.bloques_semanales or 0) for g in grupos_prof)

            # Calcular unión de slots disponibles donde pueden ocurrir sus clases
            slots_cursos_prof = set()
            for c in cargas_titular + cargas_pie_prof:
                if c.curso:
                    for d in self.dias:
                        for b in self.get_bloques_curso_dia(c.curso, d):
                            slots_cursos_prof.add((d, b))
            for bnd, _ in elec_prof:
                for d in self.dias:
                    for b in (BLOQUES_MANANA if d == "Viernes" else BLOQUES_COMPLETA):
                        slots_cursos_prof.add((d, b))

            # Descontar bloques_no_disponibles del profesor
            bloques_excluidos = set()
            if getattr(p, "bloques_no_disponibles", None):
                for item in p.bloques_no_disponibles.split(","):
                    if "|" in item:
                        d_exc, b_exc = item.split("|", 1)
                        bloques_excluidos.add((d_exc.strip(), b_exc.strip()))

            slots_validos_aula = {
                (d, b)
                for (d, b) in slots_cursos_prof
                if not any(
                    d == d_exc and (b.startswith(b_exc + " ") or b.startswith(b_exc + "(") or b.split("(")[0].strip() == b_exc)
                    for (d_exc, b_exc) in bloques_excluidos
                )
            }

            blq_solo_clases = blq_titular + blq_pie + blq_elec
            if slots_validos_aula and blq_solo_clases > len(slots_validos_aula):
                exceso = blq_solo_clases - len(slots_validos_aula)
                errores_criticos.append(
                    f"• Docente {p.nombre}: Tiene {blq_solo_clases} bloques de clases asignados, pero los cursos donde enseña (descontando sus bloques bloqueados) solo disponen de {len(slots_validos_aula)} bloques en la semana. -> Solución: Reduce {exceso} bloque(s) de sus cargas o quita restricciones de horario."
                )

            # Caso especial: Docente con 4 asignaturas de 8 bloques (32 blq) + otras cargas en Básica (38 slots, máx 2 blq/día por asignatura)
            cargas_8_blq = [c for c in cargas_titular if (c.bloques_totales or 0) >= 8]
            if len(cargas_8_blq) >= 4 and blq_solo_clases >= 33 and len(slots_validos_aula) <= 38:
                nombres_c = ", ".join(f"{c.curso.nombre} ({c.asignatura}: {c.bloques_totales} blq)" for c in cargas_8_blq)
                errores_criticos.append(
                    f"• Docente {p.nombre}: Tiene {len(cargas_8_blq)} cursos con 8 bloques cada uno ({nombres_c}) más otras asignaturas ({blq_solo_clases} bloques en total dentro de una jornada de 38 bloques de Básica). Con la regla de máximo 2 bloques diarios por asignatura, satura los bloques de Lunes a Viernes. -> Solución: Baja de 8 a 7 bloques en esos cursos."
                )

        return {
            "factible_preliminar": len(errores_criticos) == 0,
            "errores_criticos": errores_criticos,
            "advertencias": advertencias,
        }

    def auto_ajustar_conflictos(self) -> List[str]:
        """
        Corrige automáticamente los topes matemáticos detectados en la base de datos:
        1. Si un curso supera el máximo de bloques de su jornada (ej. 2° Medio con 43 bloques > 42),
           descuenta el exceso de las asignaturas con más bloques.
        2. Si un docente tiene 4 cursos de 8 bloques en Básica (saturando los 38 bloques con máx 2/día),
           ajusta de 8 a 7 bloques para permitir armar el horario sin choques.
        """
        cambios: List[str] = []
        cursos = self.db.query(Curso).all()
        cargas = (
            self.db.query(CargaAcademica)
            .options(joinedload(CargaAcademica.profesor_regular), joinedload(CargaAcademica.curso))
            .all()
        )
        bandas_electivas = (
            self.db.query(BandaElectiva)
            .options(joinedload(BandaElectiva.cursos))
            .all()
        )

        # 1. Ajustar cursos que excedan su capacidad máxima semanal
        for curso in cursos:
            cap_semanal = sum(len(self.get_bloques_curso_dia(curso, d)) for d in self.dias)
            cargas_curso = [c for c in cargas if c.curso_id == curso.id]
            bandas_curso = [b for b in bandas_electivas if any(k.id == curso.id for k in b.cursos)]
            blq_reg = sum((c.bloques_totales or 0) for c in cargas_curso)
            blq_bnd = sum((b.bloques_semanales or 0) for b in bandas_curso)
            exceso = (blq_reg + blq_bnd) - cap_semanal

            while exceso > 0 and cargas_curso:
                candidatas = sorted(
                    [c for c in cargas_curso if (c.bloques_totales or 0) > 1],
                    key=lambda x: (
                        0 if any(k in (x.asignatura or "").lower() for k in ("matem", "lengua")) else 1,
                        x.bloques_totales or 0,
                    ),
                    reverse=True,
                )
                if not candidatas:
                    break
                elegida = candidatas[0]
                ant = elegida.bloques_totales
                elegida.bloques_totales = ant - 1
                exceso -= 1
                cambios.append(
                    f"Curso {curso.nombre}: Se ajustó '{elegida.asignatura}' de {ant} a {elegida.bloques_totales} bloques para respetar el tope de {cap_semanal} bloques semanales."
                )

        # 2. Revisar profesores con 4 asignaturas de 8 bloques en Básica + otras cargas (>= 33 bloques en ventana de 38)
        profesores = self.db.query(Profesor).all()
        for p in profesores:
            cargas_titular = [c for c in cargas if c.profesor_regular_id == p.id]
            cargas_8 = [c for c in cargas_titular if (c.bloques_totales or 0) >= 8]
            blq_total = sum((c.bloques_totales or 0) for c in cargas_titular)
            if len(cargas_8) >= 4 and blq_total >= 33:
                for c8 in cargas_8:
                    ant = c8.bloques_totales
                    c8.bloques_totales = 7
                    cambios.append(
                        f"Docente {p.nombre}: Se ajustó '{c8.asignatura}' en {c8.curso.nombre} de {ant} a 7 bloques para evitar saturación de bloques dobles."
                    )

        if cambios:
            self.db.commit()
        return cambios

    def resolver_y_guardar(self, max_time_seconds: int = 30) -> Dict[str, Any]:
        # 0. Ejecutar diagnóstico preliminar para informar con exactitud cualquier error matemático
        diag = self.diagnosticar_conflictos()
        if not diag["factible_preliminar"]:
            detalle_errores = "\n".join(diag["errores_criticos"])
            return {
                "status": "INFEASIBLE",
                "message": (
                    "No fue posible generar el horario porque existen los siguientes topes en los datos:\n"
                    f"{detalle_errores}\n\n"
                    "Puedes corregirlos manualmente en el Panel de Gestión o presionar el botón 'Corregir Conflictos Automáticamente'."
                ),
                "errores_criticos": diag["errores_criticos"],
                "advertencias": diag["advertencias"],
                "total_bloques_programados": 0,
                "total_cargas": 0,
                "horarios": [],
            }

        # 1. Cargar datos
        cargas = (
            self.db.query(CargaAcademica)
            .options(
                joinedload(CargaAcademica.profesor_regular),
                joinedload(CargaAcademica.profesor_pie),
                joinedload(CargaAcademica.curso),
            )
            .all()
        )
        profesores = (
            self.db.query(Profesor)
            .options(joinedload(Profesor.grupos_colaborativos))
            .all()
        )
        cursos = self.db.query(Curso).all()
        grupos_colab = (
            self.db.query(GrupoColaborativo)
            .options(joinedload(GrupoColaborativo.profesores))
            .all()
        )
        bandas_electivas = (
            self.db.query(BandaElectiva)
            .options(
                joinedload(BandaElectiva.cursos),
                joinedload(BandaElectiva.items),
            )
            .all()
        )

        if not cargas and not bandas_electivas and not profesores:
            return {
                "status": "INFEASIBLE",
                "message": "No hay cargas académicas, electivos o docentes registrados para resolver.",
                "total_bloques_programados": 0,
                "total_cargas": 0,
                "horarios": [],
            }

        # 2. Inicializar Modelo CP-SAT
        model = cp_model.CpModel()

        # Diccionarios de variables de decisión
        X_reg: Dict[Tuple[int, str, str], cp_model.IntVar] = {}
        X_co: Dict[Tuple[int, str, str], cp_model.IntVar] = {}
        X_ar: Dict[Tuple[int, str, str], cp_model.IntVar] = {}

        # Bandas de Electivos (3° y 4° Medio)
        Z_banda: Dict[Tuple[int, str, str], cp_model.IntVar] = {}

        # Grupos de Trabajo Colaborativo (Multi-Docente)
        Y_colab_grupo: Dict[Tuple[int, str, str], cp_model.IntVar] = {}

        # --- A. Variables para Cargas Académicas Regulares ---
        for c in cargas:
            bloques_totales = c.bloques_totales or c.bloques_requeridos or 4
            co_doc = min(c.bloques_co_docencia or 0, bloques_totales)
            ar_bloques = c.bloques_aula_recursos or 0

            for d in self.dias:
                bloques_curso_dia = self.get_bloques_curso_dia(c.curso, d)
                for b in bloques_curso_dia:
                    if bloques_totales - co_doc > 0:
                        X_reg[(c.id, d, b)] = model.NewBoolVar(f"x_reg_c{c.id}_{d}_{b}")
                    if co_doc > 0 and c.profesor_pie_id:
                        X_co[(c.id, d, b)] = model.NewBoolVar(f"x_co_c{c.id}_{d}_{b}")
                    if ar_bloques > 0 and c.profesor_pie_id:
                        X_ar[(c.id, d, b)] = model.NewBoolVar(f"x_ar_c{c.id}_{d}_{b}")

        # --- B. Variables para Bandas de Electivos (3° y 4° Medio) ---
        for bnd in bandas_electivas:
            for d in self.dias:
                for b in self.bloques_diurnos:
                    Z_banda[(bnd.id, d, b)] = model.NewBoolVar(f"z_banda{bnd.id}_{d}_{b}")

        # --- C. Variables para Grupos de Trabajo Colaborativo ---
        for grp in grupos_colab:
            for d in self.dias:
                for b in self.bloques_diurnos:
                    Y_colab_grupo[(grp.id, d, b)] = model.NewBoolVar(f"y_grp{grp.id}_{d}_{b}")

        # =====================================================================
        # RESTRICCIONES DE CANTIDADES DE BLOQUES (Hard Constraints)
        # =====================================================================

        # 1. Cargas Regulares
        for c in cargas:
            bloques_totales = c.bloques_totales or c.bloques_requeridos or 4
            co_doc = min(c.bloques_co_docencia or 0, bloques_totales)
            solos = bloques_totales - co_doc
            ar_bloques = c.bloques_aula_recursos or 0

            if solos > 0:
                model.Add(
                    sum(X_reg[(c.id, d, b)] for d in self.dias for b in self.get_bloques_curso_dia(c.curso, d)) == solos
                )
            if co_doc > 0 and c.profesor_pie_id:
                model.Add(
                    sum(X_co[(c.id, d, b)] for d in self.dias for b in self.get_bloques_curso_dia(c.curso, d)) == co_doc
                )
            if ar_bloques > 0 and c.profesor_pie_id:
                model.Add(
                    sum(X_ar[(c.id, d, b)] for d in self.dias for b in self.get_bloques_curso_dia(c.curso, d)) == ar_bloques
                )

        # 2. Bandas Electivas (3° y 4° Medio)
        for bnd in bandas_electivas:
            model.Add(
                sum(Z_banda[(bnd.id, d, b)] for d in self.dias for b in self.bloques_diurnos) == bnd.bloques_semanales
            )
            # Restringir a los bloques permitidos de Media según día (Lun-Jue Bloques 1 a 9; Viernes Bloques 1 a 6) y máx 2 bloques por día por banda
            max_diario = 2 if (bnd.bloques_semanales or 6) <= 10 else 3
            for d in self.dias:
                bloques_permitidos_banda = BLOQUES_MANANA if d == "Viernes" else BLOQUES_COMPLETA
                model.Add(
                    sum(Z_banda[(bnd.id, d, b)] for b in self.bloques_diurnos) <= max_diario
                )
                for b in self.bloques_diurnos:
                    if b not in bloques_permitidos_banda:
                        model.Add(Z_banda[(bnd.id, d, b)] == 0)

        # 3. Grupos de Trabajo Colaborativo (Multi-Docente)
        for grp in grupos_colab:
            model.Add(
                sum(Y_colab_grupo[(grp.id, d, b)] for d in self.dias for b in self.bloques_diurnos) == grp.bloques_semanales
            )

        # =====================================================================
        # RESTRICCIONES DE AULA DE CURSO, COMPACTACIÓN (SIN VENTANAS) Y EQUILIBRIO DIARIO
        # =====================================================================
        ocupacion_curso: Dict[Tuple[int, str, str], cp_model.IntVar] = {}

        for curso in cursos:
            cargas_curso = [c for c in cargas if c.curso_id == curso.id]

            # Buscar si este curso participa en alguna Banda Electiva
            bandas_del_curso = [bnd for bnd in bandas_electivas if any(k.id == curso.id for k in bnd.cursos)]

            # Calcular total de bloques semanales de aula de este curso
            total_bloques_curso = sum((c.bloques_totales or c.bloques_requeridos or 4) for c in cargas_curso) + sum(
                (bnd.bloques_semanales or 0) for bnd in bandas_del_curso
            )
            num_dias = len(self.dias)
            if total_bloques_curso >= num_dias:
                min_diario_base = max(0, (total_bloques_curso // num_dias) - 1)
            else:
                min_diario_base = 0
            max_diario_base = ((total_bloques_curso + num_dias - 1) // num_dias) + 1

            for d in self.dias:
                bloques_curso_dia = self.get_bloques_curso_dia(curso, d)
                ocupados_dia = []
                for idx_b, b in enumerate(bloques_curso_dia):
                    vars_sala = []
                    for c in cargas_curso:
                        if (c.id, d, b) in X_reg:
                            vars_sala.append(X_reg[(c.id, d, b)])
                        if (c.id, d, b) in X_co:
                            vars_sala.append(X_co[(c.id, d, b)])

                    # Si el curso participa en una banda electiva, la banda también ocupa/bloquea el curso
                    for bnd in bandas_del_curso:
                        if (bnd.id, d, b) in Z_banda:
                            vars_sala.append(Z_banda[(bnd.id, d, b)])

                    if vars_sala:
                        occ_var = model.NewBoolVar(f"occ_k{curso.id}_{d}_{idx_b}")
                        model.Add(sum(vars_sala) == occ_var)
                        ocupacion_curso[(curso.id, d, b)] = occ_var
                        ocupados_dia.append(occ_var)

                # 1. SIN HORAS LIBRES / VENTANAS INTERMEDIAS EN EL HORARIO DEL CURSO:
                # Si hay clases en el bloque i+1, obligatoriamente debe haber clases en el bloque i.
                # Así el curso entra en su primer bloque y tiene clases continuas sin ventanas hasta salir.
                for i in range(len(ocupados_dia) - 1):
                    model.Add(ocupados_dia[i] >= ocupados_dia[i + 1])

                # 2. Equilibrio diario de carga del curso respetando el tope de salida de cada día (ej. Viernes máx 6 bloques)
                if ocupados_dia and total_bloques_curso > 0:
                    cap_dia = len(bloques_curso_dia)
                    min_dia = min(max(1, cap_dia - 1), min_diario_base) if d == "Viernes" else min(cap_dia, min_diario_base)
                    max_dia = min(cap_dia, max_diario_base)
                    model.Add(sum(ocupados_dia) >= min_dia)
                    model.Add(sum(ocupados_dia) <= max_dia)

                # 3. Aula de Recursos (AR) solo puede ocurrir cuando el curso está efectivamente en clases ese bloque
                for b in bloques_curso_dia:
                    if (curso.id, d, b) in ocupacion_curso:
                        occ_var = ocupacion_curso[(curso.id, d, b)]
                        for c in cargas_curso:
                            if (c.id, d, b) in X_ar:
                                model.Add(X_ar[(c.id, d, b)] <= occ_var)

        # =====================================================================
        # RESTRICCIÓN UNIVERSAL DE NO SOLAPAMIENTO Y DISPONIBILIDAD DE DOCENTES
        # Un profesor solo puede estar en 1 actividad por bloque, respetando sus bloques no disponibles
        # =====================================================================
        for p in profesores:
            # Bloques excluidos específicos (formato: "Dia|Bloque", ej: "Viernes|Bloque 8,Miércoles|Bloque 9")
            bloques_excluidos = set()
            if getattr(p, "bloques_no_disponibles", None):
                for item in p.bloques_no_disponibles.split(","):
                    item = item.strip()
                    if "|" in item:
                        d_exc, b_exc = item.split("|", 1)
                        bloques_excluidos.add((d_exc.strip(), b_exc.strip()))

            jornada_prof = getattr(p, "jornada_laboral", "COMPLETA")

            # Bandas electivas donde este profesor dicta alguna materia
            items_electivos_prof = []
            for bnd in bandas_electivas:
                for it in bnd.items:
                    if it.profesor_id == p.id:
                        items_electivos_prof.append((bnd.id, it))

            # Grupos colaborativos donde este profesor participa
            grupos_prof = [grp for grp in grupos_colab if any(prof.id == p.id for prof in grp.profesores)]

            # Un docente solo puede tener actividades en bloques EPJA si tiene jornada VESPERTINA o dicta clases en un curso EPJA
            es_docente_epja = (
                jornada_prof == "VESPERTINA"
                or any(
                    c.curso and c.curso.nivel == "EPJA"
                    for c in cargas
                    if c.profesor_regular_id == p.id or c.profesor_pie_id == p.id
                )
            )

            for d in self.dias:
                for b in self.bloques_todos:
                    # Determinar si el bloque está expresamente bloqueado para este profesor
                    bloque_bloqueado = False
                    for (d_exc, b_exc) in bloques_excluidos:
                        if d == d_exc and (b.startswith(b_exc + " ") or b.startswith(b_exc + "(") or b.split("(")[0].strip() == b_exc):
                            bloque_bloqueado = True
                            break

                    # Restricción general por jornada laboral del profesor y beneficio EPJA
                    tiene_beneficio_epja = getattr(p, "beneficio_epja_ingreso_tardio", True)
                    if not es_docente_epja and b in self.bloques_epja:
                        bloque_bloqueado = True
                    elif jornada_prof == "VESPERTINA" and b in BLOQUES_MANANA:
                        bloque_bloqueado = True

                    actividades = []

                    # 1. Clases regulares o co-docencia como titular
                    for c in cargas:
                        if c.profesor_regular_id == p.id:
                            if (c.id, d, b) in X_reg:
                                actividades.append(X_reg[(c.id, d, b)])
                            if (c.id, d, b) in X_co:
                                actividades.append(X_co[(c.id, d, b)])

                        # 2. Como educador/a PIE
                        if c.profesor_pie_id == p.id:
                            if (c.id, d, b) in X_co:
                                actividades.append(X_co[(c.id, d, b)])
                            if (c.id, d, b) in X_ar:
                                actividades.append(X_ar[(c.id, d, b)])

                    # 3. En materias electivas de Banda
                    for bnd_id, it in items_electivos_prof:
                        if (bnd_id, d, b) in Z_banda:
                            actividades.append(Z_banda[(bnd_id, d, b)])

                    # 4. En Grupos Colaborativos Multi-Docente
                    for grp in grupos_prof:
                        if (grp.id, d, b) in Y_colab_grupo:
                            actividades.append(Y_colab_grupo[(grp.id, d, b)])

                    if actividades:
                        if bloque_bloqueado:
                            model.Add(sum(actividades) == 0)
                        else:
                            model.Add(sum(actividades) <= 1)

        # =====================================================================
        # PREFERENCIAS Y CRITERIOS PEDAGÓGICOS (Función Objetivo)
        # =====================================================================
        recompensas = []
        penalizaciones = []

        # Identificar profesores de EPJA con beneficio de entrada tardía activo
        profs_epja_beneficio_ids = {
            p.id for p in profesores
            if (getattr(p, "jornada_laboral", "") == "VESPERTINA" or any(
                c.curso and c.curso.nivel == "EPJA"
                for c in cargas
                if c.profesor_regular_id == p.id or c.profesor_pie_id == p.id
            )) and getattr(p, "beneficio_epja_ingreso_tardio", True)
        }

        # 1. Ubicación preferida y bloques dobles consecutivos para Bandas Electivas
        pares_consecutivos = [
            ("Bloque 1 (08:00 - 08:45)", "Bloque 2 (08:45 - 09:30)"),
            ("Bloque 3 (09:50 - 10:35)", "Bloque 4 (10:35 - 11:20)"),
            ("Bloque 5 (11:40 - 12:25)", "Bloque 6 (12:25 - 13:10)"),
            ("Bloque 7 (13:55 - 14:40)", "Bloque 8 (14:40 - 15:25)"),
            ("Bloque 8 (14:40 - 15:25)", "Bloque 9 (15:25 - 16:10)"),
        ]
        for bnd in bandas_electivas:
            banda_tiene_prof_epja = any(it.profesor_id in profs_epja_beneficio_ids for it in bnd.items)

            for d in self.dias:
                for b in self.bloques_diurnos:
                    var = Z_banda[(bnd.id, d, b)]
                    es_primera_hora = ("Bloque 1" in b or "Bloque 2" in b)
                    es_ultima_hora = ("Bloque 7" in b or "Bloque 8" in b or "Bloque 9" in b)

                    if banda_tiene_prof_epja:
                        # Si la banda incluye a un docente EPJA, ubicarla en la tarde para conectarla con el turno nocturno
                        if es_ultima_hora:
                            recompensas.append(var * 30)
                        elif es_primera_hora:
                            penalizaciones.append(var * 60)
                    elif bnd.preferencia_horario == "PRIMERA_HORA":
                        if es_primera_hora:
                            recompensas.append(var * 10)  # Fuerte incentivo para 08:00 a 09:30
                        else:
                            penalizaciones.append(var * 5)
                    elif bnd.preferencia_horario == "ULTIMA_HORA":
                        if es_ultima_hora:
                            recompensas.append(var * 10)
                        else:
                            penalizaciones.append(var * 5)

                # Incentivar que los bloques del electivo vayan en pares consecutivos (90 min)
                for idx_par, (b1, b2) in enumerate(pares_consecutivos):
                    if (bnd.id, d, b1) in Z_banda and (bnd.id, d, b2) in Z_banda:
                        par_var = model.NewBoolVar(f"par_bnd{bnd.id}_{d}_{idx_par}")
                        model.AddBoolAnd([Z_banda[(bnd.id, d, b1)], Z_banda[(bnd.id, d, b2)]]).OnlyEnforceIf(par_var)
                        recompensas.append(par_var * 12)

        # 1.1 Incentivar que las clases diurnas (talleres PAES, electivos, regulares) de docentes EPJA vayan en la TARDE
        for p_id in profs_epja_beneficio_ids:
            for d in self.dias:
                for b in self.bloques_diurnos:
                    vars_p_b = []
                    for c in cargas:
                        if c.profesor_regular_id == p_id:
                            if (c.id, d, b) in X_reg:
                                vars_p_b.append(X_reg[(c.id, d, b)])
                            if (c.id, d, b) in X_co:
                                vars_p_b.append(X_co[(c.id, d, b)])
                        if c.profesor_pie_id == p_id:
                            if (c.id, d, b) in X_co:
                                vars_p_b.append(X_co[(c.id, d, b)])
                            if (c.id, d, b) in X_ar:
                                vars_p_b.append(X_ar[(c.id, d, b)])

                    for bnd in bandas_electivas:
                        if any(it.profesor_id == p_id for it in bnd.items):
                            if (bnd.id, d, b) in Z_banda:
                                vars_p_b.append(Z_banda[(bnd.id, d, b)])

                    for grp in grupos_colab:
                        if any(prof.id == p_id for prof in grp.profesores):
                            if (grp.id, d, b) in Y_colab_grupo:
                                vars_p_b.append(Y_colab_grupo[(grp.id, d, b)])

                    if vars_p_b:
                        suma_act = sum(vars_p_b)
                        es_primera_hora = any(b.startswith(pb) for pb in ("Bloque 1", "Bloque 2"))
                        es_media_manana = any(b.startswith(mb) for mb in ("Bloque 3", "Bloque 4"))
                        es_tarde = any(b.startswith(tb) for tb in ("Bloque 7", "Bloque 8", "Bloque 9", "Bloque 10"))

                        if es_primera_hora:
                            penalizaciones.append(suma_act * 150)  # Evitar 08:00 a 09:30 para otorgar ingreso tardío
                        elif es_media_manana:
                            penalizaciones.append(suma_act * 40)   # Desincentivar 09:50 a 11:20
                        elif es_tarde:
                            recompensas.append(suma_act * 80)     # Fuerte incentivo para ubicar talleres/electivos en la tarde empalmando con EPJA

        # 2. Preferir que los Grupos Colaborativos se hagan en bloques de tarde (Bloques 6 a 10)
        for (g_id, d, b), var in Y_colab_grupo.items():
            if "Bloque 1" in b or "Bloque 2" in b:
                penalizaciones.append(var * 8)
            elif "Bloque 7" in b or "Bloque 8" in b or "Bloque 9" in b or "Bloque 10" in b:
                recompensas.append(var * 5)

        # 3. Distribuir materias regulares en máx 2 bloques por día y JUNTAR BLOQUES CONSECUTIVOS (ej. Matemática, Lenguaje)
        for c in cargas:
            tot = c.bloques_totales or 4
            es_prioritaria_doble = any(
                k in (c.asignatura or "").lower()
                for k in ("matem", "lengua", "ciencias", "historia", "física", "química", "biología", "inglés", "artes", "música")
            )
            peso_par = 25 if es_prioritaria_doble else 16

            dias_activa = []
            for d in self.dias:
                bloques_curso_dia = self.get_bloques_curso_dia(c.curso, d)
                vars_dia = []
                vars_ordenadas = []
                for b in bloques_curso_dia:
                    v_b = []
                    if (c.id, d, b) in X_reg:
                        v_b.append(X_reg[(c.id, d, b)])
                    if (c.id, d, b) in X_co:
                        v_b.append(X_co[(c.id, d, b)])
                    if v_b:
                        vars_dia.extend(v_b)
                        vars_ordenadas.append(sum(v_b))

                # Restricción dura: máximo 2 bloques de la misma asignatura en un mismo día
                if vars_dia and tot <= 8:
                    suma_dia = sum(vars_dia)
                    model.Add(suma_dia <= 2)

                    if tot >= 2:
                        dia_usado = model.NewBoolVar(f"dia_uso_c{c.id}_{d}")
                        model.Add(suma_dia >= 1).OnlyEnforceIf(dia_usado)
                        model.Add(suma_dia == 0).OnlyEnforceIf(dia_usado.Not())
                        dias_activa.append(dia_usado)

                # Bonificar todos los pares de bloques adyacentes del curso en el mismo día (sin importar recreo o no, con extra si es sin recreo)
                if tot >= 2 and len(vars_ordenadas) >= 2:
                    for i in range(len(vars_ordenadas) - 1):
                        juntos_var = model.NewBoolVar(f"juntos_c{c.id}_{d}_{i}")
                        model.Add(vars_ordenadas[i] + vars_ordenadas[i + 1] >= 2 * juntos_var)
                        # Los pares (0,1)=Blq 1-2, (2,3)=Blq 3-4, (4,5)=Blq 5-6, (6,7)=Blq 7-8 no tienen recreo entre medio
                        bonus_sin_recreo = 8 if i in (0, 2, 4, 6) else 0
                        recompensas.append(juntos_var * (peso_par + bonus_sin_recreo))

            # Penalizar que una asignatura se fragmente en más días de los necesarios (ej. 4 bloques -> ideal 2 días de 2 bloques)
            if dias_activa and tot >= 2:
                dias_ideales = (tot + 1) // 2
                exceso_dias = model.NewIntVar(0, len(self.dias), f"exc_dias_c{c.id}")
                model.Add(exceso_dias >= sum(dias_activa) - dias_ideales)
                penalizaciones.append(exceso_dias * 20)

        # Optimizar función objetivo
        objetivo_total = sum(recompensas) - sum(penalizaciones)
        model.Maximize(objetivo_total)

        # =====================================================================
        # EJECUCIÓN DEL SOLVER
        # =====================================================================
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = float(max_time_seconds)
        solver.parameters.num_search_workers = 4

        solver_status = solver.Solve(model)
        status_str = solver.StatusName(solver_status)

        if solver_status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            pistas = list(diag.get("errores_criticos", [])) + list(diag.get("advertencias", [])[:4])
            detalle_extra = ("\n" + "\n".join(pistas)) if pistas else ""
            return {
                "status": status_str,
                "message": (
                    "No fue posible encontrar una combinación factible con las restricciones actuales. "
                    "Presione 'Corregir Conflictos Automáticamente' para ajustar topes de bloques."
                    + detalle_extra
                ),
                "errores_criticos": diag.get("errores_criticos", []),
                "advertencias": diag.get("advertencias", []),
                "total_bloques_programados": 0,
                "total_cargas": len(cargas),
                "horarios": [],
            }

        # =====================================================================
        # PERSISTENCIA Y FORMATEO DE RESULTADOS
        # =====================================================================
        self.db.query(HorarioGenerado).delete()
        nuevos_horarios: List[HorarioGenerado] = []
        cargas_dict = {c.id: c for c in cargas}
        profs_dict = {p.id: p for p in profesores}
        cursos_dict = {k.id: k for k in cursos}

        # 1. Clases Regulares
        for (c_id, d, b), var in X_reg.items():
            if solver.Value(var) == 1:
                carga = cargas_dict[c_id]
                h = HorarioGenerado(
                    carga_academica_id=c_id,
                    profesor_id=carga.profesor_regular_id,
                    curso_id=carga.curso_id,
                    dia=d,
                    bloque=b,
                    tipo_actividad="CLASE_REGULAR",
                    titulo=carga.asignatura,
                )
                nuevos_horarios.append(h)

        # 2. Co-Docencia PIE
        for (c_id, d, b), var in X_co.items():
            if solver.Value(var) == 1:
                carga = cargas_dict[c_id]
                h = HorarioGenerado(
                    carga_academica_id=c_id,
                    profesor_id=carga.profesor_regular_id,
                    profesor_pie_id=carga.profesor_pie_id,
                    curso_id=carga.curso_id,
                    dia=d,
                    bloque=b,
                    tipo_actividad="CO_DOCENCIA",
                    titulo=f"{carga.asignatura} (Co-Docencia PIE)",
                )
                nuevos_horarios.append(h)

        # 3. Aula de Recursos (AR)
        for (c_id, d, b), var in X_ar.items():
            if solver.Value(var) == 1:
                carga = cargas_dict[c_id]
                h = HorarioGenerado(
                    carga_academica_id=c_id,
                    profesor_id=carga.profesor_pie_id,
                    curso_id=carga.curso_id,
                    dia=d,
                    bloque=b,
                    tipo_actividad="AULA_RECURSOS",
                    titulo=f"AR {carga.curso.nombre} ({carga.asignatura})",
                )
                nuevos_horarios.append(h)

        # 4. Bandas de Electivos (3° y 4° Medio)
        for (bnd_id, d, b), var in Z_banda.items():
            if solver.Value(var) == 1:
                bnd = next(b for b in bandas_electivas if b.id == bnd_id)
                for it in bnd.items:
                    h = HorarioGenerado(
                        banda_electiva_id=bnd_id,
                        profesor_id=it.profesor_id,
                        curso_id=None,
                        dia=d,
                        bloque=b,
                        tipo_actividad="ELECTIVO",
                        titulo=f"Electivo: {it.asignatura}",
                    )
                    nuevos_horarios.append(h)

        # 5. Grupos de Trabajo Colaborativo (Multi-Docente)
        for (grp_id, d, b), var in Y_colab_grupo.items():
            if solver.Value(var) == 1:
                grp = next(g for g in grupos_colab if g.id == grp_id)
                for prof_m in grp.profesores:
                    h = HorarioGenerado(
                        grupo_colaborativo_id=grp_id,
                        profesor_id=prof_m.id,
                        curso_id=None,
                        dia=d,
                        bloque=b,
                        tipo_actividad="TRABAJO_COLABORATIVO",
                        titulo=f"Colaborativo: {grp.nombre}",
                    )
                    nuevos_horarios.append(h)

        # 6. Asignar Horas No Lectivas Individuales en los bloques libres de cada docente
        ocupados_por_prof: Dict[int, set] = {p.id: set() for p in profesores}
        for h in nuevos_horarios:
            if h.profesor_id in ocupados_por_prof:
                ocupados_por_prof[h.profesor_id].add((h.dia, h.bloque))
            if h.profesor_pie_id and h.profesor_pie_id in ocupados_por_prof:
                ocupados_por_prof[h.profesor_pie_id].add((h.dia, h.bloque))

        for p in profesores:
            bloques_excluidos = set()
            if getattr(p, "bloques_no_disponibles", None):
                for item in p.bloques_no_disponibles.split(","):
                    if "|" in item:
                        d_exc, b_exc = item.split("|", 1)
                        bloques_excluidos.add((d_exc.strip(), b_exc.strip()))

            jornada_prof = getattr(p, "jornada_laboral", "COMPLETA")
            es_docente_epja = (
                jornada_prof == "VESPERTINA"
                or any(
                    c.curso and c.curso.nivel == "EPJA"
                    for c in cargas
                    if c.profesor_regular_id == p.id or c.profesor_pie_id == p.id
                )
            )

            tiene_beneficio_epja = getattr(p, "beneficio_epja_ingreso_tardio", True)

            # Construir lista ordenada de bloques libres (prefiriendo bloques intermedios o de tarde antes del Bloque 10)
            bloques_candidatos = (
                BLOQUES_MANANA if jornada_prof == "MAÑANA"
                else (BLOQUES_TARDE + self.bloques_epja) if (jornada_prof == "VESPERTINA" or (es_docente_epja and tiene_beneficio_epja))
                else (BLOQUES_COMPLETA + ["Bloque 10 Tarde (16:10 - 16:55)"] + (self.bloques_epja if es_docente_epja else []))
            )

            slots_libres: List[Tuple[str, str]] = []
            # Primera pasada: Bloques 1 al 9 (Lun-Jue) y 1 al 6 (Viernes)
            for b in bloques_candidatos:
                # Si tiene el beneficio de entrada tardía, no asignarle horas no lectivas a primera hora (08:00 - 09:30)
                if es_docente_epja and tiene_beneficio_epja and (b.startswith("Bloque 1 ") or b.startswith("Bloque 2 ")):
                    continue
                for d in self.dias:
                    if (d, b) in ocupados_por_prof[p.id]:
                        continue
                    if any(
                        d == d_exc and (b.startswith(b_exc + " ") or b.startswith(b_exc + "(") or b.split("(")[0].strip() == b_exc)
                        for (d_exc, b_exc) in bloques_excluidos
                    ):
                        continue
                    slots_libres.append((d, b))

            cola_no_lectiva: List[Tuple[str, str]] = []
            etiqueta_reunion = "Reunión PIE" if p.tipo == "PIE" else "Atención Apoderados"
            primer_nom = p.nombre.split(" ")[0]
            for _ in range(p.horas_ley_20903 or 0):
                cola_no_lectiva.append(("LEY_20903", f"Ley 20.903 ({primer_nom})"))
            for _ in range(p.horas_coordinacion or 0):
                cola_no_lectiva.append(("REUNION_COORDINACION", f"Reunión Coordinación ({primer_nom})"))
            for _ in range(p.horas_atencion_apoderados or 0):
                cola_no_lectiva.append(("ATENCION_APODERADOS", f"{etiqueta_reunion} ({primer_nom})"))
            for _ in range(p.horas_trabajo_pedagogico or 0):
                cola_no_lectiva.append(("TRABAJO_PEDAGOGICO", f"Trabajo Pedagógico ({primer_nom})"))

            for (tipo_act, tit_act), (d_libre, b_libre) in zip(cola_no_lectiva, slots_libres):
                nuevos_horarios.append(
                    HorarioGenerado(
                        profesor_id=p.id,
                        dia=d_libre,
                        bloque=b_libre,
                        tipo_actividad=tipo_act,
                        titulo=tit_act,
                    )
                )
                ocupados_por_prof[p.id].add((d_libre, b_libre))

        self.db.add_all(nuevos_horarios)
        self.db.commit()

        bandas_dict = {b.id: b for b in bandas_electivas}
        grupos_dict = {g.id: g for g in grupos_colab}

        # Construir salida enriquecida
        salida_detallada = []
        for h in nuevos_horarios:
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

            if bnd:
                curso_nombre = " y ".join([c.nombre for c in bnd.cursos])
                curso_nivel = "Media"
                cursos_ids = [c.id for c in bnd.cursos]

            if grp:
                profesores_nombres = [p.nombre for p in grp.profesores]

            salida_detallada.append({
                "id": h.id,
                "carga_academica_id": h.carga_academica_id,
                "banda_electiva_id": h.banda_electiva_id,
                "grupo_colaborativo_id": h.grupo_colaborativo_id,
                "dia": h.dia,
                "bloque": h.bloque,
                "tipo_actividad": h.tipo_actividad,
                "titulo": h.titulo,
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

        orden_dias = {dia: i for i, dia in enumerate(self.dias)}
        orden_bloques = {bloque: i for i, bloque in enumerate(self.bloques_todos)}
        salida_detallada.sort(
            key=lambda item: (orden_dias.get(item["dia"], 99), orden_bloques.get(item["bloque"], 99))
        )

        return {
            "status": status_str,
            "message": f"Horario generado exitosamente ({status_str}) con Electivos, Colaborativos, Co-docencia, AR y Ley 20.903.",
            "total_bloques_programados": len(salida_detallada),
            "total_cargas": len(cargas) + len(bandas_electivas),
            "horarios": salida_detallada,
        }
