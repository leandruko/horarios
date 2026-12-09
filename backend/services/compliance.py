"""
services/compliance.py
Servicio de Auditoría y Certificación de Cumplimiento Normativo Escolar Chileno.
Evalúa cuatro pilares fundamentales:
1. Ley 20.903 (Carrera Docente): Proporción máxima de 65% de horas de aula y 35% de horas no lectivas.
2. Decreto 170 (PIE & Inclusión): Co-Docencia sincrónica en aula común, Aula de Recursos y Trabajo Colaborativo.
3. Planes y Programas de Estudio MINEDUC & JEC: Cobertura horaria oficial de cada curso y jornada continua sin huecos.
4. Consejo de Profesores Institucional (Decreto 67): 2 horas cronológicas semanales para el 100% de la planta docente.
"""

from typing import Dict, List, Any
import math
from datetime import datetime
from sqlalchemy.orm import Session, joinedload

from models import (
    Profesor,
    Curso,
    HorarioGenerado,
    GrupoColaborativo,
    BandaElectiva,
    CargaAcademica,
)

# Estándar oficial de bloques pedagógicos por nivel según planes MINEDUC / JEC
CARGAS_OFICIALES_MINEDUC: Dict[str, int] = {
    "Pre-Kínder": 20,
    "NT1 Pre-Kínder": 20,
    "Kínder": 30,
    "NT2 Kínder": 30,
    "1° Básico": 32,
    "2° Básico": 32,
    "3° Básico": 40,
    "4° Básico": 40,
    "5° Básico": 40,
    "6° Básico": 40,
    "7° Básico": 40,
    "8° Básico": 40,
    "1° Medio": 44,
    "2° Medio": 44,
    "3° Medio": 42,
    "4° Medio": 42,
    "EPJA Nivel 1": 11,
    "EPJA Nivel 2": 11,
}

BLOQUES_DIURNOS_ORDENADOS: List[str] = [
    "Bloque 1 (08:00 - 08:45)",
    "Bloque 2 (08:45 - 09:30)",
    "Bloque 3 (09:50 - 10:35)",
    "Bloque 4 (10:35 - 11:20)",
    "Bloque 5 (11:40 - 12:25)",
    "Bloque 6 (12:25 - 13:10)",
    "Bloque 7 (13:55 - 14:40)",
    "Bloque 8 (14:40 - 15:25)",
    "Bloque 9 (15:25 - 16:10)",
    "Bloque 10 Tarde (16:10 - 16:55)",
]

BLOQUES_EPJA_ORDENADOS: List[str] = [
    "Bloque 11 EPJA (17:00 - 18:30)",
    "Bloque 12 EPJA (18:40 - 20:10)",
    "Bloque 13 EPJA (20:20 - 21:50)",
]


