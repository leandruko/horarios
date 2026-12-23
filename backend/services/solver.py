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

from typing import Dict, List, Tuple, Any, Optional
from collections import defaultdict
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
    SalaCompartida,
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
    "Bloque 11 EPJA (17:00 - 18:30)",
    "Bloque 12 EPJA (18:40 - 20:10)",
    "Bloque 13 EPJA (20:20 - 21:50)",
]

# Bloques Institucionales Inamovibles para Docentes
BLOQUE_CONSEJO_PROFESORES: str = "Consejo de Profesores (16:30 - 18:30)"
BLOQUE_CONSEJO_PARVULARIA: str = "Consejo Técnico Parvularia (15:55 - 17:00)"

BLOQUES_TODOS: List[str] = BLOQUES_DIURNOS + [BLOQUE_CONSEJO_PARVULARIA, BLOQUE_CONSEJO_PROFESORES] + BLOQUES_EPJA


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
        self.bloques_todos = self.bloques_diurnos + [BLOQUE_CONSEJO_PARVULARIA, BLOQUE_CONSEJO_PROFESORES] + self.bloques_epja

    @staticmethod
    def _es_banda_epja(bnd: BandaElectiva) -> bool:
        """True si la banda electiva pertenece exclusivamente a cursos EPJA / Vespertina."""
        cursos_b = getattr(bnd, "cursos", None) or []
        return bool(cursos_b) and all(
            (getattr(k, "nivel", "") == "EPJA" or getattr(k, "jornada", "") == "VESPERTINA")
            for k in cursos_b
        )

    @classmethod
    def _bloques_reales_banda(cls, bnd: BandaElectiva) -> int:
        """
        Retorna cuántos slots de horario ocupa una banda electiva:
        - Media Diurna: 1 slot = 1 hora pedagógica (45 min) -> bnd.bloques_semanales (ej. 6).
        - EPJA Vespertina: 1 slot = 1 bloque de 90 min (= 2 horas pedagógicas de 45 min),
          por lo que 2 horas pedagógicas semanales ocupan 1 bloque vespertino EPJA.
        """
        blq_ped = int(getattr(bnd, "bloques_semanales", None) or (2 if cls._es_banda_epja(bnd) else 6))
        if cls._es_banda_epja(bnd):
            return max(1, (blq_ped + 1) // 2)
        return blq_ped

    def get_bloques_curso_dia(self, curso, dia: str) -> List[str]:
        jornada = getattr(curso, "jornada", None)
        nombre = (getattr(curso, "nombre", "") or "").strip()
        nivel = (getattr(curso, "nivel", "") or "").strip()

        if nivel == "EPJA" or jornada == "VESPERTINA":
            # Estructura oficial EPJA (Bloques de 90 min):
            # Lunes: 3 bloques (17:00-18:30, 18:40-20:10, 20:20-21:50)
            # Martes a Viernes: 2 bloques (17:00-18:30, 18:40-20:10)
            if dia == "Lunes":
                return self.bloques_epja
            return self.bloques_epja[:2]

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

    def _es_curso_basica_1_a_6(self, curso) -> bool:
        """Retorna True si el curso pertenece a 1° a 6° Básico."""
        if not curso:
            return False
        nivel_norm = (getattr(curso, "nivel", "") or "").strip().lower().replace("á", "a")
        if nivel_norm != "basica":
            return False
        nombre_norm = (getattr(curso, "nombre", "") or "").strip().lower()
        return any(
            nombre_norm.startswith(pref)
            for pref in (
                "1°", "1º", "1 ",
                "2°", "2º", "2 ",
                "3°", "3º", "3 ",
                "4°", "4º", "4 ",
                "5°", "5º", "5 ",
                "6°", "6º", "6 ",
            )
        )

    def _es_lenguaje_o_matematica(self, asignatura: str) -> bool:
        """Retorna True para Lenguaje y Comunicación / Lengua y Literatura / Matemática (excluye Inglés)."""
        asig = (asignatura or "").strip().lower()
        if "ingl" in asig or "extranjero" in asig:
            return False
        return ("lengua" in asig) or ("matem" in asig)

    def _resolver_espacio_clase(self, carga) -> str:
        if carga and carga.sala:
            return carga.sala
        asig_l = (carga.asignatura or "").lower() if carga else ""
        if "educación física" in asig_l or "educacion fisica" in asig_l:
            return "Gimnasio Techado / Cancha"
        if "música" in asig_l or "musica" in asig_l:
            return "Sala de Música y Sonido"
        if "artes visuales" in asig_l or "taller de artes" in asig_l:
            return "Taller de Artes"
        if "tecnología" in asig_l or "tecnologia" in asig_l:
            return "Laboratorio de Informática / Enlaces"
        if "ciencias" in asig_l or "biología" in asig_l or "química" in asig_l or "física" in asig_l:
            if carga and carga.curso and carga.curso.nivel == "Media":
                return "Laboratorio de Ciencias"
        if carga and carga.curso:
            return carga.curso.sala or f"Sala {carga.curso.nombre}"
        return "Sala de Clases"

    def _resolver_espacio_electivo(self, it) -> str:
        if it and it.sala:
            return it.sala
        asig_l = (it.asignatura or "").lower() if it else ""
        if "biolog" in asig_l or "cienc" in asig_l or "quim" in asig_l or "fisic" in asig_l:
            return "Laboratorio de Ciencias"
        if "comput" in asig_l or "tecnol" in asig_l or "program" in asig_l:
            return "Laboratorio de Informática / Enlaces"
        if "art" in asig_l or "visual" in asig_l:
            return "Taller de Artes"
        if "music" in asig_l or "sonido" in asig_l:
            return "Sala de Música y Sonido"
        if "ejercicio" in asig_l or "deport" in asig_l or "fisic" in asig_l:
            return "Gimnasio Techado / Cancha"
        if "argument" in asig_l or "literatura" in asig_l:
            return "Sala Humanista 3°M"
        if "historia" in asig_l or "filosof" in asig_l:
            return "Sala Humanista 4°M"
        return "Sala Multiuso"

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
        problemas: List[Dict[str, Any]] = []

        def agregar_problema(
            severidad: str,
            categoria: str,
            titulo: str,
            detalle: str,
            solucion: str,
            seccion_destino: str,
            entidad_id: int = None,
        ):
            problemas.append({
                "severidad": severidad,
                "categoria": categoria,
                "titulo": titulo,
                "detalle": detalle,
                "solucion": solucion,
                "seccion_destino": seccion_destino,
                "entidad_id": entidad_id,
            })

        # 1. Revisar capacidad máxima de bloques semanales de cada curso según su hora de salida
        for curso in cursos:
            cap_semanal = sum(len(self.get_bloques_curso_dia(curso, d)) for d in self.dias)
            cargas_curso = [c for c in cargas if c.curso_id == curso.id]
            bandas_curso = [b for b in bandas_electivas if any(k.id == curso.id for k in b.cursos)]
            blq_reg = sum((c.bloques_totales or 0) for c in cargas_curso)
            blq_bnd = sum(self._bloques_reales_banda(b) for b in bandas_curso)
            total_curso = blq_reg + blq_bnd

            if total_curso > cap_semanal:
                exceso = total_curso - cap_semanal
                detalle_asig = ", ".join(
                    f"{c.asignatura} ({c.bloques_totales} blq)"
                    for c in sorted(cargas_curso, key=lambda x: -(x.bloques_totales or 0))[:4]
                )
                msg = (
                    f"• Curso {curso.nombre}: Tiene {total_curso} bloques asignados ({blq_reg} regulares"
                    + (f" + {blq_bnd} electivos" if blq_bnd else "")
                    + f"), pero su horario semanal permitido hasta su salida solo tiene {cap_semanal} bloques máximos. "
                    f"-> Solución: Debes restar {exceso} bloque(s) en {curso.nombre} (ej. en {detalle_asig})."
                )
                errores_criticos.append(msg)
                agregar_problema(
                    "ERROR",
                    "CURSO",
                    f"{curso.nombre} excede su jornada ({total_curso}/{cap_semanal} blq)",
                    f"Tiene {blq_reg} bloques regulares" + (f" + {blq_bnd} electivos" if blq_bnd else "") + f", superando el máximo de {cap_semanal} bloques semanales.",
                    f"Resta {exceso} bloque(s) en {curso.nombre} (por ejemplo en {detalle_asig}).",
                    "cargas",
                    curso.id,
                )
            elif total_curso < cap_semanal and curso.nivel in ("Basica", "Media"):
                faltan = cap_semanal - total_curso
                advertencias.append(
                    f"• Curso {curso.nombre}: Tiene {total_curso} de {cap_semanal} bloques semanales (quedarán {faltan} bloques libres antes de su hora de salida)."
                )
                agregar_problema(
                    "ADVERTENCIA",
                    "CURSO",
                    f"{curso.nombre} tiene {faltan} bloque(s) sin asignar ({total_curso}/{cap_semanal})",
                    f"Faltan {faltan} bloques para completar su jornada semanal hasta la salida.",
                    "Puedes agregar cargas o usar el completado automático JEC al generar.",
                    "cargas",
                    curso.id,
                )

            # Revisar asignaturas individuales que superen 10 bloques semanales y consistencia PIE
            for c in cargas_curso:
                if (c.bloques_totales or 0) > 10:
                    errores_criticos.append(
                        f"• Asignatura '{c.asignatura}' en {curso.nombre}: Tiene {c.bloques_totales} bloques semanales, pero el máximo pedagógico permitido es 10 bloques (2 por día). -> Solución: Reduce a 8 o 10 bloques."
                    )
                    agregar_problema(
                        "ERROR",
                        "CURSO",
                        f"'{c.asignatura}' en {curso.nombre} supera 10 bloques/semana",
                        f"Tiene {c.bloques_totales} bloques semanales; el máximo pedagógico permitido es 10 (2 por día).",
                        "Reduce la carga a 8 o 10 bloques semanales.",
                        "cargas",
                        c.id,
                    )
                if (c.bloques_co_docencia or 0) > (c.bloques_totales or 0):
                    errores_criticos.append(
                        f"• Carga PIE '{c.asignatura}' en {curso.nombre}: Tiene {c.bloques_co_docencia} bloques de co-docencia, mayor que sus {c.bloques_totales} bloques totales. -> Solución: Ajusta los bloques de co-docencia."
                    )
                    agregar_problema(
                        "ERROR",
                        "PIE",
                        f"Co-docencia mayor al total en {curso.nombre} ({c.asignatura})",
                        f"Se piden {c.bloques_co_docencia} bloques de co-docencia pero la asignatura solo tiene {c.bloques_totales} bloques.",
                        "Reduce los bloques de co-docencia para que no superen el total.",
                        "cargas",
                        c.id,
                    )
                elif (c.bloques_co_docencia or 0) > 0 and not c.profesor_pie_id:
                    advertencias.append(
                        f"• Carga '{c.asignatura}' en {curso.nombre}: Indica {c.bloques_co_docencia} blq de co-docencia PIE pero no tiene educadora PIE asignada."
                    )
                    agregar_problema(
                        "ADVERTENCIA",
                        "PIE",
                        f"Falta educadora PIE en {curso.nombre} ({c.asignatura})",
                        f"Tiene {c.bloques_co_docencia} bloques de co-docencia configurados sin docente PIE asignado.",
                        "Asigna una educadora PIE o deja co-docencia en 0.",
                        "cargas",
                        c.id,
                    )

        # 2. Revisar Bandas Electivas (profesor repetido, cursos o electivos vacíos)
        for bnd in bandas_electivas:
            if not bnd.cursos:
                errores_criticos.append(
                    f"• Banda '{bnd.nombre}': No tiene cursos asociados. -> Solución: Asigna al menos un curso (ej. 3° y 4° Medio)."
                )
                agregar_problema(
                    "ERROR",
                    "ELECTIVO",
                    f"Banda '{bnd.nombre}' sin cursos asignados",
                    "Esta banda electiva no está vinculada a ningún curso.",
                    "Asigna los cursos participantes o elimina la banda.",
                    "electivos",
                    bnd.id,
                )
            if not bnd.items:
                errores_criticos.append(
                    f"• Banda '{bnd.nombre}': No tiene electivos/docentes configurados. -> Solución: Agrega los ramos electivos a esta banda."
                )
                agregar_problema(
                    "ERROR",
                    "ELECTIVO",
                    f"Banda '{bnd.nombre}' sin ramos electivos",
                    "No se han agregado electivos simultáneos dentro de esta banda.",
                    "Agrega al menos un electivo con docente o elimina la banda.",
                    "electivos",
                    bnd.id,
                )
            vistos = {}
            for it in bnd.items:
                if it.profesor_id in vistos:
                    nom_p = it.profesor.nombre if it.profesor else f"ID {it.profesor_id}"
                    errores_criticos.append(
                        f"• Banda '{bnd.nombre}': El docente {nom_p} está asignado a dos electivos simultáneos ('{vistos[it.profesor_id]}' y '{it.asignatura}'). -> Solución: Cambia el profesor de uno de los dos electivos."
                    )
                    agregar_problema(
                        "ERROR",
                        "ELECTIVO",
                        f"Docente repetido en '{bnd.nombre}'",
                        f"{nom_p} aparece simultáneamente en '{vistos[it.profesor_id]}' y '{it.asignatura}'.",
                        "Cambia el docente de uno de los dos electivos.",
                        "electivos",
                        bnd.id,
                    )
                vistos[it.profesor_id] = it.asignatura

        # 3. Revisar sobrecarga de bloques de aula por Profesor dentro de la ventana de sus cursos
        profs_dict_diag = {p.id: p for p in profesores}
        cursos_dict_diag = {k.id: k for k in cursos}
        cargas_dict_diag = {c.id: c for c in cargas}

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
            blq_pie_aula = sum(min(c.bloques_co_docencia or 0, c.bloques_totales or 4) for c in cargas_pie_prof)
            blq_elec = sum(self._bloques_reales_banda(bnd) for bnd, _ in elec_prof)
            blq_colab = sum((g.bloques_semanales or 0) for g in grupos_prof)

            # Calcular unión de slots disponibles donde pueden ocurrir sus clases
            slots_cursos_prof = set()
            for c in cargas_titular + cargas_pie_prof:
                if c.curso:
                    for d in self.dias:
                        for b in self.get_bloques_curso_dia(c.curso, d):
                            slots_cursos_prof.add((d, b))
            for bnd, _ in elec_prof:
                if self._es_banda_epja(bnd):
                    for d in self.dias:
                        for b in self.get_bloques_curso_dia(bnd.cursos[0], d):
                            slots_cursos_prof.add((d, b))
                else:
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

            blq_solo_clases = blq_titular + blq_pie_aula + blq_elec
            if slots_validos_aula and blq_solo_clases > len(slots_validos_aula):
                exceso = blq_solo_clases - len(slots_validos_aula)
                errores_criticos.append(
                    f"• Docente {p.nombre}: Tiene {blq_solo_clases} bloques de clases asignados, pero los cursos donde enseña (descontando sus bloques bloqueados) solo disponen de {len(slots_validos_aula)} bloques en la semana. -> Solución: Reduce {exceso} bloque(s) de sus cargas o quita restricciones de horario."
                )
                agregar_problema(
                    "ERROR",
                    "DOCENTE",
                    f"{p.nombre}: falta disponibilidad ({blq_solo_clases}/{len(slots_validos_aula)} blq)",
                    f"Tiene {blq_solo_clases} bloques de clases asignados pero solo {len(slots_validos_aula)} bloques disponibles tras descontar su jornada y bloqueos.",
                    f"Libera al menos {exceso} bloque(s) en su disponibilidad o reduce {exceso} bloque(s) de sus cargas.",
                    "docentes",
                    p.id,
                )

            # Advertencia si supera horas de contrato (en minutos cronológicos: 45 min/bloque)
            contrato_min = (p.horas_contrato or 0) * 60
            aula_min = blq_solo_clases * 45
            if contrato_min > 0 and aula_min > contrato_min:
                advertencias.append(
                    f"• Docente {p.nombre}: Sus {blq_solo_clases} bloques lectivos ({round(aula_min / 60, 1)}h) superan su contrato de {p.horas_contrato}h."
                )
                agregar_problema(
                    "ADVERTENCIA",
                    "DOCENTE",
                    f"{p.nombre} supera horas de contrato ({round(aula_min / 60, 1)}h / {p.horas_contrato}h)",
                    f"Sus clases presenciales ({blq_solo_clases} bloques) exceden sus {p.horas_contrato} horas contratadas.",
                    "Revisa su contrato en Docentes o redistribuye alguna carga.",
                    "docentes",
                    p.id,
                )

            # Caso especial: Docente con 4 asignaturas de 8 bloques (32 blq) + otras cargas en Básica (38 slots, máx 2 blq/día por asignatura)
            cargas_8_blq = [c for c in cargas_titular if (c.bloques_totales or 0) >= 8]
            if len(cargas_8_blq) >= 4 and blq_solo_clases >= 33 and len(slots_validos_aula) <= 38:
                nombres_c = ", ".join(f"{c.curso.nombre} ({c.asignatura}: {c.bloques_totales} blq)" for c in cargas_8_blq)
                errores_criticos.append(
                    f"• Docente {p.nombre}: Tiene {len(cargas_8_blq)} cursos con 8 bloques cada uno ({nombres_c}) más otras asignaturas ({blq_solo_clases} bloques en total dentro de una jornada de 38 bloques de Básica). Con la regla de máximo 2 bloques diarios por asignatura, satura los bloques de Lunes a Viernes. -> Solución: Baja de 8 a 7 bloques en esos cursos."
                )
                agregar_problema(
                    "ERROR",
                    "DOCENTE",
                    f"Saturación semanal en {p.nombre}",
                    f"Acumula {len(cargas_8_blq)} cursos de 8+ bloques ({blq_solo_clases} blq en {len(slots_validos_aula)} slots).",
                    "Reduce de 8 a 7 bloques en algunos de esos cursos o reparte una carga.",
                    "cargas",
                    p.id,
                )

        # 4. Revisar bloques fijados con candado (bloque_fijo=True) para evitar topes imposibles
        bloques_fijos = (
            self.db.query(HorarioGenerado)
            .filter(HorarioGenerado.bloque_fijo == True)
            .all()
        )
        fijos_por_curso_slot: Dict[Tuple[int, str, str], HorarioGenerado] = {}
        fijos_por_prof_slot: Dict[Tuple[int, str, str], HorarioGenerado] = {}
        fijos_conteo_reg: Dict[int, int] = defaultdict(int)
        fijos_conteo_co: Dict[int, int] = defaultdict(int)
        fijos_banda_slots: Dict[int, set] = defaultdict(set)

        for bf in bloques_fijos:
            if bf.tipo_actividad == "CLASE_REGULAR" and bf.carga_academica_id:
                fijos_conteo_reg[bf.carga_academica_id] += 1
            elif bf.tipo_actividad == "CO_DOCENCIA" and bf.carga_academica_id:
                fijos_conteo_co[bf.carga_academica_id] += 1
            elif bf.tipo_actividad == "ELECTIVO" and bf.banda_electiva_id:
                fijos_banda_slots[bf.banda_electiva_id].add((bf.dia, bf.bloque))

            if bf.curso_id and bf.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA"):
                k_cur = (bf.curso_id, bf.dia, bf.bloque)
                if k_cur in fijos_por_curso_slot:
                    c_nom = cursos_dict_diag[bf.curso_id].nombre if bf.curso_id in cursos_dict_diag else f"Curso {bf.curso_id}"
                    errores_criticos.append(
                        f"• Bloques con candado en choque ({c_nom}): Hay dos clases fijadas en {bf.dia} {bf.bloque}. -> Solución: Quita el candado a una de ellas."
                    )
                    agregar_problema(
                        "ERROR",
                        "BLOQUE_FIJO",
                        f"Dos clases fijadas en {c_nom} ({bf.dia} {bf.bloque.split('(')[0].strip()})",
                        f"'{fijos_por_curso_slot[k_cur].titulo}' y '{bf.titulo}' tienen candado en el mismo horario.",
                        "Quita el candado a uno de los dos bloques en la grilla.",
                        "horarios",
                        bf.id,
                    )
                else:
                    fijos_por_curso_slot[k_cur] = bf

            for pid_check in [bf.profesor_id, bf.profesor_pie_id]:
                if not pid_check:
                    continue
                k_prof = (pid_check, bf.dia, bf.bloque)
                if k_prof in fijos_por_prof_slot and fijos_por_prof_slot[k_prof].id != bf.id:
                    # Dos electivos de la misma banda con distintos profesores no chocan; mismo profesor sí
                    p_nom = profs_dict_diag[pid_check].nombre if pid_check in profs_dict_diag else f"Docente {pid_check}"
                    errores_criticos.append(
                        f"• Bloques con candado en choque ({p_nom}): Tiene dos actividades fijadas en {bf.dia} {bf.bloque}. -> Solución: Quita el candado a una de ellas."
                    )
                    agregar_problema(
                        "ERROR",
                        "BLOQUE_FIJO",
                        f"Choque de candados para {p_nom}",
                        f"Tiene '{fijos_por_prof_slot[k_prof].titulo}' y '{bf.titulo}' fijados en {bf.dia} {bf.bloque.split('(')[0].strip()}.",
                        "Destraba uno de los bloques con candado en la grilla.",
                        "horarios",
                        bf.id,
                    )
                else:
                    fijos_por_prof_slot[k_prof] = bf

                # Verificar si el bloque fijado cae en bloques_no_disponibles del docente
                prof_obj = profs_dict_diag.get(pid_check)
                if prof_obj and getattr(prof_obj, "bloques_no_disponibles", None):
                    for item in prof_obj.bloques_no_disponibles.split(","):
                        if "|" in item:
                            d_exc, b_exc = item.split("|", 1)
                            d_exc, b_exc = d_exc.strip(), b_exc.strip()
                            if bf.dia == d_exc and (
                                bf.bloque.startswith(b_exc + " ")
                                or bf.bloque.startswith(b_exc + "(")
                                or bf.bloque.split("(")[0].strip() == b_exc
                            ):
                                errores_criticos.append(
                                    f"• Bloque fijado en horario bloqueado ({prof_obj.nombre}): '{bf.titulo}' tiene candado en {bf.dia} {b_exc}, pero el docente marcó ese bloque como no disponible. -> Solución: Quita el candado o habilita su disponibilidad."
                                )
                                agregar_problema(
                                    "ERROR",
                                    "BLOQUE_FIJO",
                                    f"Candado choca con bloqueo de {prof_obj.nombre}",
                                    f"'{bf.titulo}' está fijado en {bf.dia} {b_exc}, horario marcado como no disponible.",
                                    "Quita el candado en la grilla o libera ese bloque en Docentes.",
                                    "horarios",
                                    bf.id,
                                )

        for c_id, cnt in fijos_conteo_reg.items():
            c_obj = cargas_dict_diag.get(c_id)
            if c_obj:
                solos = (c_obj.bloques_totales or c_obj.bloques_requeridos or 4) - min(c_obj.bloques_co_docencia or 0, c_obj.bloques_totales or 4)
                if cnt > solos:
                    errores_criticos.append(
                        f"• Bloques fijados exceden la carga '{c_obj.asignatura}': Hay {cnt} bloques regulares con candado pero la carga solo tiene {solos}. -> Solución: Quita el candado sobrante."
                    )
                    agregar_problema(
                        "ERROR",
                        "BLOQUE_FIJO",
                        f"Exceso de bloques con candado en {c_obj.asignatura}",
                        f"Hay {cnt} bloques fijados, pero la carga requiere solo {solos}.",
                        "Quita el candado a los bloques sobrantes o presiona 'Desfijar todos'.",
                        "horarios",
                        c_id,
                    )

        return {
            "factible_preliminar": len(errores_criticos) == 0,
            "total_errores": len(errores_criticos),
            "total_advertencias": len(advertencias),
            "bloques_fijos_count": len(bloques_fijos),
            "errores_criticos": errores_criticos,
            "advertencias": advertencias,
            "problemas": problemas,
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

        # 3. Revisar asignaturas individuales que superen el máximo pedagógico de 10 bloques semanales
        for c in cargas:
            if (c.bloques_totales or 0) > 10:
                ant = c.bloques_totales
                c.bloques_totales = 8
                nom_curso = c.curso.nombre if c.curso else "curso"
                cambios.append(
                    f"Asignatura '{c.asignatura}' en {nom_curso}: Se redujo de {ant} a 8 bloques para respetar el tope pedagógico de 10 bloques semanales."
                )

        if cambios:
            self.db.commit()
        return cambios

    def compactar_ventanas_profesor(
        self,
        profesor_id: int,
        prof_obj: Optional[Profesor] = None,
        horarios_prof_preloaded: Optional[List[HorarioGenerado]] = None,
        auto_commit: bool = True,
    ) -> Dict[str, Any]:
        """
        Ajusta y compacta individualmente el horario de un docente cerrando sus ventanas
        internas mediante reubicación inteligente de sus horas no lectivas (Ley 20.903, Trabajo Pedagógico
        y Atención de Apoderados) hacia los huecos vacíos de su jornada, asegurando que no se abran
        nuevas ventanas en el proceso.
        """
        prof = prof_obj if prof_obj is not None else self.db.query(Profesor).filter(Profesor.id == profesor_id).first()
        if not prof:
            return {"status": "ERROR", "message": "Docente no encontrado.", "ventanas_cerradas": 0}

        horarios_prof = (
            horarios_prof_preloaded
            if horarios_prof_preloaded is not None
            else self.db.query(HorarioGenerado).filter(
                (HorarioGenerado.profesor_id == profesor_id) | (HorarioGenerado.profesor_pie_id == profesor_id)
            ).all()
        )

        ocupados = {(h.dia, h.bloque) for h in horarios_prof}

        ventanas: List[Tuple[str, str]] = []
        for d in self.dias:
            acts = [h for h in horarios_prof if h.dia == d and h.bloque in BLOQUES_DIURNOS]
            if not acts:
                continue
            idxs = [BLOQUES_DIURNOS.index(h.bloque) for h in acts]
            for i in range(min(idxs), max(idxs)):
                if i not in idxs:
                    if d == "Martes" and i == 9:
                        continue  # Pausa institucional antes del Consejo
                    ventanas.append((d, BLOQUES_DIURNOS[i]))

            # Si es Martes y asiste al Consejo de Profesores (16:30 - 18:30)
            # Cualquier bloque libre entre el fin de sus clases diurnas y el Bloque 9 (16:10) es una espera antes del Consejo
            tiene_consejo_martes = any(h.dia == "Martes" and h.bloque == BLOQUE_CONSEJO_PROFESORES for h in horarios_prof)
            if d == "Martes" and tiene_consejo_martes and max(idxs) < 8:
                for i in range(max(idxs) + 1, 9):
                    ventanas.append((d, BLOQUES_DIURNOS[i]))

        if not ventanas:
            return {
                "status": "SUCCESS",
                "message": f"El docente {prof.nombre} no presenta ventanas en su horario.",
                "ventanas_cerradas": 0,
            }

        # Actividades no lectivas de este profesor que pueden reubicarse (respetando bloques con candado)
        movibles = [
            h for h in horarios_prof
            if h.profesor_id == profesor_id
            and h.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS")
            and not getattr(h, "bloque_fijo", False)
        ]

        bloques_excluidos = set()
        if getattr(prof, "bloques_no_disponibles", None):
            for item in prof.bloques_no_disponibles.split(","):
                if "|" in item:
                    d_exc, b_exc = item.split("|", 1)
                    bloques_excluidos.add((d_exc.strip(), b_exc.strip()))

        cerradas = 0
        cambios = []

        for d_v, b_v in ventanas:
            if (d_v, b_v) in ocupados:
                continue
            if any(d_v == d_exc and (b_v.startswith(b_exc + " ") or b_v.startswith(b_exc + "(") or b_v.split("(")[0].strip() == b_exc) for (d_exc, b_exc) in bloques_excluidos):
                continue

            idx_v = BLOQUES_DIURNOS.index(b_v)

            # Buscar el mejor candidato no lectivo que no genere nuevos huecos
            candidatos_evaluados = []
            for h in movibles:
                if (h.dia, h.bloque) == (d_v, b_v):
                    continue
                if h.bloque not in BLOQUES_DIURNOS:
                    continue

                idx_orig = BLOQUES_DIURNOS.index(h.bloque)

                if h.dia != d_v:
                    # En otro día: comprobar si al quitar h queda 100% continuo o libre
                    restantes = [
                        BLOQUES_DIURNOS.index(x.bloque)
                        for x in horarios_prof
                        if x.dia == h.dia and x.bloque in BLOQUES_DIURNOS and x != h
                    ]
                    if not restantes:
                        score = 100  # Día queda libre
                    elif max(restantes) - min(restantes) + 1 == len(restantes):
                        score = 80   # Día queda continuo sin ventanas
                    else:
                        score = -10  # Crearía nuevo hueco en el día de origen
                else:
                    # Mismo día: mover desde un extremo (por ejemplo Bloque 8 o 9) para cerrar un hueco interno anterior
                    restantes = [
                        BLOQUES_DIURNOS.index(x.bloque)
                        for x in horarios_prof
                        if x.dia == d_v and x.bloque in BLOQUES_DIURNOS and x != h
                    ]
                    if restantes and (idx_orig == max(restantes) + 1 or idx_orig >= max(restantes) or idx_orig <= min(restantes)):
                        score = 70
                    else:
                        score = -10

                if score > 0:
                    candidatos_evaluados.append((score, h))

            candidatos_evaluados.sort(key=lambda x: x[0], reverse=True)

            if candidatos_evaluados:
                _, candidato = candidatos_evaluados[0]
                ant_dia, ant_bloque = candidato.dia, candidato.bloque
                candidato.dia = d_v
                candidato.bloque = b_v
                ocupados.discard((ant_dia, ant_bloque))
                ocupados.add((d_v, b_v))
                movibles.remove(candidato)
                cerradas += 1
                cambios.append(f"Se movió '{candidato.titulo}' de {ant_dia} {ant_bloque.split('(')[0].strip()} a {d_v} {b_v.split('(')[0].strip()}")

        if cerradas > 0 and auto_commit:
            self.db.commit()

        return {
            "status": "SUCCESS",
            "message": f"Se cerraron exitosamente {cerradas} ventana(s) en el horario de {prof.nombre}." if cerradas > 0 else f"No fue posible cerrar ventanas adicionales sin afectar otros bloques de {prof.nombre}.",
            "ventanas_cerradas": cerradas,
            "cambios": cambios,
        }

    def compactar_ventanas_todos(
        self,
        profesores_preloaded: Optional[List[Profesor]] = None,
        horarios_preloaded: Optional[List[HorarioGenerado]] = None,
        auto_commit: bool = True,
    ) -> Dict[str, Any]:
        """
        Ajusta y compacta las ventanas de todos los docentes del colegio en memoria
        con 1 solo commit al final (elimina >150 viajes SQL a Supabase).
        """
        profesores = profesores_preloaded if profesores_preloaded is not None else self.db.query(Profesor).all()
        todos_horarios = horarios_preloaded if horarios_preloaded is not None else self.db.query(HorarioGenerado).all()
        por_prof: Dict[int, List[HorarioGenerado]] = defaultdict(list)
        for h in todos_horarios:
            if h.profesor_id:
                por_prof[h.profesor_id].append(h)
            if h.profesor_pie_id and h.profesor_pie_id != h.profesor_id:
                por_prof[h.profesor_pie_id].append(h)

        total_cerradas = 0
        detalles = []
        for _ in range(2):  # 2 pasadas iterativas de compactación inteligente
            for p in profesores:
                res = self.compactar_ventanas_profesor(
                    p.id,
                    prof_obj=p,
                    horarios_prof_preloaded=por_prof.get(p.id, []),
                    auto_commit=False,
                )
                c = res.get("ventanas_cerradas", 0)
                if c > 0:
                    total_cerradas += c
                    detalles.append({
                        "profesor_id": p.id,
                        "profesor_nombre": p.nombre,
                        "ventanas_cerradas": c,
                        "cambios": res.get("cambios", []),
                    })
        if total_cerradas > 0 and auto_commit:
            self.db.commit()
        return {
            "status": "SUCCESS",
            "message": f"Se cerraron {total_cerradas} ventanas en total en la planta docente.",
            "total_ventanas_cerradas": total_cerradas,
            "docentes_ajustados": len(detalles),
            "detalles": detalles,
        }

    def consolidar_dias_libres_docente(
        self,
        profesor_id: int,
        prof_obj: Optional[Profesor] = None,
        horarios_prof_preloaded: Optional[List[HorarioGenerado]] = None,
        auto_commit: bool = True,
    ) -> Dict[str, Any]:
        """
        Detecta si el docente tiene días 'cortos' o aislados donde SOLO tiene horas no lectivas
        (Ley 20.903, Trabajo Pedagógico, Atención de Apoderados) sin clases de aula,
        y reubica esos bloques hacia sus días con clases activas (de forma continua y sin abrir ventanas),
        liberando el día completo para otorgarle el día libre y mitigar ausentismo.
        """
        prof = prof_obj if prof_obj is not None else self.db.query(Profesor).filter(Profesor.id == profesor_id).first()
        if not prof:
            return {"status": "ERROR", "message": "Docente no encontrado.", "dias_liberados": 0}

        horarios_prof = (
            horarios_prof_preloaded
            if horarios_prof_preloaded is not None
            else self.db.query(HorarioGenerado).filter(
                (HorarioGenerado.profesor_id == profesor_id) | (HorarioGenerado.profesor_pie_id == profesor_id)
            ).all()
        )

        bloques_excluidos = set()
        if getattr(prof, "bloques_no_disponibles", None):
            for item in prof.bloques_no_disponibles.split(","):
                if "|" in item:
                    d_exc, b_exc = item.split("|", 1)
                    bloques_excluidos.add((d_exc.strip(), b_exc.strip()))

        dias_ocupados = defaultdict(list)
        for h in horarios_prof:
            dias_ocupados[h.dia].append(h)

        cambios = []
        dias_liberados = 0
        actividades_aula = {"CLASE_REGULAR", "CO_DOCENCIA", "ELECTIVO", "AULA_RECURSOS", "TRABAJO_COLABORATIVO"}

        for dia_origen in self.dias:
            blqs_dia = dias_ocupados[dia_origen]
            if not blqs_dia:
                continue

            # Si el día tiene clases con alumnos o tiene más de 3 bloques, es una jornada regular
            tiene_aula = any(b.tipo_actividad in actividades_aula for b in blqs_dia)
            if tiene_aula or len(blqs_dia) > 3:
                continue

            # Todos los bloques de este día son reubicables (horas no lectivas sin candado)
            reubicables = [
                b for b in blqs_dia
                if b.profesor_id == profesor_id
                and b.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS")
                and not getattr(b, "bloque_fijo", False)
            ]
            if len(reubicables) != len(blqs_dia):
                continue

            # Intentar reubicar TODOS los bloques de dia_origen a otros días donde ya imparte clases
            dias_destino_candidatos = [
                d for d in self.dias
                if d != dia_origen and len(dias_ocupados[d]) > 0
            ]
            dias_destino_candidatos.sort(key=lambda d: len(dias_ocupados[d]), reverse=True)

            bloques_movidos_exitosamente = []
            for b_mov in list(reubicables):
                movido = False
                for dia_dest in dias_destino_candidatos:
                    if movido:
                        break
                    blqs_dest = dias_ocupados[dia_dest]
                    idxs_dest = [
                        BLOQUES_DIURNOS.index(x.bloque)
                        for x in blqs_dest
                        if x.bloque in BLOQUES_DIURNOS
                    ]
                    if not idxs_dest:
                        continue

                    # Candidatos en dia_dest:
                    min_i, max_i = min(idxs_dest), max(idxs_dest)
                    slots_candidatos = []
                    # 1. Ventana interna
                    for i in range(min_i, max_i + 1):
                        if i not in idxs_dest:
                            slots_candidatos.append((i, 100))

                    # 2. Inmediatamente adyacente
                    if max_i + 1 < len(BLOQUES_DIURNOS):
                        if not (dia_dest == "Viernes" and max_i + 1 >= 6):
                            slots_candidatos.append((max_i + 1, 80))
                    if min_i - 1 >= 0:
                        slots_candidatos.append((min_i - 1, 70))

                    slots_candidatos.sort(key=lambda x: x[1], reverse=True)

                    for idx_c, _ in slots_candidatos:
                        b_cand_nom = BLOQUES_DIURNOS[idx_c]
                        if any(x.dia == dia_dest and x.bloque == b_cand_nom for x in horarios_prof):
                            continue
                        if any(dia_dest == d_exc and (b_cand_nom.startswith(b_exc + " ") or b_cand_nom.startswith(b_exc + "(") or b_cand_nom.split("(")[0].strip() == b_exc) for (d_exc, b_exc) in bloques_excluidos):
                            continue

                        ant_dia, ant_blq = b_mov.dia, b_mov.bloque
                        b_mov.dia = dia_dest
                        b_mov.bloque = b_cand_nom
                        dias_ocupados[dia_origen].remove(b_mov)
                        dias_ocupados[dia_dest].append(b_mov)
                        bloques_movidos_exitosamente.append(b_mov)
                        cambios.append(f"Se consolidó '{b_mov.titulo}' de {ant_dia} {ant_blq.split('(')[0].strip()} a {dia_dest} {b_cand_nom.split('(')[0].strip()}")
                        movido = True
                        break

            if len(bloques_movidos_exitosamente) == len(reubicables) and len(reubicables) > 0:
                dias_liberados += 1
                cambios.append(f"Día {dia_origen} de {prof.nombre} liberado completamente (Día Libre).")

        # PASO 2: Elevación de jornadas cortas (días que tienen 1, 2 o 3 bloques)
        # Si el docente tiene un día con baja carga aislada (1-3 bloques) y tiene horas no lectivas
        # en otros días con alta carga (>= 5 bloques), transferir horas no lectivas contiguas hacia
        # el día corto para elevarlo a 4+ bloques continuos y compactos.
        dias_cortos = [d for d in self.dias if 1 <= len(dias_ocupados[d]) < 4]
        for dia_corto in dias_cortos:
            while 1 <= len(dias_ocupados[dia_corto]) < 4:
                dia_donante = None
                blq_donante = None
                for d_don in sorted(self.dias, key=lambda d: len(dias_ocupados[d]), reverse=True):
                    if d_don == dia_corto or len(dias_ocupados[d_don]) < 5:
                        continue

                    idxs_don = sorted([BLOQUES_DIURNOS.index(b.bloque) for b in dias_ocupados[d_don] if b.bloque in BLOQUES_DIURNOS])
                    if not idxs_don:
                        continue
                    min_don, max_don = min(idxs_don), max(idxs_don)

                    no_lects_don = [
                        b for b in dias_ocupados[d_don]
                        if b.profesor_id == profesor_id and b.tipo_actividad in ("LEY_20903", "TRABAJO_PEDAGOGICO", "ATENCION_APODERADOS")
                        and b.bloque in BLOQUES_DIURNOS
                    ]
                    if not no_lects_don:
                        continue

                    candidato = None
                    for b in no_lects_don:
                        idx_b = BLOQUES_DIURNOS.index(b.bloque)
                        if idx_b == max_don or idx_b == min_don:
                            candidato = b
                            break
                    if not candidato:
                        candidato = no_lects_don[0]

                    if candidato:
                        dia_donante = d_don
                        blq_donante = candidato
                        break

                if not dia_donante or not blq_donante:
                    break

                idxs_corto = [BLOQUES_DIURNOS.index(x.bloque) for x in dias_ocupados[dia_corto] if x.bloque in BLOQUES_DIURNOS]
                if not idxs_corto:
                    break
                min_c, max_c = min(idxs_corto), max(idxs_corto)
                cand_slots_corto = []
                for i in range(min_c, max_c + 1):
                    if i not in idxs_corto:
                        cand_slots_corto.append(i)
                if max_c + 1 < len(BLOQUES_DIURNOS):
                    if not (dia_corto == "Viernes" and max_c + 1 >= 6):
                        cand_slots_corto.append(max_c + 1)
                if min_c - 1 >= 0:
                    cand_slots_corto.append(min_c - 1)

                slot_elegido = None
                for idx_s in cand_slots_corto:
                    b_nom = BLOQUES_DIURNOS[idx_s]
                    if any(x.dia == dia_corto and x.bloque == b_nom for x in horarios_prof):
                        continue
                    if any(dia_corto == d_exc and (b_nom.startswith(b_exc + " ") or b_nom.startswith(b_exc + "(") or b_nom.split("(")[0].strip() == b_exc) for (d_exc, b_exc) in bloques_excluidos):
                        continue
                    slot_elegido = b_nom
                    break

                if not slot_elegido:
                    break

                ant_dia, ant_blq = blq_donante.dia, blq_donante.bloque
                blq_donante.dia = dia_corto
                blq_donante.bloque = slot_elegido
                dias_ocupados[dia_donante].remove(blq_donante)
                dias_ocupados[dia_corto].append(blq_donante)
                cambios.append(f"Se transfirió '{blq_donante.titulo}' de {ant_dia} a {dia_corto} {slot_elegido.split('(')[0].strip()} para consolidar jornada de 4+ bloques.")

        if cambios and auto_commit:
            self.db.commit()

        return {
            "status": "SUCCESS",
            "profesor_id": prof.id,
            "profesor_nombre": prof.nombre,
            "dias_liberados": dias_liberados,
            "cambios": cambios,
        }

    def consolidar_dias_libres_todos(
        self,
        profesores_preloaded: Optional[List[Profesor]] = None,
        horarios_preloaded: Optional[List[HorarioGenerado]] = None,
        auto_commit: bool = True,
    ) -> Dict[str, Any]:
        """
        Consolida horas no lectivas para toda la planta docente en memoria con 1 solo commit al final.
        """
        profesores = profesores_preloaded if profesores_preloaded is not None else self.db.query(Profesor).all()
        todos_horarios = horarios_preloaded if horarios_preloaded is not None else self.db.query(HorarioGenerado).all()
        por_prof: Dict[int, List[HorarioGenerado]] = defaultdict(list)
        for h in todos_horarios:
            if h.profesor_id:
                por_prof[h.profesor_id].append(h)
            if h.profesor_pie_id and h.profesor_pie_id != h.profesor_id:
                por_prof[h.profesor_pie_id].append(h)

        total_liberados = 0
        todos_cambios = []
        for _ in range(2):
            for p in profesores:
                res = self.consolidar_dias_libres_docente(
                    p.id,
                    prof_obj=p,
                    horarios_prof_preloaded=por_prof.get(p.id, []),
                    auto_commit=False,
                )
                dl = res.get("dias_liberados", 0)
                if dl > 0:
                    total_liberados += dl
                if res.get("cambios"):
                    todos_cambios.extend(res["cambios"])
        if todos_cambios and auto_commit:
            self.db.commit()
        return {
            "status": "SUCCESS",
            "message": f"Se liberaron {total_liberados} día(s) para los docentes al consolidar horas no lectivas.",
            "total_dias_liberados": total_liberados,
            "cambios": todos_cambios,
        }

    def completar_cargas_jec_automaticas(self) -> List[str]:
        """
        Completa las cargas académicas faltantes de cada curso hasta alcanzar su capacidad
        semanal máxima oficial (38 bloques Básica, 42 bloques Media, 30 bloques Kínder / 1°-2°,
        20 bloques Pre-Kínder) para asegurar que ningún estudiante tenga bloques libres
        antes de su hora oficial de salida.
        """
        cursos = self.db.query(Curso).filter(Curso.nivel.in_(["Basica", "Media", "Parvularia"])).all()
        bandas = self.db.query(BandaElectiva).options(joinedload(BandaElectiva.cursos)).all()
        profesores = {p.id: p for p in self.db.query(Profesor).all()}

        # Nombres sugeridos de taller JEC por curso (los docentes se resuelven SIEMPRE dinámicamente
        # desde los profesores existentes en la BD para evitar errores ForeignKeyViolation si se elimina alguno)
        taller_nombre_map = {
            "Pre-Kínder": "Taller de Juego y Psicomotricidad Infantil",
            "NT1 Pre-Kínder": "Taller de Juego y Psicomotricidad Infantil",
            "Kínder": "Taller de Autonomía y Hábitos Infantiles",
            "NT2 Kínder": "Taller de Autonomía y Hábitos Infantiles",
            "4° Básico": "Taller JEC: Refuerzo Pedagógico y Acompañamiento",
            "5° Básico": "Taller JEC: Refuerzo Pedagógico",
            "6° Básico": "Taller JEC: Refuerzo y Nivelación de Aprendizajes",
            "7° Básico": "Taller JEC: Refuerzo y Acompañamiento Escolar",
            "8° Básico": "Taller JEC: Preparación Enseñanza Media",
            "1° Medio": "Taller JEC: Orientación Vocacional y Refuerzo",
        }

        def _resolver_docente_titular_curso(cargas_del_curso: List[CargaAcademica]) -> Optional[int]:
            """Elige el docente existente con más bloques asignados en el curso (usualmente el Profesor Jefe)."""
            conteo: Dict[int, int] = defaultdict(int)
            for cg in cargas_del_curso:
                pid_c = cg.profesor_regular_id
                if pid_c and pid_c in profesores:
                    conteo[pid_c] += int(cg.bloques_totales or 1)
            if not conteo:
                return None
            return max(conteo.items(), key=lambda kv: kv[1])[0]

        cambios = []
        for c in cursos:
            # 3° y 4° Medio se rigen estrictamente por el Plan Común y los Electivos oficiales MINEDUC; nunca deben recibir talleres JEC
            if c.nombre in ("3° Medio", "4° Medio"):
                continue

            cap_semanal = sum(len(self.get_bloques_curso_dia(c, d)) for d in self.dias)
            cargas_c = self.db.query(CargaAcademica).filter(CargaAcademica.curso_id == c.id).all()
            bnds_c = [b for b in bandas if any(k.id == c.id for k in b.cursos)]
            tot = sum(cg.bloques_totales or 4 for cg in cargas_c) + sum(self._bloques_reales_banda(b) for b in bnds_c)
            faltan = cap_semanal - tot
            if faltan <= 0:
                continue

            pid_principal = _resolver_docente_titular_curso(cargas_c)
            if not pid_principal:
                # Si el curso aún no tiene ningún docente existente asignado, omitir sin romper llaves foráneas
                continue

            p_obj = profesores.get(pid_principal)
            p_nom = p_obj.nombre.split("(")[0].strip() if p_obj else "Docente Titular"

            if c.nombre in ("Pre-Kínder", "NT1 Pre-Kínder"):
                blq_taller = min(faltan, 4)
                self.db.add(
                    CargaAcademica(
                        curso_id=c.id,
                        profesor_regular_id=pid_principal,
                        asignatura="Taller de Juego y Psicomotricidad Infantil",
                        bloques_totales=blq_taller,
                        bloques_co_docencia=0,
                        bloques_aula_recursos=0,
                    )
                )
                resto = faltan - blq_taller
                if resto > 0:
                    self.db.add(
                        CargaAcademica(
                            curso_id=c.id,
                            profesor_regular_id=pid_principal,
                            asignatura="Taller de Estimulación Psicomotriz",
                            bloques_totales=resto,
                            bloques_co_docencia=0,
                            bloques_aula_recursos=0,
                        )
                    )
                cambios.append(f"{c.nombre}: +{faltan} blq talleres Parvularia ({p_nom})")
            else:
                asig = taller_nombre_map.get(c.nombre, f"Taller JEC: Refuerzo y Acompañamiento ({c.nombre})")
                if faltan > 10:
                    b1 = 8
                    b2 = faltan - 8
                    self.db.add(
                        CargaAcademica(
                            curso_id=c.id,
                            profesor_regular_id=pid_principal,
                            asignatura=asig,
                            bloques_totales=b1,
                            bloques_co_docencia=0,
                            bloques_aula_recursos=0,
                        )
                    )
                    self.db.add(
                        CargaAcademica(
                            curso_id=c.id,
                            profesor_regular_id=pid_principal,
                            asignatura=f"{asig} II",
                            bloques_totales=b2,
                            bloques_co_docencia=0,
                            bloques_aula_recursos=0,
                        )
                    )
                else:
                    self.db.add(
                        CargaAcademica(
                            curso_id=c.id,
                            profesor_regular_id=pid_principal,
                            asignatura=asig,
                            bloques_totales=faltan,
                            bloques_co_docencia=0,
                            bloques_aula_recursos=0,
                        )
                    )
                cambios.append(f"{c.nombre}: +{faltan} blq {asig} ({p_nom})")

        if cambios:
            self.db.commit()
        return cambios

    def resolver_y_guardar(self, max_time_seconds: int = 35, auto_completar_jec: bool = True) -> Dict[str, Any]:
        # 0. Si auto_completar_jec=True, rellenar cualquier déficit de horas en cursos para evitar bloques vacíos
        cambios_jec = []
        if auto_completar_jec:
            cambios_jec = self.completar_cargas_jec_automaticas()

        # 0.1 Ejecutar diagnóstico preliminar para informar con exactitud cualquier error matemático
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

        # 2. Inicializar Modelo CP-SAT (Fase 1: Núcleo Duro de Aula)
        model = cp_model.CpModel()

        # Diccionarios de variables de decisión
        X_reg: Dict[Tuple[int, str, str], cp_model.IntVar] = {}
        X_co: Dict[Tuple[int, str, str], cp_model.IntVar] = {}

        # Bandas de Electivos (3° y 4° Medio)
        Z_banda: Dict[Tuple[int, str, str], cp_model.IntVar] = {}

        # --- A. Variables para Cargas Académicas Regulares y Co-docencia ---
        for c in cargas:
            bloques_totales = c.bloques_totales or c.bloques_requeridos or 4
            co_doc = min(c.bloques_co_docencia or 0, bloques_totales)

            for d in self.dias:
                bloques_curso_dia = self.get_bloques_curso_dia(c.curso, d)
                for b in bloques_curso_dia:
                    if bloques_totales - co_doc > 0:
                        X_reg[(c.id, d, b)] = model.NewBoolVar(f"x_reg_c{c.id}_{d}_{b}")
                    if co_doc > 0 and c.profesor_pie_id:
                        X_co[(c.id, d, b)] = model.NewBoolVar(f"x_co_c{c.id}_{d}_{b}")

        # --- B. Variables para Bandas de Electivos (3° y 4° Medio Diurno + EPJA Vespertino) ---
        for bnd in bandas_electivas:
            if self._es_banda_epja(bnd):
                for d in self.dias:
                    for b in self.get_bloques_curso_dia(bnd.cursos[0], d):
                        Z_banda[(bnd.id, d, b)] = model.NewBoolVar(f"z_banda{bnd.id}_{d}_{b}")
            else:
                for d in self.dias:
                    for b in self.bloques_diurnos:
                        Z_banda[(bnd.id, d, b)] = model.NewBoolVar(f"z_banda{bnd.id}_{d}_{b}")

        # --- C. Respetar Bloques Fijados con Candado (bloque_fijo=True) ---
        bloques_fijos_previos = (
            self.db.query(HorarioGenerado)
            .filter(HorarioGenerado.bloque_fijo == True)
            .all()
        )
        fijos_reg = set()
        fijos_co = set()
        fijos_banda = set()
        for bf in bloques_fijos_previos:
            if bf.tipo_actividad == "CLASE_REGULAR" and bf.carga_academica_id:
                key = (bf.carga_academica_id, bf.dia, bf.bloque)
                if key in X_reg:
                    model.Add(X_reg[key] == 1)
                    fijos_reg.add(key)
            elif bf.tipo_actividad == "CO_DOCENCIA" and bf.carga_academica_id:
                key = (bf.carga_academica_id, bf.dia, bf.bloque)
                if key in X_co:
                    model.Add(X_co[key] == 1)
                    fijos_co.add(key)
            elif bf.tipo_actividad == "ELECTIVO" and bf.banda_electiva_id:
                key = (bf.banda_electiva_id, bf.dia, bf.bloque)
                if key in Z_banda:
                    model.Add(Z_banda[key] == 1)
                    fijos_banda.add(key)

        # =====================================================================
        # RESTRICCIONES DE CANTIDADES DE BLOQUES (Hard Constraints)
        # =====================================================================

        # 1. Cargas Regulares
        for c in cargas:
            bloques_totales = c.bloques_totales or c.bloques_requeridos or 4
            co_doc = min(c.bloques_co_docencia or 0, bloques_totales)
            solos = bloques_totales - co_doc

            if solos > 0:
                model.Add(
                    sum(X_reg[(c.id, d, b)] for d in self.dias for b in self.get_bloques_curso_dia(c.curso, d)) == solos
                )
            if co_doc > 0 and c.profesor_pie_id:
                model.Add(
                    sum(X_co[(c.id, d, b)] for d in self.dias for b in self.get_bloques_curso_dia(c.curso, d)) == co_doc
                )

        # 2. Bandas Electivas (3° y 4° Medio) - BLOQUES CONTINUOS DE 2 O 3 BLOQUES POR DÍA
        # Soporta distribución en sesiones de 2 bloques (ej: 6 blq en 3 días) o de 3 bloques seguidos (ej: 6 blq en 2 días 13:55-16:10)
        pares_consecutivos_base = [
            ("Bloque 1 (08:00 - 08:45)", "Bloque 2 (08:45 - 09:30)"),
            ("Bloque 3 (09:50 - 10:35)", "Bloque 4 (10:35 - 11:20)"),
            ("Bloque 5 (11:40 - 12:25)", "Bloque 6 (12:25 - 13:10)"),
            ("Bloque 7 (13:55 - 14:40)", "Bloque 8 (14:40 - 15:25)"),
            ("Bloque 8 (14:40 - 15:25)", "Bloque 9 (15:25 - 16:10)"),
        ]
        triples_consecutivos_base = [
            ("Bloque 1 (08:00 - 08:45)", "Bloque 2 (08:45 - 09:30)", "Bloque 3 (09:50 - 10:35)"),
            ("Bloque 2 (08:45 - 09:30)", "Bloque 3 (09:50 - 10:35)", "Bloque 4 (10:35 - 11:20)"),
            ("Bloque 3 (09:50 - 10:35)", "Bloque 4 (10:35 - 11:20)", "Bloque 5 (11:40 - 12:25)"),
            ("Bloque 4 (10:35 - 11:20)", "Bloque 5 (11:40 - 12:25)", "Bloque 6 (12:25 - 13:10)"),
            ("Bloque 7 (13:55 - 14:40)", "Bloque 8 (14:40 - 15:25)", "Bloque 9 (15:25 - 16:10)"),
        ]

        W_par_banda: Dict[Tuple[int, str, int], cp_model.IntVar] = {}
        W_triple_banda: Dict[Tuple[int, str, int], cp_model.IntVar] = {}

        for bnd in bandas_electivas:
            # --- Caso especial EPJA Vespertino: cada bloque vespertino dura 90 min (= 2 horas pedagógicas de 45 min) ---
            if self._es_banda_epja(bnd):
                slots_epja_necesarios = self._bloques_reales_banda(bnd)
                vars_epja_semana = []
                for d in self.dias:
                    slots_dia = [b for b in self.get_bloques_curso_dia(bnd.cursos[0], d) if (bnd.id, d, b) in Z_banda]
                    if slots_dia:
                        # Máximo 1 sesión electiva de 90 min por día para la banda EPJA
                        model.Add(sum(Z_banda[(bnd.id, d, b)] for b in slots_dia) <= 1)
                        vars_epja_semana.extend(Z_banda[(bnd.id, d, b)] for b in slots_dia)
                if vars_epja_semana:
                    model.Add(sum(vars_epja_semana) == slots_epja_necesarios)
                continue

            total_blq = bnd.bloques_semanales or 6
            blq_por_dia = getattr(bnd, "bloques_por_dia", 2) or 2

            if blq_por_dia == 3 and total_blq >= 3:
                resto = total_blq % 3
                if resto == 0:
                    triples_necesarios = total_blq // 3
                    pares_necesarios = 0
                elif resto == 2:
                    triples_necesarios = total_blq // 3
                    pares_necesarios = 1
                else:
                    # resto == 1 y total_blq >= 4 (ej: 4 = 2+2, 7 = 3+2+2, 10 = 3+3+2+2)
                    triples_necesarios = max(0, (total_blq // 3) - 1)
                    pares_necesarios = 2

                triples_banda_semana = []
                pares_banda_semana = []

                for d in self.dias:
                    bloques_permitidos_banda = BLOQUES_MANANA if d == "Viernes" else BLOQUES_COMPLETA
                    triples_validos_dia = [
                        (idx, t)
                        for idx, t in enumerate(triples_consecutivos_base)
                        if all(tb in bloques_permitidos_banda for tb in t)
                    ]
                    pares_validos_dia = [
                        (idx, p)
                        for idx, p in enumerate(pares_consecutivos_base)
                        if pares_necesarios > 0 and p[0] in bloques_permitidos_banda and p[1] in bloques_permitidos_banda
                    ]

                    triples_dia_vars = []
                    for t_idx, tup in triples_validos_dia:
                        v_tri = model.NewBoolVar(f"w_tri_bnd{bnd.id}_{d}_{t_idx}")
                        W_triple_banda[(bnd.id, d, t_idx)] = v_tri
                        triples_dia_vars.append((t_idx, tup, v_tri))
                        triples_banda_semana.append(v_tri)

                    pares_dia_vars = []
                    for p_idx, (b1, b2) in pares_validos_dia:
                        v_par = model.NewBoolVar(f"w_par_bnd{bnd.id}_{d}_{p_idx}")
                        W_par_banda[(bnd.id, d, p_idx)] = v_par
                        pares_dia_vars.append((p_idx, b1, b2, v_par))
                        pares_banda_semana.append(v_par)

                    # Máximo 1 sesión (triple o par) por día para esta banda
                    sesiones_dia = [v for _, _, v in triples_dia_vars] + [v for _, _, _, v in pares_dia_vars]
                    if sesiones_dia:
                        model.Add(sum(sesiones_dia) <= 1)

                    # Vinculación estricta: cada bloque activo Z_banda debe pertenecer a la sesión elegida
                    for b in self.bloques_diurnos:
                        vars_que_contienen_b = [v for _, tup, v in triples_dia_vars if b in tup] + [
                            v for _, b1, b2, v in pares_dia_vars if b in (b1, b2)
                        ]
                        if vars_que_contienen_b:
                            model.Add(Z_banda[(bnd.id, d, b)] == sum(vars_que_contienen_b))
                        else:
                            model.Add(Z_banda[(bnd.id, d, b)] == 0)

                model.Add(sum(triples_banda_semana) == triples_necesarios)
                if pares_necesarios > 0:
                    model.Add(sum(pares_banda_semana) == pares_necesarios)
            else:
                es_par = (total_blq % 2 == 0)
                pares_necesarios = total_blq // 2
                pares_banda_semana = []

                for d in self.dias:
                    bloques_permitidos_banda = BLOQUES_MANANA if d == "Viernes" else BLOQUES_COMPLETA
                    pares_validos_dia = [
                        (idx, p)
                        for idx, p in enumerate(pares_consecutivos_base)
                        if p[0] in bloques_permitidos_banda and p[1] in bloques_permitidos_banda
                    ]

                    pares_dia_vars = []
                    for p_idx, (b1, b2) in pares_validos_dia:
                        v_par = model.NewBoolVar(f"w_par_bnd{bnd.id}_{d}_{p_idx}")
                        W_par_banda[(bnd.id, d, p_idx)] = v_par
                        pares_dia_vars.append((p_idx, b1, b2, v_par))
                        pares_banda_semana.append(v_par)

                    # Máximo 1 sesión doble (par continuo) por día para esta banda
                    model.Add(sum(v for _, _, _, v in pares_dia_vars) <= 1)

                    if es_par:
                        # Vinculación estricta: cada bloque individual activo DEBE ser parte del par seleccionado
                        for b in self.bloques_diurnos:
                            vars_que_contienen_b = [v for _, b1, b2, v in pares_dia_vars if b in (b1, b2)]
                            if vars_que_contienen_b:
                                model.Add(Z_banda[(bnd.id, d, b)] == sum(vars_que_contienen_b))
                            else:
                                model.Add(Z_banda[(bnd.id, d, b)] == 0)
                    else:
                        model.Add(sum(Z_banda[(bnd.id, d, b)] for b in self.bloques_diurnos) <= 2)
                        for b in self.bloques_diurnos:
                            if b not in bloques_permitidos_banda:
                                model.Add(Z_banda[(bnd.id, d, b)] == 0)

                if es_par:
                    # La cantidad semanal de pares debe ser exactamente la requerida (ej: 3 pares = 6 bloques)
                    model.Add(sum(pares_banda_semana) == pares_necesarios)
                else:
                    model.Add(
                        sum(Z_banda[(bnd.id, d, b)] for d in self.dias for b in self.bloques_diurnos) == total_blq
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
                self._bloques_reales_banda(bnd) for bnd in bandas_del_curso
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
                    cap_semanal_curso = sum(len(self.get_bloques_curso_dia(curso, dia_x)) for dia_x in self.dias)
                    if total_bloques_curso >= cap_semanal_curso:
                        # Si el curso tiene carga completa, se exige el 100% de bloques llenos hasta la hora de salida oficial
                        model.Add(sum(ocupados_dia) == cap_dia)
                    else:
                        min_dia = min(max(1, cap_dia - 1), min_diario_base) if d == "Viernes" else min(cap_dia, min_diario_base)
                        max_dia = min(cap_dia, max_diario_base)
                        model.Add(sum(ocupados_dia) >= min_dia)
                        model.Add(sum(ocupados_dia) <= max_dia)

        # =====================================================================
        # RESTRICCIÓN UNIVERSAL DE NO SOLAPAMIENTO Y DISPONIBILIDAD DE DOCENTES (FASE 1)
        # Un profesor solo puede estar en 1 actividad de aula por bloque, respetando sus bloques no disponibles
        # =====================================================================
        actividades_docente_map: Dict[Tuple[int, str, str], List[cp_model.IntVar]] = {}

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

            # Un docente puede tener actividades en bloques EPJA si tiene jornada VESPERTINA,
            # dicta clases en un curso EPJA o participa en una Banda Electiva EPJA
            es_docente_epja = (
                jornada_prof == "VESPERTINA"
                or any(
                    c.curso and c.curso.nivel == "EPJA"
                    for c in cargas
                    if c.profesor_regular_id == p.id or c.profesor_pie_id == p.id
                )
                or any(
                    self._es_banda_epja(bnd)
                    for bnd in bandas_electivas
                    for it in bnd.items
                    if it.profesor_id == p.id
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
                    tiene_beneficio_epja = getattr(p, "beneficio_epja_ingreso_tardio", False) is True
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

                        # 2. Como educador/a PIE en co-docencia de aula (si no es el mismo titular)
                        if c.profesor_pie_id == p.id and c.profesor_regular_id != p.id:
                            if (c.id, d, b) in X_co:
                                actividades.append(X_co[(c.id, d, b)])

                    # 3. En materias electivas de Banda
                    for bnd_id, it in items_electivos_prof:
                        if (bnd_id, d, b) in Z_banda:
                            actividades.append(Z_banda[(bnd_id, d, b)])

                    if actividades:
                        actividades_docente_map[(p.id, d, b)] = actividades
                        if bloque_bloqueado:
                            model.Add(sum(actividades) == 0)
                        else:
                            model.Add(sum(actividades) <= 1)

        # =====================================================================
        # PREFERENCIAS Y CRITERIOS PEDAGÓGICOS (Función Objetivo)
        # =====================================================================
        recompensas = []
        penalizaciones = []

        # 0. Control de Espacios / Salas Compartidas (Gimnasio, Laboratorios, Enlaces, Música, Artes, CRA)
        # Penalización muy fuerte por cada solapamiento que exceda la capacidad simultánea de la sala
        try:
            salas_compartidas = (
                self.db.query(SalaCompartida)
                .filter(SalaCompartida.activa == True)
                .all()
            )
        except Exception:
            salas_compartidas = []

        salas_cap_map = {
            (s.nombre or "").strip().lower(): max(1, int(s.capacidad_simultanea or 1))
            for s in salas_compartidas
            if s.nombre
        }
        if salas_cap_map:
            usos_sala_slot = defaultdict(list)
            for c in cargas:
                sala_c = self._resolver_espacio_clase(c).strip().lower()
                if sala_c not in salas_cap_map:
                    continue
                for d in self.dias:
                    for b in self.get_bloques_curso_dia(c.curso, d):
                        vars_c = []
                        if (c.id, d, b) in X_reg:
                            vars_c.append(X_reg[(c.id, d, b)])
                        if (c.id, d, b) in X_co:
                            vars_c.append(X_co[(c.id, d, b)])
                        if vars_c:
                            usos_sala_slot[(sala_c, d, b)].extend(vars_c)

            for bnd in bandas_electivas:
                salas_banda = {self._resolver_espacio_electivo(it).strip().lower() for it in bnd.items}
                for sala_e in salas_banda:
                    if sala_e not in salas_cap_map:
                        continue
                    bloques_sala_bnd = self.bloques_epja if self._es_banda_epja(bnd) else self.bloques_diurnos
                    for d in self.dias:
                        for b in bloques_sala_bnd:
                            if (bnd.id, d, b) in Z_banda:
                                usos_sala_slot[(sala_e, d, b)].append(Z_banda[(bnd.id, d, b)])

            for (sala_key, d, b), vars_list in usos_sala_slot.items():
                cap_s = salas_cap_map[sala_key]
                if len(vars_list) > cap_s:
                    exceso_sala = model.NewIntVar(0, len(vars_list) - cap_s, f"exc_sala_{abs(hash((sala_key, d, b))) % 1000000}")
                    model.Add(exceso_sala >= sum(vars_list) - cap_s)
                    penalizaciones.append(exceso_sala * 40000)

        # Identificar profesores con beneficio de entrada tardía o jornada de tarde/vespertina
        # Solo aplica si está explícitamente activado en beneficio_epja_ingreso_tardio o su jornada es TARDE/VESPERTINA
        profs_ingreso_tardio_ids = {
            p.id for p in profesores
            if (getattr(p, "beneficio_epja_ingreso_tardio", False) is True)
            or getattr(p, "jornada_laboral", "") in ("VESPERTINA", "TARDE")
        }

        # 1. Ubicación preferida para Bandas Electivas (PRIMERA_HORA, ULTIMA_HORA, LIBRE)
        for bnd in bandas_electivas:
            if self._es_banda_epja(bnd):
                # Preferencia horaria en bloques vespertinos EPJA (17:00-18:30 vs 18:40-21:50)
                for d in self.dias:
                    for b in self.get_bloques_curso_dia(bnd.cursos[0], d):
                        if (bnd.id, d, b) not in Z_banda:
                            continue
                        v_ep = Z_banda[(bnd.id, d, b)]
                        es_primera_epja = (b == self.bloques_epja[0])
                        if bnd.preferencia_horario == "PRIMERA_HORA":
                            if es_primera_epja:
                                recompensas.append(v_ep * 20000)
                            else:
                                penalizaciones.append(v_ep * 10000)
                        elif bnd.preferencia_horario == "ULTIMA_HORA":
                            if not es_primera_epja:
                                recompensas.append(v_ep * 20000)
                            else:
                                penalizaciones.append(v_ep * 10000)
                continue

            banda_tiene_prof_tarde = any(it.profesor_id in profs_ingreso_tardio_ids for it in bnd.items)

            for d in self.dias:
                bloques_permitidos_banda = BLOQUES_MANANA if d == "Viernes" else BLOQUES_COMPLETA
                pares_validos_dia = [
                    (idx, p)
                    for idx, p in enumerate(pares_consecutivos_base)
                    if p[0] in bloques_permitidos_banda and p[1] in bloques_permitidos_banda
                ]

                for p_idx, (b1, b2) in pares_validos_dia:
                    if (bnd.id, d, p_idx) not in W_par_banda:
                        continue
                    v_par = W_par_banda[(bnd.id, d, p_idx)]

                    es_primera_hora_par = (p_idx == 0)  # Bloque 1 y Bloque 2 (08:00 - 09:30)
                    es_ultima_hora_par = (p_idx in (3, 4)) if d != "Viernes" else (p_idx == 2)  # Bloque 7/8/9 o Bloque 5/6 en Viernes

                    if banda_tiene_prof_tarde:
                        if es_ultima_hora_par:
                            recompensas.append(v_par * 8000)
                        elif es_primera_hora_par:
                            penalizaciones.append(v_par * 12000)
                    elif bnd.preferencia_horario == "PRIMERA_HORA":
                        if es_primera_hora_par:
                            recompensas.append(v_par * 20000)
                        else:
                            penalizaciones.append(v_par * 15000)
                    elif bnd.preferencia_horario == "ULTIMA_HORA":
                        if es_ultima_hora_par:
                            recompensas.append(v_par * 20000)
                        elif es_primera_hora_par:
                            penalizaciones.append(v_par * 20000)
                        else:
                            penalizaciones.append(v_par * 8000)
                    # Si bnd.preferencia_horario == "LIBRE", no se penaliza ni premia para que use los bloques intermedios libremente

                # Preferencia horaria para sesiones de 3 bloques seguidos (ej. Bloques 7-8-9: 13:55 - 16:10 en 2 días)
                for t_idx in range(len(triples_consecutivos_base)):
                    if (bnd.id, d, t_idx) not in W_triple_banda:
                        continue
                    v_tri = W_triple_banda[(bnd.id, d, t_idx)]

                    es_primera_hora_triple = (t_idx == 0)                  # Bloques 1, 2 y 3 (08:00 - 10:35)
                    es_tarde_3_bloques = (t_idx == 4 and d != "Viernes")   # Bloques 7, 8 y 9 (13:55 - 16:10)
                    es_ultima_viernes = (d == "Viernes" and t_idx == 3)    # Bloques 4, 5 y 6 (10:35 - 13:10)

                    if banda_tiene_prof_tarde:
                        if es_tarde_3_bloques:
                            recompensas.append(v_tri * 18000)
                        elif es_ultima_viernes:
                            recompensas.append(v_tri * 6000)
                        elif es_primera_hora_triple:
                            penalizaciones.append(v_tri * 18000)
                    elif bnd.preferencia_horario == "ULTIMA_HORA":
                        if es_tarde_3_bloques:
                            recompensas.append(v_tri * 35000)
                        elif es_ultima_viernes:
                            recompensas.append(v_tri * 10000)
                        elif es_primera_hora_triple:
                            penalizaciones.append(v_tri * 25000)
                        else:
                            penalizaciones.append(v_tri * 15000)
                    elif bnd.preferencia_horario == "PRIMERA_HORA":
                        if es_primera_hora_triple:
                            recompensas.append(v_tri * 30000)
                        else:
                            penalizaciones.append(v_tri * 15000)


        # 1.1 Confort docente: Compactación de clases continuas por día y entrada tardía
        for p in profesores:
            es_tarde = p.id in profs_ingreso_tardio_ids
            for d in self.dias:
                bloques_del_dia = self.bloques_diurnos[:6] if d == "Viernes" else self.bloques_diurnos[:9]
                act_vars_dia = []
                for b in bloques_del_dia:
                    if (p.id, d, b) in actividades_docente_map:
                        v = sum(actividades_docente_map[(p.id, d, b)])
                        act_vars_dia.append((b, v))
                        # Entrada tardía para profesores de tarde / EPJA
                        if es_tarde:
                            if b.startswith("Bloque 1 ") or b.startswith("Bloque 2 "):
                                penalizaciones.append(v * 150)
                            elif any(b.startswith(tb) for tb in ("Bloque 7", "Bloque 8", "Bloque 9", "Bloque 10")):
                                recompensas.append(v * 60)
                    else:
                        act_vars_dia.append((b, None))

                # Recompensar que las clases del docente sean consecutivas en el día (evita huecos intermedios)
                for i in range(len(act_vars_dia) - 1):
                    b1, v1 = act_vars_dia[i]
                    b2, v2 = act_vars_dia[i + 1]
                    if v1 is not None and v2 is not None:
                        juntos_doc = model.NewBoolVar(f"juntos_doc_p{p.id}_{d}_{i}")
                        model.Add(v1 + v2 >= 2 * juntos_doc)
                        recompensas.append(juntos_doc * 1000)

                # Penalizar severamente ventanas internas (huecos vacíos entre la primera y última clase del día)
                for i in range(1, len(act_vars_dia) - 1):
                    prev_vars = [v for (_, v) in act_vars_dia[:i] if v is not None]
                    post_vars = [v for (_, v) in act_vars_dia[i + 1:] if v is not None]
                    _, v_curr = act_vars_dia[i]
                    if prev_vars and post_vars:
                        tiene_prev = model.NewBoolVar(f"prev_p{p.id}_{d}_{i}")
                        tiene_post = model.NewBoolVar(f"post_p{p.id}_{d}_{i}")
                        model.AddMaxEquality(tiene_prev, prev_vars)
                        model.AddMaxEquality(tiene_post, post_vars)
                        es_hueco = model.NewBoolVar(f"hueco_p{p.id}_{d}_{i}")
                        if v_curr is not None:
                            model.Add(es_hueco >= tiene_prev + tiene_post - 1 - v_curr)
                        else:
                            model.Add(es_hueco >= tiene_prev + tiene_post - 1)
                        penalizaciones.append(es_hueco * 8000)

                # Concentración de jornada docente: evitar terminantemente días con solo 1, 2 o 3 bloques
                # Fuerte incentivo a jornadas consolidadas (>= 4 bloques) o días libres completos (0 bloques)
                vars_doc_dia = [v for (b, v) in act_vars_dia if v is not None]
                if vars_doc_dia:
                    total_dia = sum(vars_doc_dia)
                    dia_activo = model.NewBoolVar(f"dia_activo_p{p.id}_{d}")
                    model.Add(total_dia >= 1).OnlyEnforceIf(dia_activo)
                    model.Add(total_dia == 0).OnlyEnforceIf(dia_activo.Not())

                    # Recompensa muy alta por día libre completo (0 bloques)
                    recompensas.append(dia_activo.Not() * 25000)

                    # Penalización severa para días con 1, 2 o 3 bloques cuando el docente asiste (meta: mínimo 4 bloques)
                    falta_para_cuatro = model.NewIntVar(0, 3, f"falta_4_p{p.id}_{d}")
                    model.Add(falta_para_cuatro >= 4 - total_dia).OnlyEnforceIf(dia_activo)
                    model.Add(falta_para_cuatro == 0).OnlyEnforceIf(dia_activo.Not())
                    penalizaciones.append(falta_para_cuatro * 15000)

        # Bono estratégico Martes Tarde: Consolidar jornada hacia el Consejo de Profesores (16:30 - 18:30)
        # Como toda la planta de Básica y Media asiste al Consejo, premiar que tengan clases continuas en la tarde
        for p in profesores:
            es_parv = any(k in p.nombre.lower() for k in ("rossie", "romina", "lemus", "dunn"))
            no_asiste = getattr(p, "asiste_consejo_profesores", True) is False
            if not es_parv and not no_asiste:
                for b_tarde in ("Bloque 7 (13:55 - 14:40)", "Bloque 8 (14:40 - 15:25)", "Bloque 9 (15:25 - 16:10)"):
                    for c in cargas:
                        if c.profesor_regular_id == p.id and (c.id, "Martes", b_tarde) in X_reg:
                            recompensas.append(X_reg[(c.id, "Martes", b_tarde)] * 50)
                        if c.profesor_pie_id == p.id and (c.id, "Martes", b_tarde) in X_co:
                            recompensas.append(X_co[(c.id, "Martes", b_tarde)] * 50)

        # 2. Distribuir materias regulares en BLOQUES DOBLES CONSECUTIVOS (90 min)
        # NUNCA bloques separados de la misma asignatura en el mismo día
        for c in cargas:
            tot = c.bloques_totales or 4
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

                # REGLA DURA: Si hay 2 bloques de la misma asignatura en el día, DEBEN SER CONSECUTIVOS.
                # Dos bloques con distancia >= 2 jamás pueden coincidir el mismo día.
                n_blq = len(vars_ordenadas)
                if n_blq >= 3:
                    for i in range(n_blq):
                        for j in range(i + 2, n_blq):
                            model.Add(vars_ordenadas[i] + vars_ordenadas[j] <= 1)

                # Almuerzo: Bloque 6 y Bloque 7 no forman bloque continuo (separados por 45m de almuerzo)
                idx_b6 = next((idx for idx, b in enumerate(bloques_curso_dia) if "Bloque 6" in b), None)
                idx_b7 = next((idx for idx, b in enumerate(bloques_curso_dia) if "Bloque 7" in b), None)
                if idx_b6 is not None and idx_b7 is not None and idx_b6 < n_blq and idx_b7 < n_blq:
                    model.Add(vars_ordenadas[idx_b6] + vars_ordenadas[idx_b7] <= 1)

                # Bonificar fuertemente que las 2 horas formen pares pedagógicos limpios (sin recreo intermedio)
                # Pares limpios estándar: (Bloque 1, 2), (Bloque 3, 4), (Bloque 5, 6), (Bloque 7, 8)
                if tot >= 2 and n_blq >= 2:
                    for i in range(n_blq - 1):
                        juntos_var = model.NewBoolVar(f"juntos_c{c.id}_{d}_{i}")
                        model.Add(vars_ordenadas[i] + vars_ordenadas[i + 1] >= 2 * juntos_var)
                        # Bonificación muy alta para asegurar que el solver priorice pares juntos
                        bonus_pedagogico = 6000 if i in (0, 2, 4, 6) else 3500
                        recompensas.append(juntos_var * bonus_pedagogico)

            # LIMITAR DÍAS ACTIVOS: Empaquetar en bloques dobles
            # Si tot es par (ej: 2, 4, 6, 8), el número ideal de días es tot // 2 (todos días de 2 bloques)
            # Si tot es impar (ej: 3, 5, 7), el número ideal de días es (tot + 1) // 2
            if dias_activa and tot >= 2:
                dias_ideales = (tot + 1) // 2
                if tot in (2, 4):
                    # Materias de 2 o 4 bloques (ej. Artes, Música, Historia, Inglés) deben ser sesiones dobles (90 min)
                    model.Add(sum(dias_activa) <= dias_ideales)
                else:
                    exceso_dias = model.NewIntVar(0, len(self.dias), f"exc_dias_c{c.id}")
                    model.Add(exceso_dias >= sum(dias_activa) - dias_ideales)
                    # Penalización masiva (-30000 pts) para superar con creces cualquier beneficio de ventana (+20000)
                    penalizaciones.append(exceso_dias * 30000)

            # Si la carga tiene co-docencia de 2 bloques, que la co-docencia esté junta en el mismo día
            co_doc = min(c.bloques_co_docencia or 0, tot)
            if co_doc == 2:
                dias_co = []
                for d in self.dias:
                    bloques_curso_dia = self.get_bloques_curso_dia(c.curso, d)
                    vars_co_d = [X_co[(c.id, d, b)] for b in bloques_curso_dia if (c.id, d, b) in X_co]
                    if vars_co_d:
                        dia_co_usado = model.NewBoolVar(f"dia_co_c{c.id}_{d}")
                        model.Add(sum(vars_co_d) >= 1).OnlyEnforceIf(dia_co_usado)
                        model.Add(sum(vars_co_d) == 0).OnlyEnforceIf(dia_co_usado.Not())
                        dias_co.append(dia_co_usado)
                if dias_co:
                    exceso_co = model.NewIntVar(0, len(self.dias), f"exc_co_c{c.id}")
                    model.Add(exceso_co >= sum(dias_co) - 1)
                    penalizaciones.append(exceso_co * 25000)

        # 3. Prioridad Pedagógica 1° a 6° Básico: Lenguaje y Matemática en Primeras Horas (Bloques 1 a 4: 08:00 - 11:20)
        # Verifica capacidad disponible en Bloques 1-4 por curso y docente para aplicar restricción dura segura
        # (garantizando 0% en Bloques 5-6 y Tarde cuando cabe, con respaldo blando si un docente tuviera bloqueos)
        bloques_primeras_4 = set(BLOQUES_MANANA[:4])  # Bloques 1, 2, 3, 4 (08:00 - 11:20)
        cargas_prio_1_6 = [
            c for c in cargas
            if self._es_curso_basica_1_a_6(c.curso) and self._es_lenguaje_o_matematica(c.asignatura)
        ]

        if cargas_prio_1_6:
            prof_by_id = {p.id: p for p in profesores}
            disp_b1_4_prof: Dict[int, int] = {}
            for p in profesores:
                if getattr(p, "jornada_laboral", "COMPLETA") == "VESPERTINA":
                    disp_b1_4_prof[p.id] = 0
                    continue
                excl = set()
                if getattr(p, "bloques_no_disponibles", None):
                    for item in p.bloques_no_disponibles.split(","):
                        item = item.strip()
                        if "|" in item:
                            d_e, b_e = item.split("|", 1)
                            excl.add((d_e.strip(), b_e.strip()))
                libres = 0
                for d in self.dias:
                    for b in BLOQUES_MANANA[:4]:
                        bloqueado = any(
                            d == d_e and (b.startswith(b_e + " ") or b.startswith(b_e + "(") or b.split("(")[0].strip() == b_e)
                            for (d_e, b_e) in excl
                        )
                        if not bloqueado:
                            libres += 1
                disp_b1_4_prof[p.id] = libres

            demanda_curso_prio: Dict[int, int] = {}
            demanda_prof_prio: Dict[int, int] = {}
            for c in cargas_prio_1_6:
                tot_c = c.bloques_totales or c.bloques_requeridos or 4
                co_c = min(c.bloques_co_docencia or 0, tot_c)
                demanda_curso_prio[c.curso_id] = demanda_curso_prio.get(c.curso_id, 0) + tot_c
                if c.profesor_regular_id:
                    demanda_prof_prio[c.profesor_regular_id] = demanda_prof_prio.get(c.profesor_regular_id, 0) + tot_c
                if c.profesor_pie_id and co_c > 0:
                    demanda_prof_prio[c.profesor_pie_id] = demanda_prof_prio.get(c.profesor_pie_id, 0) + co_c

            for c in cargas_prio_1_6:
                cabe_curso = demanda_curso_prio.get(c.curso_id, 0) <= len(self.dias) * 4
                cabe_reg = (not c.profesor_regular_id) or (
                    demanda_prof_prio.get(c.profesor_regular_id, 0) <= disp_b1_4_prof.get(c.profesor_regular_id, 0)
                )
                cabe_pie = (not c.profesor_pie_id) or (
                    demanda_prof_prio.get(c.profesor_pie_id, 0) <= disp_b1_4_prof.get(c.profesor_pie_id, 0)
                )
                aplicar_dura_b1_4 = cabe_curso and cabe_reg and cabe_pie

                for d in self.dias:
                    for b in self.get_bloques_curso_dia(c.curso, d):
                        vars_slot = []
                        if (c.id, d, b) in X_reg:
                            vars_slot.append(X_reg[(c.id, d, b)])
                        if (c.id, d, b) in X_co:
                            vars_slot.append(X_co[(c.id, d, b)])
                        if not vars_slot:
                            continue

                        if aplicar_dura_b1_4 and b not in bloques_primeras_4:
                            # Restricción dura segura: 100% en Bloques 1 a 4 (08:00 - 11:20)
                            for v_s in vars_slot:
                                model.Add(v_s == 0)
                            continue

                        v_total = sum(vars_slot)
                        if b.startswith("Bloque 1 ") or b.startswith("Bloque 2 "):
                            recompensas.append(v_total * 12000)
                        elif b.startswith("Bloque 3 ") or b.startswith("Bloque 4 "):
                            recompensas.append(v_total * 6000)
                        elif b.startswith("Bloque 5 ") or b.startswith("Bloque 6 "):
                            penalizaciones.append(v_total * 18000)
                        else:
                            penalizaciones.append(v_total * 50000)

        # Optimizar función objetivo
        objetivo_total = sum(recompensas) - sum(penalizaciones)
        model.Maximize(objetivo_total)

        # =====================================================================
        # EJECUCIÓN DEL SOLVER
        # =====================================================================
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = float(max_time_seconds)
        solver.parameters.num_search_workers = 8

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
        # PERSISTENCIA Y FORMATEO DE RESULTADOS (ULTRA-RÁPIDA PARA SUPABASE)
        # =====================================================================
        # Ejecutar auto-respaldo en sesión independiente para no expirar ORM en memoria
        # ni comprometer la transacción principal.
        try:
            import database as _db_mod
            from services.versioning import crear_auto_respaldo_previo
            _db_bak = _db_mod.SessionLocal()
            try:
                crear_auto_respaldo_previo(_db_bak, motivo="Auto-respaldo previo a nueva generación del motor")
            finally:
                _db_bak.close()
        except Exception:
            pass
        nuevos_horarios: List[HorarioGenerado] = []
        cargas_dict = {c.id: c for c in cargas}
        profs_dict = {p.id: p for p in profesores}
        cursos_dict = {k.id: k for k in cursos}

        # Funciones auxiliares para resolver espacios físicos (salas / lugares)
        resolver_espacio_clase = self._resolver_espacio_clase
        resolver_espacio_electivo = self._resolver_espacio_electivo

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
                    sala=resolver_espacio_clase(carga),
                    bloque_fijo=((c_id, d, b) in fijos_reg),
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
                    sala=resolver_espacio_clase(carga),
                    bloque_fijo=((c_id, d, b) in fijos_co),
                )
                nuevos_horarios.append(h)

        # 3. Bandas de Electivos (3° y 4° Medio)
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
                        sala=resolver_espacio_electivo(it),
                        bloque_fijo=((bnd_id, d, b) in fijos_banda),
                    )
                    nuevos_horarios.append(h)

        # 4. Bloque Inamovible Institucional: Consejo de Profesores (Martes 16:30 a 18:30)
        # Actividad fija para la planta docente de Básica y Media (las educadoras de párvulos tienen consejo diferenciado)
        for p in profesores:
            es_parvularia = any(k in p.nombre.lower() for k in ("rossie", "romina", "lemus", "dunn"))
            if es_parvularia:
                continue  # Excluidas del Consejo General de los Martes

            # Si el docente no asiste a consejo de profesores (desmarcado en su ficha), no se le asigna
            if getattr(p, "asiste_consejo_profesores", True) is False:
                continue

            h_consejo = HorarioGenerado(
                profesor_id=p.id,
                curso_id=None,
                dia="Martes",
                bloque=BLOQUE_CONSEJO_PROFESORES,
                tipo_actividad="CONSEJO_PROFESORES",
                titulo="Consejo de Profesores",
                sala="Comedor de Profesores / Auditorio",
            )
            nuevos_horarios.append(h_consejo)

        # 4.1 Consejo Técnico Parvularia: Jueves 15:55 - 17:00 (Régimen Quincenal Alternado)
        # Semana A: Educadora Romina Lemus (NT2 Kínder)
        # Semana B: Educadora Rossie Dunn (NT1 Pre-Kínder)
        p_romina = next((p for p in profesores if "romina" in p.nombre.lower() or "lemus" in p.nombre.lower()), None)
        p_rossie = next((p for p in profesores if "rossie" in p.nombre.lower() or "dunn" in p.nombre.lower()), None)

        if p_romina:
            nuevos_horarios.append(
                HorarioGenerado(
                    profesor_id=p_romina.id,
                    curso_id=None,
                    dia="Jueves",
                    bloque=BLOQUE_CONSEJO_PARVULARIA,
                    tipo_actividad="CONSEJO_PARVULARIA",
                    titulo="Consejo Técnico Parvularia (Quincenal - Semana A)",
                    sala="Sala de Profesores (Módulo Parvularia)",
                )
            )

        if p_rossie:
            nuevos_horarios.append(
                HorarioGenerado(
                    profesor_id=p_rossie.id,
                    curso_id=None,
                    dia="Jueves",
                    bloque=BLOQUE_CONSEJO_PARVULARIA,
                    tipo_actividad="CONSEJO_PARVULARIA",
                    titulo="Consejo Técnico Parvularia (Quincenal - Semana B)",
                    sala="Sala de Profesores (Módulo Parvularia)",
                )
            )

        # Matriz de ocupación docente tras Fase 1
        ocupados_por_prof: Dict[int, set] = {p.id: set() for p in profesores}
        for h in nuevos_horarios:
            if h.profesor_id in ocupados_por_prof:
                ocupados_por_prof[h.profesor_id].add((h.dia, h.bloque))
            if h.profesor_pie_id and h.profesor_pie_id in ocupados_por_prof:
                ocupados_por_prof[h.profesor_pie_id].add((h.dia, h.bloque))

        # Evitar asignación de bloques individuales en Martes Bloque 10 Tarde para facilitar asistencia al Consejo
        for p in profesores:
            es_parvularia = any(k in p.nombre.lower() for k in ("rossie", "romina", "lemus", "dunn"))
            if not es_parvularia:
                ocupados_por_prof[p.id].add(("Martes", "Bloque 10 Tarde (16:10 - 16:55)"))

        # Mapa de ocupación de cursos en Fase 1 para coordinar Aulas de Recursos (AR)
        ocupacion_curso_eval = set()
        for (c_id, d, b), var in X_reg.items():
            if solver.Value(var) == 1:
                ocupacion_curso_eval.add((cargas_dict[c_id].curso_id, d, b))
        for (c_id, d, b), var in X_co.items():
            if solver.Value(var) == 1:
                ocupacion_curso_eval.add((cargas_dict[c_id].curso_id, d, b))
        for (bnd_id, d, b), var in Z_banda.items():
            if solver.Value(var) == 1:
                bnd = next(b for b in bandas_electivas if b.id == bnd_id)
                for cur in bnd.cursos:
                    ocupacion_curso_eval.add((cur.id, d, b))

        # =====================================================================
        # FASE 2: RELLENO FLEXIBLE DE APOYO (COLABORATIVOS DEC. 170 Y AULAS DE RECURSOS)
        # =====================================================================

        # A. Grupos de Trabajo Colaborativo (Multi-Docente Decreto 170)
        # Priorizar tarde intermedia (Bloques 7, 8, 9) y media mañana (Bloques 5, 6, 3, 4) antes de Bloque 10 Tarde
        bloques_pref_colab = [
            "Bloque 7 (13:55 - 14:40)",
            "Bloque 8 (14:40 - 15:25)",
            "Bloque 9 (15:25 - 16:10)",
            "Bloque 5 (11:40 - 12:25)",
            "Bloque 6 (12:25 - 13:10)",
            "Bloque 3 (09:50 - 10:35)",
            "Bloque 4 (10:35 - 11:20)",
            "Bloque 10 Tarde (16:10 - 16:55)",
        ]
        slots_candidatos_colab = []
        # 1. Prioridad estratégica: Martes Bloques 7, 8, 9 (conecta directo al Consejo de Profesores 16:30)
        for b in ("Bloque 7 (13:55 - 14:40)", "Bloque 8 (14:40 - 15:25)", "Bloque 9 (15:25 - 16:10)"):
            slots_candidatos_colab.append(("Martes", b))
        # 2. Resto de días y bloques
        for b in bloques_pref_colab:
            for d in self.dias:
                if d == "Martes":
                    continue
                # En Viernes los alumnos salen a las 13:00 / 13:10. Evitar Colaborativos en Viernes Tarde (Bloques 7 a 10)
                # para que los docentes no sufran ventanas de 3 horas un viernes por la tarde.
                if d == "Viernes" and b in BLOQUES_TARDE:
                    continue
                slots_candidatos_colab.append((d, b))

        for grp in grupos_colab:
            blq_necesarios = grp.bloques_semanales or 2
            profs_en_grupo = grp.profesores
            asignados_grp = 0

            # Ordenar slots priorizando aquellos que RELLENAN VENTANAS para los profesores del grupo colaborativo
            def get_colab_slot_score(slot):
                d_s, b_s = slot
                score = 0
                # Bono por colocar en Martes Tarde hacia el Consejo institucional
                if d_s == "Martes" and b_s in ("Bloque 7 (13:55 - 14:40)", "Bloque 8 (14:40 - 15:25)", "Bloque 9 (15:25 - 16:10)"):
                    score += 5000

                for prof_m in profs_en_grupo:
                    acts_m = [bx for (dx, bx) in ocupados_por_prof[prof_m.id] if dx == d_s and bx in BLOQUES_DIURNOS]
                    if acts_m:
                        idxs = [BLOQUES_DIURNOS.index(bx) for bx in acts_m]
                        min_i, max_i = min(idxs), max(idxs)
                        b_idx = BLOQUES_DIURNOS.index(b_s)
                        if min_i < b_idx < max_i:
                            score += 20000  # Cierra ventana interna existente de este profesor
                        elif b_idx == min_i - 1 or b_idx == max_i + 1:
                            score += 8000  # Adyacente continuo (sin ventana)
                            if len(acts_m) >= 3:
                                score += 5000  # Ayuda a consolidar jornada sólida de 4+ bloques
                        else:
                            dist = (b_idx - max_i) if b_idx > max_i else (min_i - b_idx)
                            score -= 25000 + dist * 5000  # Prohibir severamente crear ventanas de espera
                    else:
                        score -= 60000  # TERMINANTEMENTE PROHIBIDO hacer venir al docente en un día libre (crearía un día de solo 1 bloque)
                return score

            slots_ordenados_colab = sorted(slots_candidatos_colab, key=get_colab_slot_score, reverse=True)

            # Intento 1: slots donde TODOS los profesores del grupo estén libres
            for d, b in slots_ordenados_colab:
                if asignados_grp >= blq_necesarios:
                    break
                todos_libres = all((d, b) not in ocupados_por_prof[prof.id] for prof in profs_en_grupo)
                if todos_libres:
                    # Protección contra esperas excesivas en Bloque 10 Tarde (16:10 - 16:55):
                    # Solo permitir Bloque 10 si ningún profesor activo ese día queda con ventana de espera de 2+ bloques
                    if b == "Bloque 10 Tarde (16:10 - 16:55)":
                        hay_espera_larga = False
                        for prof_m in profs_en_grupo:
                            acts_m = [bx for (dx, bx) in ocupados_por_prof[prof_m.id] if dx == d and bx in BLOQUES_DIURNOS]
                            if acts_m:
                                idxs_m = [BLOQUES_DIURNOS.index(bx) for bx in acts_m]
                                if max(idxs_m) < 8:  # Termina antes de Bloque 9 -> esperaría solo para una reunión a las 16:10
                                    hay_espera_larga = True
                                    break
                        if hay_espera_larga:
                            continue

                    for prof_m in profs_en_grupo:
                        nuevos_horarios.append(
                            HorarioGenerado(
                                grupo_colaborativo_id=grp.id,
                                profesor_id=prof_m.id,
                                curso_id=None,
                                dia=d,
                                bloque=b,
                                tipo_actividad="TRABAJO_COLABORATIVO",
                                titulo=f"Colaborativo: {grp.nombre}",
                                sala=grp.sala or "Sala de Profesores",
                            )
                        )
                        ocupados_por_prof[prof_m.id].add((d, b))
                    asignados_grp += 1

            # Intento 2 (fallback si tienen turnos distintos): quórum disponible
            if asignados_grp < blq_necesarios and len(profs_en_grupo) > 1:
                for d, b in slots_ordenados_colab:
                    if asignados_grp >= blq_necesarios:
                        break
                    libres = [prof for prof in profs_en_grupo if (d, b) not in ocupados_por_prof[prof.id]]
                    if len(libres) >= (len(profs_en_grupo) // 2) + 1:
                        for prof_m in libres:
                            nuevos_horarios.append(
                                HorarioGenerado(
                                    grupo_colaborativo_id=grp.id,
                                    profesor_id=prof_m.id,
                                    curso_id=None,
                                    dia=d,
                                    bloque=b,
                                    tipo_actividad="TRABAJO_COLABORATIVO",
                                    titulo=f"Colaborativo: {grp.nombre}",
                                    sala=grp.sala or "Sala de Profesores",
                                )
                            )
                            ocupados_por_prof[prof_m.id].add((d, b))
                        asignados_grp += 1

        # B. Aulas de Recursos (AR)
        # Asignar en bloques donde el curso esté efectivamente en clases y la educadora PIE esté disponible
        cargas_con_ar = [c for c in cargas if (c.bloques_aula_recursos or 0) > 0 and c.profesor_pie_id]
        for c in cargas_con_ar:
            blq_ar_necesarios = c.bloques_aula_recursos or 1
            pie_id = c.profesor_pie_id
            pie_prof = profs_dict.get(pie_id)
            bloques_excluidos_pie = set()
            if pie_prof and getattr(pie_prof, "bloques_no_disponibles", None):
                for item in pie_prof.bloques_no_disponibles.split(","):
                    if "|" in item:
                        d_exc, b_exc = item.split("|", 1)
                        bloques_excluidos_pie.add((d_exc.strip(), b_exc.strip()))

            asignados_ar = 0
            for d in self.dias:
                if asignados_ar >= blq_ar_necesarios:
                    break
                for b in self.get_bloques_curso_dia(c.curso, d):
                    if asignados_ar >= blq_ar_necesarios:
                        break
                    if (c.curso_id, d, b) in ocupacion_curso_eval and (d, b) not in ocupados_por_prof[pie_id]:
                        if any(
                            d == d_exc and (b.startswith(b_exc + " ") or b.startswith(b_exc + "(") or b.split("(")[0].strip() == b_exc)
                            for (d_exc, b_exc) in bloques_excluidos_pie
                        ):
                            continue
                        nuevos_horarios.append(
                            HorarioGenerado(
                                carga_academica_id=c.id,
                                profesor_id=pie_id,
                                curso_id=c.curso_id,
                                dia=d,
                                bloque=b,
                                tipo_actividad="AULA_RECURSOS",
                                titulo=f"AR {c.curso.nombre} ({c.asignatura})",
                                sala="Aula de Recursos (Inclusión)",
                            )
                        )
                        ocupados_por_prof[pie_id].add((d, b))
                        asignados_ar += 1

        # =====================================================================
        # FASE 3: RELLENO CONTRACTUAL INDIVIDUAL (LEY 20.903, ATENCIÓN, TRABAJO PED.)
        # =====================================================================

        for p in profesores:
            bloques_excluidos = set()
            if getattr(p, "bloques_no_disponibles", None):
                for item in p.bloques_no_disponibles.split(","):
                    if "|" in item:
                        d_exc, b_exc = item.split("|", 1)
                        bloques_excluidos.add((d_exc.strip(), b_exc.strip()))

            jornada_prof = getattr(p, "jornada_laboral", "COMPLETA")
            es_tarde = p.id in profs_ingreso_tardio_ids

            bloques_candidatos = (
                BLOQUES_MANANA if jornada_prof == "MAÑANA"
                else (BLOQUES_TARDE + self.bloques_epja) if jornada_prof == "VESPERTINA"
                else (BLOQUES_COMPLETA + ["Bloque 10 Tarde (16:10 - 16:55)"] + (self.bloques_epja if es_tarde else []))
            )

            cola_no_lectiva: List[Tuple[str, str]] = []
            etiqueta_reunion = "Reunión PIE" if p.tipo == "PIE" else "Atención Apoderados"
            primer_nom = p.nombre.split(" ")[0]
            for _ in range(p.horas_ley_20903 or 0):
                cola_no_lectiva.append(("LEY_20903", f"Ley 20.903 ({primer_nom})"))
            # Nota: Las horas de Coordinación (120 min) corresponden al Consejo de Profesores institucional
            # de los Martes (16:30 - 18:30) ya asignado en Fase 1 a todos los docentes (Regulares y PIE),
            # por lo que no se duplican como bloques individuales dispersos durante la semana.
            for _ in range(p.horas_atencion_apoderados or 0):
                cola_no_lectiva.append(("ATENCION_APODERADOS", f"{etiqueta_reunion} ({primer_nom})"))
            for _ in range(p.horas_trabajo_pedagogico or 0):
                cola_no_lectiva.append(("TRABAJO_PEDAGOGICO", f"Trabajo Pedagógico ({primer_nom})"))

            # Asignar cada actividad no lectiva en el slot que maximice la compactación,
            # cierre ventanas existentes y respete el ingreso tardío
            for tipo_act, tit_act in cola_no_lectiva:
                mejor_slot = None
                mejor_score = -999999

                for d in self.dias:
                    # Bloques diurnos ya ocupados por este docente en este día
                    acts_dia = [b for (dia_x, b) in ocupados_por_prof[p.id] if dia_x == d and b in BLOQUES_DIURNOS]
                    idxs_ocupados = [BLOQUES_DIURNOS.index(b) for b in acts_dia]
                    tiene_clases_dia = len(idxs_ocupados) > 0

                    for b in bloques_candidatos:
                        if (d, b) in ocupados_por_prof[p.id]:
                            continue
                        if any(d == d_exc and (b.startswith(b_exc + " ") or b.startswith(b_exc + "(") or b.split("(")[0].strip() == b_exc) for (d_exc, b_exc) in bloques_excluidos):
                            continue
                        if b not in BLOQUES_DIURNOS:
                            continue

                        idx = BLOQUES_DIURNOS.index(b)
                        score = 0

                        # 1. Protección de entrada tardía para docentes EPJA / Tarde
                        if es_tarde and idx in (0, 1):
                            score -= 5000  # Evitar 08:00 - 09:30

                        if tiene_clases_dia:
                            min_idx = min(idxs_ocupados)
                            max_idx = max(idxs_ocupados)

                            if min_idx < idx < max_idx:
                                # ¡MÁXIMA PRIORIDAD: Cierra una ventana existente!
                                score += 50000
                            elif idx == min_idx - 1 or idx == max_idx + 1:
                                # ¡Adyacente continuo! No crea ventana
                                score += 10000
                                # Bono crítico de consolidación: Si el profesor tiene 1, 2 o 3 bloques en este día,
                                # colocar sus horas no lectivas aquí convierte el día en una jornada sólida de 4+ bloques,
                                # evitando terminantemente que asista por pocas horas
                                if len(idxs_ocupados) in (1, 2, 3):
                                    score += 35000
                                elif len(idxs_ocupados) >= 4:
                                    score += 5000
                            elif idx < min_idx:
                                dist = min_idx - idx
                                score -= 15000 + dist * 2000  # Penalizar severamente crear ventanas antes
                            elif idx > max_idx:
                                dist = idx - max_idx
                                score -= 15000 + dist * 2000  # Penalizar severamente crear ventanas después

                            # Blindaje Viernes Tarde: Estudiantes se retiran a las 13:00 / 13:10.
                            # Evita retener a los docentes innecesariamente un viernes en la tarde
                            if d == "Viernes" and idx >= 6 and max_idx < 6:
                                score -= 25000

                            # Bono estratégico Martes Tarde: Conectar en jornada continua hacia el Consejo (16:30)
                            es_parv = any(k in p.nombre.lower() for k in ("rossie", "romina", "lemus", "dunn"))
                            if d == "Martes" and not es_parv and not es_tarde:
                                if idx == max_idx + 1 and idx <= 8:
                                    score += 15000  # ¡Extiende la jornada continua directamente hacia el Consejo!
                                elif idx in (6, 7, 8):
                                    score += 8500
                        else:
                            # Día sin clases: PROTEGER EL DÍA LIBRE COMPLETO DEL PROFESOR.
                            # Prohibir terminantemente que el profesor deba asistir al colegio un día en que no tiene clases de aula
                            score -= 80000

                        if score > mejor_score:
                            mejor_score = score
                            mejor_slot = (d, b)

                if mejor_slot:
                    d_sel, b_sel = mejor_slot
                    nuevos_horarios.append(
                        HorarioGenerado(
                            profesor_id=p.id,
                            dia=d_sel,
                            bloque=b_sel,
                            tipo_actividad=tipo_act,
                            titulo=tit_act,
                            sala="Sala de Profesores",
                        )
                    )
                    ocupados_por_prof[p.id].add((d_sel, b_sel))

        # Post-procesador en RAM ANTES de insertar en la BD (0 viajes extra a Supabase!)
        try:
            self.compactar_ventanas_todos(
                profesores_preloaded=profesores,
                horarios_preloaded=nuevos_horarios,
                auto_commit=False,
            )
            self.consolidar_dias_libres_todos(
                profesores_preloaded=profesores,
                horarios_preloaded=nuevos_horarios,
                auto_commit=False,
            )
        except Exception:
            pass

        # Pre-extraer metadatos planos en RAM ANTES de db.commit() para evitar lazy-loads sobre Supabase
        cargas_asig_map = {c.id: c.asignatura for c in cargas}
        profs_nom_map = {p.id: p.nombre for p in profesores}
        cursos_info_map = {k.id: (k.nombre, k.nivel) for k in cursos}
        bandas_info_map = {
            b.id: (
                " y ".join([c.nombre for c in b.cursos]),
                [c.id for c in b.cursos],
                "EPJA" if self._es_banda_epja(b) else "Media",
            )
            for b in bandas_electivas
        }
        grupos_profs_map = {
            g.id: [p.nombre for p in g.profesores]
            for g in grupos_colab
        }

        # Persistencia atómica en 1 solo DELETE + 1 solo BULK INSERT (~0,4s en Supabase)
        self.db.query(HorarioGenerado).delete()
        if nuevos_horarios:
            filas_bulk = [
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
                for h in nuevos_horarios
            ]
            self.db.execute(HorarioGenerado.__table__.insert(), filas_bulk)
        self.db.commit()

        # Releer con sus IDs reales asignados por la BD (1 sola consulta)
        nuevos_horarios = self.db.query(HorarioGenerado).all()

        # Construir salida enriquecida usando los mapas en RAM (0 consultas extra)
        salida_detallada = []
        for h in nuevos_horarios:
            asig_carga = cargas_asig_map.get(h.carga_academica_id) if h.carga_academica_id else None
            prof_reg_nom = profs_nom_map.get(h.profesor_id) if h.profesor_id else None
            prof_pie_nom = profs_nom_map.get(h.profesor_pie_id) if h.profesor_pie_id else None
            curso_info = cursos_info_map.get(h.curso_id) if h.curso_id else None

            bnd_info = bandas_info_map.get(h.banda_electiva_id) if h.banda_electiva_id else None
            grp_profs = grupos_profs_map.get(h.grupo_colaborativo_id) if h.grupo_colaborativo_id else None

            curso_nombre = curso_info[0] if curso_info else "Sin curso (No lectiva)"
            curso_nivel = curso_info[1] if curso_info else "General"
            cursos_ids = [h.curso_id] if (h.curso_id and curso_info) else []
            profesores_nombres = []

            if h.tipo_actividad == "CONSEJO_PROFESORES":
                curso_nombre = "Consejo de Profesores (Solo Docentes)"
                curso_nivel = "General"
                cursos_ids = []
            elif h.tipo_actividad == "CONSEJO_PARVULARIA":
                curso_nombre = "Consejo Técnico Parvularia (Solo Educadoras)"
                curso_nivel = "Parvularia"
                cursos_ids = []

            if bnd_info:
                curso_nombre = bnd_info[0]
                curso_nivel = bnd_info[2]
                cursos_ids = list(bnd_info[1])

            if grp_profs:
                profesores_nombres = list(grp_profs)

            salida_detallada.append({
                "id": h.id,
                "carga_academica_id": h.carga_academica_id,
                "banda_electiva_id": h.banda_electiva_id,
                "grupo_colaborativo_id": h.grupo_colaborativo_id,
                "dia": h.dia,
                "bloque": h.bloque,
                "tipo_actividad": h.tipo_actividad,
                "titulo": h.titulo,
                "sala": h.sala,
                "bloque_fijo": bool(getattr(h, "bloque_fijo", False)),
                "asignatura": asig_carga if asig_carga else h.titulo,
                "curso_id": h.curso_id if curso_info else None,
                "curso_nombre": curso_nombre,
                "curso_nivel": curso_nivel,
                "profesor_regular_id": h.profesor_id if prof_reg_nom else None,
                "profesor_regular_nombre": prof_reg_nom,
                "profesor_pie_id": h.profesor_pie_id if prof_pie_nom else None,
                "profesor_pie_nombre": prof_pie_nom,
                "requiere_pie": h.tipo_actividad in ("CO_DOCENCIA", "AULA_RECURSOS"),
                "cursos_ids": cursos_ids,
                "profesores_nombres": profesores_nombres,
            })

        orden_dias = {dia: i for i, dia in enumerate(self.dias)}
        orden_bloques = {bloque: i for i, bloque in enumerate(self.bloques_todos)}
        salida_detallada.sort(
            key=lambda item: (orden_dias.get(item["dia"], 99), orden_bloques.get(item["bloque"], 99))
        )

        msg_extra = ""
        if cambios_jec:
            msg_extra += f" Se completaron automáticamente {len(cambios_jec)} asignaciones JEC para llenar 100% de bloques hasta la salida."
        total_fijos_respetados = len(fijos_reg) + len(fijos_co) + len(fijos_banda)
        if total_fijos_respetados > 0:
            msg_extra += f" Se respetaron {total_fijos_respetados} bloque(s) fijado(s) con candado."

        return {
            "status": status_str,
            "message": f"Horario generado exitosamente ({status_str}) con Electivos, Colaborativos, Co-docencia, AR y Ley 20.903.{msg_extra}",
            "cambios_jec": cambios_jec,
            "total_bloques_programados": len(salida_detallada),
            "total_cargas": len(cargas) + len(bandas_electivas),
            "horarios": salida_detallada,
        }