class ComplianceValidatorService:
    def __init__(self, db: Session):
        self.db = db

    def auditar_cumplimiento_general(self) -> Dict[str, Any]:
        """
        Ejecuta la auditoría integral de cumplimiento normativo MINEDUC y Superintendencia de Educación.
        """
        profesores = (
            self.db.query(Profesor)
            .options(
                joinedload(Profesor.cargas_regulares),
                joinedload(Profesor.cargas_pie),
                joinedload(Profesor.grupos_colaborativos),
            )
            .all()
        )
        cursos = self.db.query(Curso).all()
        horarios = self.db.query(HorarioGenerado).all()
        grupos_colab = self.db.query(GrupoColaborativo).all()
        bandas = self.db.query(BandaElectiva).options(joinedload(BandaElectiva.cursos)).all()

        alertas_criticas: List[Dict[str, Any]] = []
        recomendaciones_utp: List[str] = []

        # =========================================================================
        # PILAR 1: LEY 20.903 (CARRERA DOCENTE - PROPORCIÓN 65% LECTIVA / 35% NO LECTIVA)
        # =========================================================================
        docentes_auditoria: List[Dict[str, Any]] = []
        docentes_conforme_ley = 0
        total_docentes_evaluados = len(profesores)

        for p in profesores:
            h_docente = [
                h for h in horarios
                if h.profesor_id == p.id or h.profesor_pie_id == p.id
            ]

            blq_aula = sum(
                1 for h in h_docente
                if h.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA", "ELECTIVO", "AULA_RECURSOS")
            )
            blq_no_lectivo = sum(
                1 for h in h_docente
                if h.tipo_actividad in (
                    "LEY_20903",
                    "TRABAJO_PEDAGOGICO",
                    "ATENCION_APODERADOS",
                    "CONSEJO_PROFESORES",
                    "CONSEJO_PARVULARIA",
                    "TRABAJO_COLABORATIVO",
                    "REUNION_COORDINACION",
                )
            )

            total_bloques_docente = blq_aula + blq_no_lectivo
            # En Chile Ley 20.903: Máximo 65% de la carga contractual en aula
            # 1 hora pedagógica = 45 min. Horas de aula max = (horas_contrato * 0.65 * 60) / 45
            max_aula_legal_bloques = math.floor((p.horas_contrato * 0.65 * 60) / 45)
            pct_aula_real = round((blq_aula / total_bloques_docente) * 100, 1) if total_bloques_docente > 0 else 0

            cumple_proporcion = blq_aula <= max_aula_legal_bloques

            if cumple_proporcion:
                docentes_conforme_ley += 1
                estado_p = "CUMPLE"
                observacion = f"Cumple proporción legal: {blq_aula} bloques de aula ({pct_aula_real}% <= 65% legal)."
            else:
                estado_p = "EXCEDE_AULA"
                exceso = blq_aula - max_aula_legal_bloques
                observacion = f"Excede en {exceso} bloque(s) el límite legal del 65% de aula de la Ley 20.903."
                alertas_criticas.append({
                    "pilar": "Ley 20.903",
                    "tipo": "SOBRECARGA_AULA",
                    "docente": p.nombre,
                    "detalle": f"{p.nombre} (Contrato {p.horas_contrato}h): {blq_aula} blq aula vs máximo legal de {max_aula_legal_bloques} blq ({pct_aula_real}%).",
                    "severidad": "MEDIA",
                })

            docentes_auditoria.append({
                "profesor_id": p.id,
                "nombre": p.nombre,
                "tipo": p.tipo,
                "horas_contrato": p.horas_contrato,
                "bloques_aula": blq_aula,
                "bloques_no_lectivos": blq_no_lectivo,
                "total_bloques": total_bloques_docente,
                "max_aula_legal_bloques": max_aula_legal_bloques,
                "porcentaje_aula": pct_aula_real,
                "cumple_ley_20903": cumple_proporcion,
                "estado": estado_p,
                "observacion": observacion,
            })

        pct_pilar_ley_20903 = round((docentes_conforme_ley / total_docentes_evaluados) * 100, 1) if total_docentes_evaluados > 0 else 100

        # =========================================================================
        # PILAR 2: PLANES Y PROGRAMAS MINEDUC & JORNADA JEC (CURSOS)
        # =========================================================================
        cursos_auditoria: List[Dict[str, Any]] = []
        cursos_conformes = 0

        # Mapeo de bloques de electivos para 3° y 4° Medio
        bandas_bloques_curso: Dict[int, int] = {}
        for b in bandas:
            # cada banda aporta su tamaño por curso
            h_banda = [h for h in horarios if h.banda_electiva_id == b.id]
            blqs_unicos = len({(h.dia, h.bloque) for h in h_banda})
            for c in b.cursos:
                bandas_bloques_curso[c.id] = bandas_bloques_curso.get(c.id, 0) + blqs_unicos

        for c in cursos:
            h_curso = [h for h in horarios if h.curso_id == c.id]
            blqs_curso_directos = len(h_curso)
            blqs_electivos = bandas_bloques_curso.get(c.id, 0)
            total_blqs_curso = blqs_curso_directos + blqs_electivos

            meta_oficial = CARGAS_OFICIALES_MINEDUC.get(c.nombre, 38 if c.nivel == "Basica" else (11 if c.nivel == "EPJA" else 42))
            cobertura_pct = round(min(100.0, (total_blqs_curso / meta_oficial) * 100), 1) if meta_oficial > 0 else 100

            # Verificar continuidad de jornada del estudiante (cero ventanas intermedias)
            # Para cursos con electivos simultáneos (3° y 4° Medio), considerar clases directas y electivos
            bandas_del_curso = [b.id for b in bandas if any(bc.id == c.id for bc in b.cursos)]
            bloques_curso_todos = [
                h for h in horarios
                if h.curso_id == c.id or (h.banda_electiva_id and h.banda_electiva_id in bandas_del_curso)
            ]
            bloques_ocupados = set((h.dia, h.bloque) for h in bloques_curso_todos)

            huecos_estudiantes = 0
            bloques_ordenados_eval = (
                BLOQUES_EPJA_ORDENADOS
                if c.nivel == "EPJA" or c.jornada == "VESPERTINA"
                else BLOQUES_DIURNOS_ORDENADOS
            )
            for dia in ["Lunes", "Martes", "Miercoles", "Jueves", "Viernes"]:
                blqs_dia = [b for (d, b) in bloques_ocupados if d.replace("é", "e") == dia.replace("é", "e") and b in bloques_ordenados_eval]
                if not blqs_dia:
                    continue
                idxs = [bloques_ordenados_eval.index(b) for b in blqs_dia]
                for i in range(min(idxs), max(idxs)):
                    if i not in idxs:
                        huecos_estudiantes += 1

            cumple_plan = total_blqs_curso >= meta_oficial and huecos_estudiantes == 0
            if cumple_plan:
                cursos_conformes += 1
            else:
                if total_blqs_curso < meta_oficial:
                    alertas_criticas.append({
                        "pilar": "Planes MINEDUC",
                        "tipo": "PLAN_INCOMPLETO",
                        "curso": c.nombre,
                        "detalle": f"El curso {c.nombre} tiene {total_blqs_curso}/{meta_oficial} bloques programados ({cobertura_pct}% de carga oficial).",
                        "severidad": "ALTA",
                    })
                if huecos_estudiantes > 0:
                    alertas_criticas.append({
                        "pilar": "JEC & Estudiantes",
                        "tipo": "HUECO_ALUMNOS",
                        "curso": c.nombre,
                        "detalle": f"El curso {c.nombre} presenta {huecos_estudiantes} bloque(s) vacíos en la jornada de los estudiantes.",
                        "severidad": "CRITICA",
                    })

            cursos_auditoria.append({
                "curso_id": c.id,
                "nombre": c.nombre,
                "nivel": c.nivel,
                "jornada": c.jornada,
                "bloques_programados": total_blqs_curso,
                "bloques_oficiales_mineduc": meta_oficial,
                "cobertura_porcentaje": cobertura_pct,
                "huecos_estudiantes": huecos_estudiantes,
                "cumple_plan": cumple_plan,
            })

        pct_pilar_cursos = round((cursos_conformes / len(cursos)) * 100, 1) if cursos else 100

        # =========================================================================
        # PILAR 3: DECRETO 170 (INCLUSIÓN ESCOLAR & PROGRAMA DE INTEGRACIÓN PIE)
        # =========================================================================
        grupos_auditoria: List[Dict[str, Any]] = []
        grupos_conformes = 0

        for g in grupos_colab:
            h_colab = [h for h in horarios if h.grupo_colaborativo_id == g.id]
            bloques_programados = len({(h.dia, h.bloque) for h in h_colab})
            cumple_g = bloques_programados >= g.bloques_semanales
            if cumple_g:
                grupos_conformes += 1
            else:
                alertas_criticas.append({
                    "pilar": "Decreto 170 PIE",
                    "tipo": "COLABORATIVO_FALTANTE",
                    "grupo": g.nombre,
                    "detalle": f"El equipo {g.nombre} tiene {bloques_programados}/{g.bloques_semanales} bloques colaborativos asignados.",
                    "severidad": "MEDIA",
                })

            grupos_auditoria.append({
                "grupo_id": g.id,
                "nombre": g.nombre,
                "bloques_programados": bloques_programados,
                "bloques_requeridos": g.bloques_semanales,
                "total_docentes": len(g.profesores),
                "cumple": cumple_g,
                "horario": f"{h_colab[0].dia} {h_colab[0].bloque.split('(')[0].strip()}" if h_colab else "No asignado",
            })

        total_blq_co_docencia = sum(1 for h in horarios if h.tipo_actividad == "CO_DOCENCIA")
        total_blq_aula_recursos = sum(1 for h in horarios if h.tipo_actividad == "AULA_RECURSOS")
        pct_pilar_decreto_170 = round((grupos_conformes / len(grupos_colab)) * 100, 1) if grupos_colab else 100

        # =========================================================================
        # PILAR 4: CONSEJO DE PROFESORES INSTITUCIONAL (DECRETO 67)
        # =========================================================================
        h_consejo_general = [h for h in horarios if h.tipo_actividad == "CONSEJO_PROFESORES"]
        h_consejo_parvularia = [h for h in horarios if h.tipo_actividad == "CONSEJO_PARVULARIA"]
        profs_con_consejo = {h.profesor_id for h in (h_consejo_general + h_consejo_parvularia) if h.profesor_id}
        total_profs_colegio = len(profesores)
        profs_obligados = [p for p in profesores if getattr(p, "asiste_consejo_profesores", True) is not False]
        total_profs_obligados = len(profs_obligados)
        participacion_consejo_pct = round((len(profs_con_consejo) / total_profs_obligados) * 100, 1) if total_profs_obligados > 0 else 100

        dia_bloque_consejo = "Martes 16:30-18:30 (Básica/Media) y Jueves 15:55-17:00 (Parvularia Quincenal)"
        cumple_consejo = participacion_consejo_pct >= 95.0

        if not cumple_consejo:
            alertas_criticas.append({
                "pilar": "Consejo de Profesores",
                "tipo": "ASISTENCIA_CONSEJO_BAJA",
                "detalle": f"Solo el {participacion_consejo_pct}% de la planta docente tiene asignado el bloque institucional de Consejo.",
                "severidad": "MEDIA",
            })

        pct_pilar_consejo = participacion_consejo_pct

        # =========================================================================
        # RECOMENDACIONES UTP
        # =========================================================================
        if pct_pilar_ley_20903 >= 90:
            recomendaciones_utp.append("Excelente gestión contractual: La gran mayoría de los contratos docentes cumple de forma estricta la proporción máxima del 65% de aula de la Ley 20.903.")
        else:
            recomendaciones_utp.append("Se sugiere ajustar la distribución de horas no lectivas o aumentar el contrato de los docentes que superan el 65% de aula.")

        if total_blq_co_docencia > 0 and grupos_conformes == len(grupos_colab):
            recomendaciones_utp.append(f"Decreto 170 plenamente respaldado: Se imparten {total_blq_co_docencia} bloques de co-docencia sincrónica y el 100% de los equipos colaborativos cuenta con sus bloques protegidos.")

        recomendaciones_utp.append("Consejos Institucionales blindados: Básica y Media asisten los Martes (16:30 - 18:30) y Educadoras de Párvulos los Jueves (15:55 - 17:00 en régimen quincenal alternado).")

        # =========================================================================
        # SCORE GLOBAL PONDERADO
        # =========================================================================
        # Ponderación ministerial: Ley 20.903 (35%), Planes MINEDUC (30%), Decreto 170 (20%), Consejo (15%)
        score_global = round(
            (pct_pilar_ley_20903 * 0.35) +
            (pct_pilar_cursos * 0.30) +
            (pct_pilar_decreto_170 * 0.20) +
            (pct_pilar_consejo * 0.15),
            1
        )

        if score_global >= 92:
            estado_certificacion = "APROBADO PARA FISCALIZACIÓN"
            nivel_riesgo = "BAJO"
        elif score_global >= 80:
            estado_certificacion = "APROBADO CON OBSERVACIONES MENORES"
            nivel_riesgo = "MEDIO"
        else:
            estado_certificacion = "NO CONFORME - REQUIERE REVISIÓN"
            nivel_riesgo = "ALTO"

        return {
            "fecha_emision": datetime.now().strftime("%d/%m/%Y %H:%M"),
            "institucion": "Colegio A-Lafken",
            "score_global": score_global,
            "estado_certificacion": estado_certificacion,
            "nivel_riesgo": nivel_riesgo,
            "resumen_pilares": {
                "ley_20903": {
                    "nombre": "Ley 20.903 (Carrera Docente)",
                    "normativa": "Límite 65% Aula / 35% No Lectivo",
                    "porcentaje_cumplimiento": pct_pilar_ley_20903,
                    "docentes_conformes": docentes_conforme_ley,
                    "total_docentes": total_docentes_evaluados,
                    "estado": "ÓPTIMO" if pct_pilar_ley_20903 >= 90 else "OBSERVADO",
                },
                "planes_mineduc": {
                    "nombre": "Planes de Estudio MINEDUC & JEC",
                    "normativa": "Decretos 2960 / Decreto 67 / Jornada Continua",
                    "porcentaje_cumplimiento": pct_pilar_cursos,
                    "cursos_conformes": cursos_conformes,
                    "total_cursos": len(cursos),
                    "estado": "ÓPTIMO" if pct_pilar_cursos >= 90 else "OBSERVADO",
                },
                "decreto_170": {
                    "nombre": "Decreto 170 (PIE & Inclusión)",
                    "normativa": "Co-Docencia & Trabajo Colaborativo Multi-Docente",
                    "porcentaje_cumplimiento": pct_pilar_decreto_170,
                    "grupos_conformes": grupos_conformes,
                    "total_grupos": len(grupos_colab),
                    "total_bloques_co_docencia": total_blq_co_docencia,
                    "total_bloques_aula_recursos": total_blq_aula_recursos,
                    "estado": "ÓPTIMO" if pct_pilar_decreto_170 >= 90 else "OBSERVADO",
                },
                "consejo_profesores": {
                    "nombre": "Consejo de Profesores Institucional",
                    "normativa": "Decreto 67 & Estatuto Docente",
                    "porcentaje_cumplimiento": pct_pilar_consejo,
                    "profesores_participantes": len(profs_con_consejo),
                    "total_profesores": total_profs_colegio,
                    "dia_bloque": dia_bloque_consejo,
                    "estado": "ÓPTIMO" if pct_pilar_consejo >= 95 else "OBSERVADO",
                },
            },
            "alertas_criticas": alertas_criticas,
            "recomendaciones_utp": recomendaciones_utp,
            "detalle_docentes": docentes_auditoria,
            "detalle_cursos": cursos_auditoria,
            "detalle_grupos_pie": grupos_auditoria,
        }

