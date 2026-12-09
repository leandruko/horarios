"""
services/recommendations.py
Servicio de Diagnóstico Inteligente, Recomendaciones y Optimización del Rendimiento Escolar.

Analiza:
1. Rendimiento del Solver CP-SAT y Factibilidad de Restricciones.
2. Prevención de Ausentismo Docente (Regla de días cortos: 1 a 3 bloques vs días libres).
3. Confort, Ventanas y Cumplimiento Ley 20.903 (aula vs no lectivas).
4. Continuidad Pedagógica (Bloques dobles de 90 min y distribución matutina de troncales).
5. Rotación de Espacios e Infraestructura (Gimnasio, Laboratorio, CRA, Taller de Arte).
"""

from typing import Dict, List, Any
from sqlalchemy.orm import Session, joinedload
from collections import defaultdict

import models

BLOQUES_DIURNOS = [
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
DIAS_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"]


class RecommendationsService:
    def __init__(self, db: Session):
        self.db = db

    def generar_diagnostico_completo(self) -> Dict[str, Any]:
        horarios = self.db.query(models.HorarioGenerado).all()
        profesores = (
            self.db.query(models.Profesor)
            .options(
                joinedload(models.Profesor.cargas_regulares),
                joinedload(models.Profesor.cargas_pie),
                joinedload(models.Profesor.grupos_colaborativos),
            )
            .all()
        )
        cursos = self.db.query(models.Curso).all()
        cargas = self.db.query(models.CargaAcademica).all()
        bandas = self.db.query(models.BandaElectiva).options(joinedload(models.BandaElectiva.cursos)).all()

        recomendaciones: List[Dict[str, Any]] = []

        total_horarios = len(horarios)
        if total_horarios == 0:
            return {
                "score_rendimiento_global": 0,
                "nivel": "SIN_HORARIO",
                "resumen": "Aún no se ha generado un horario en el sistema.",
                "total_recomendaciones": 1,
                "prioridad_alta": 1,
                "prioridad_media": 0,
                "optimizaciones_activas": 0,
                "recomendaciones": [
                    {
                        "id": "gen-1",
                        "categoria": "Rendimiento del Solver",
                        "titulo": "Generar horario inicial con OR-Tools CP-SAT",
                        "descripcion": "El sistema se encuentra sin solución horaria calculada. Pulsa 'Resolver Rápido' para programar automáticamente los cursos.",
                        "impacto": "ALTO",
                        "accion_sugerida": "Ejecutar motor CP-SAT",
                        "tipo_accion": "OPTIMIZAR_SOLVER",
                        "afectados": [],
                    }
                ],
                "kpis": {},
            }

        # -------------------------------------------------------------------------
        # 1. ANÁLISIS DE RENDIMIENTO DOCENTE Y PREVENCIÓN DE AUSENTISMO (DÍAS CORTOS)
        # -------------------------------------------------------------------------
        prof_dias_map = defaultdict(lambda: defaultdict(int))
        prof_ventanas_map = defaultdict(int)
        prof_dias_libres_map = defaultdict(int)

        # Mapa de actividades por docente y por día
        for h in horarios:
            p_ids = [pid for pid in (h.profesor_id, h.profesor_pie_id) if pid]
            for pid in p_ids:
                prof_dias_map[pid][h.dia] += 1

        docentes_con_dias_cortos = []
        docentes_dias_libres_ganados = 0
        total_dias_cortos_detectados = 0

        for p in profesores:
            dias_con_clases = 0
            dias_cortos_p = []
            for d in DIAS_SEMANA:
                blqs = prof_dias_map[p.id][d]
                if blqs > 0:
                    dias_con_clases += 1
                    if blqs in (1, 2, 3):
                        dias_cortos_p.append(f"{d} ({blqs} blq)")
                        total_dias_cortos_detectados += 1

            dias_libres = 5 - dias_con_clases
            prof_dias_libres_map[p.id] = dias_libres
            if dias_libres > 0:
                docentes_dias_libres_ganados += dias_libres

            if dias_cortos_p:
                docentes_con_dias_cortos.append({
                    "id": p.id,
                    "nombre": p.nombre.split("(")[0].strip(),
                    "tipo": p.tipo,
                    "dias_cortos": dias_cortos_p,
                })

        if docentes_con_dias_cortos:
            nombres_cortos = [d["nombre"] for d in docentes_con_dias_cortos[:4]]
            recomendaciones.append({
                "id": "doc-dias-cortos",
                "categoria": "Bienestar y Asistencia Docente",
                "titulo": f"Mitigar {total_dias_cortos_detectados} día(s) con baja carga (1 a 3 bloques)",
                "descripcion": (
                    f"Se detectaron {len(docentes_con_dias_cortos)} docentes con jornadas cortas de 1 a 3 bloques dentro del día. "
                    "Existe tendencia histórica de inasistencia o desmotivación cuando un docente asiste a la escuela por menos de 4 bloques. "
                    "Se recomienda concentrar sus clases en días contiguos o asignarles bloques de Turno de Patio o Trabajo Pedagógico para justificar su jornada."
                ),
                "impacto": "ALTO" if len(docentes_con_dias_cortos) > 4 else "MEDIO",
                "accion_sugerida": "Asignar bloques pedagógicos o ejecutar Optimización Profunda",
                "tipo_accion": "VER_GRILLA",
                "afectados": [f"{d['nombre']}: {', '.join(d['dias_cortos'])}" for d in docentes_con_dias_cortos],
            })
        else:
            recomendaciones.append({
                "id": "doc-dias-cortos-ok",
                "categoria": "Bienestar y Asistencia Docente",
                "titulo": "Excelente compactación de jornadas diarias",
                "descripcion": "Ningún docente asiste al colegio por menos de 4 bloques. La asistencia y continuidad laboral están perfectamente aseguradas.",
                "impacto": "OPTIMIZADO",
                "accion_sugerida": "Mantener distribución actual",
                "tipo_accion": "INFO",
                "afectados": [],
            })

        # -------------------------------------------------------------------------
        # 2. ANÁLISIS DE VENTANAS Y HUECOS ENTRE CLASES
        # -------------------------------------------------------------------------
        bloque_orden_dict = {b: i for i, b in enumerate(BLOQUES_DIURNOS)}
        docentes_con_ventanas = []
        total_ventanas = 0

        for p in profesores:
            h_prof = [h for h in horarios if h.profesor_id == p.id or h.profesor_pie_id == p.id]
            dias_indices = defaultdict(list)
            for h in h_prof:
                if h.bloque in bloque_orden_dict:
                    dias_indices[h.dia].append(bloque_orden_dict[h.bloque])

            ventanas_prof = 0
            detalles_ventanas = []
            for d, idxs in dias_indices.items():
                if len(idxs) > 1:
                    min_i, max_i = min(idxs), max(idxs)
                    huecos = (max_i - min_i + 1) - len(set(idxs))
                    if huecos > 0:
                        ventanas_prof += huecos
                        detalles_ventanas.append(f"{d} ({huecos} blq vacío)")

            if ventanas_prof > 0:
                total_ventanas += ventanas_prof
                docentes_con_ventanas.append({
                    "id": p.id,
                    "nombre": p.nombre.split("(")[0].strip(),
                    "total": ventanas_prof,
                    "detalles": detalles_ventanas,
                })

        if total_ventanas > 0:
            recomendaciones.append({
                "id": "doc-ventanas",
                "categoria": "Bienestar y Asistencia Docente",
                "titulo": f"Compactar {total_ventanas} ventana(s) en {len(docentes_con_ventanas)} docente(s)",
                "descripcion": (
                    f"Existen {total_ventanas} bloques intermedios desocupados entre clases. "
                    "Puedes cerrar estas ventanas automáticamente con el algoritmo de compactación o asignar actividades directas (Turnos de recreo, Refuerzo en biblioteca o Preparación de clases)."
                ),
                "impacto": "MEDIO",
                "accion_sugerida": "Compactar Ventanas Automáticamente",
                "tipo_accion": "COMPACTAR_VENTANAS",
                "afectados": [f"{d['nombre']}: {', '.join(d['detalles'])}" for d in docentes_con_ventanas[:8]],
            })
        else:
            recomendaciones.append({
                "id": "doc-ventanas-ok",
                "categoria": "Bienestar y Asistencia Docente",
                "titulo": "0 Ventanas: Horarios 100% continuos",
                "descripcion": "Todos los docentes tienen bloques de clase continuos sin tiempos muertos no remunerados.",
                "impacto": "OPTIMIZADO",
                "accion_sugerida": "Confort docente al máximo",
                "tipo_accion": "INFO",
                "afectados": [],
            })

        # -------------------------------------------------------------------------
        # 3. BALANCE CONTRACTUAL Y LEY 20.903
        # -------------------------------------------------------------------------
        docentes_con_saldo_horas = []
        for p in profesores:
            h_prof = [h for h in horarios if h.profesor_id == p.id or h.profesor_pie_id == p.id]
            blqs_aula = sum(
                1 for h in h_prof
                if h.tipo_actividad in ("CLASE_REGULAR", "CO_DOCENCIA", "AULA_RECURSOS", "ELECTIVO")
            )
            min_aula = p.minutos_lectivos_manual if p.minutos_lectivos_manual is not None else (blqs_aula * 45)
            min_totales = (
                min_aula
                + (p.minutos_ley_20903 or 0)
                + (p.minutos_coordinacion or 0)
                + (p.minutos_reunion_pie or 0)
                + (p.minutos_trabajo_pedagogico or 0)
                + (p.minutos_colaborativo_pie or 0)
                + (p.minutos_recreo or 0)
            )
            contrato_min = (p.horas_contrato or 30) * 60
            dif = contrato_min - min_totales
            if dif > 60:  # Le falta más de 1 hora
                docentes_con_saldo_horas.append({
                    "nombre": p.nombre.split("(")[0].strip(),
                    "horas_contrato": p.horas_contrato,
                    "faltan_min": dif,
                    "faltan_str": f"{dif // 60}h {dif % 60}m",
                })

        if docentes_con_saldo_horas:
            recomendaciones.append({
                "id": "ley-saldo-horas",
                "categoria": "Cumplimiento y Contratos",
                "titulo": f"Equilibrar carga no lectiva en {len(docentes_con_saldo_horas)} docente(s)",
                "descripcion": (
                    f"Hay {len(docentes_con_saldo_horas)} profesores cuyo contrato aún tiene horas no lectivas pendientes de asignar "
                    "(preparación de evaluaciones, trabajo pedagógico institucional o atención de apoderados según la Ley 20.903). "
                    "El botón 'Auto-rellenar Horas' equilibra automáticamente los saldos."
                ),
                "impacto": "MEDIO",
                "accion_sugerida": "Auto-rellenar saldos no lectivos Ley 20.903",
                "tipo_accion": "EQUILIBRAR_HORAS",
                "afectados": [f"{d['nombre']}: faltan {d['faltan_str']}" for d in docentes_con_saldo_horas[:6]],
            })

        # -------------------------------------------------------------------------
        # 4. CONTINUIDAD PEDAGÓGICA EN CURSOS (BLOQUES DOBLES DE 90 MINUTOS)
        # -------------------------------------------------------------------------
        # Detectar asignaturas con 2 bloques semanales que quedaron separadas en días distintos
        bloques_separados_cursos = 0
        cursos_afectados_sep = defaultdict(list)

        for c in cursos:
            cargas_c = [cg for cg in cargas if cg.curso_id == c.id and (cg.bloques_totales == 2)]
            for cg in cargas_c:
                h_cg = [h for h in horarios if h.carga_academica_id == cg.id]
                dias_asig = {h.dia for h in h_cg}
                if len(h_cg) == 2 and len(dias_asig) == 2:
                    bloques_separados_cursos += 1
                    cursos_afectados_sep[c.nombre].append(cg.asignatura)

        if bloques_separados_cursos > 0:
            recomendaciones.append({
                "id": "ped-dobles-separados",
                "categoria": "Continuidad Pedagógica",
                "titulo": f"Unificar {bloques_separados_cursos} bloque(s) de 2 horas en sesiones dobles continuas",
                "descripcion": (
                    f"Se detectaron {bloques_separados_cursos} asignaturas de 2 horas que quedaron divididas en días diferentes de 45 min. "
                    "Pedagógicamente se recomienda que se impartan en un único bloque de 90 minutos para optimizar la concentración y desarrollo de talleres."
                ),
                "impacto": "MEDIO",
                "accion_sugerida": "Ejecutar Optimización Profunda de 1 minuto",
                "tipo_accion": "OPTIMIZAR_SOLVER",
                "afectados": [f"{cur}: {', '.join(asigs)}" for cur, asigs in list(cursos_afectados_sep.items())[:5]],
            })
        else:
            recomendaciones.append({
                "id": "ped-dobles-ok",
                "categoria": "Continuidad Pedagógica",
                "titulo": "Continuidad 100% de bloques dobles de 90 minutos",
                "descripcion": "Todas las asignaturas de 2 o más horas están agrupadas en bloques dobles continuos sin fragmentaciones.",
                "impacto": "OPTIMIZADO",
                "accion_sugerida": "Estructura pedagógica óptima",
                "tipo_accion": "INFO",
                "afectados": [],
            })

        # -------------------------------------------------------------------------
        # 5. ROTACIÓN Y DISPONIBILIDAD DE ESPACIOS E INFRAESTRUCTURA
        # -------------------------------------------------------------------------
        salas_utilizadas = defaultdict(lambda: defaultdict(list))
        for h in horarios:
            if h.sala and h.sala not in (
                "Sala de Profesores", "Sala de Clases", "Sala de Reuniones UTP",
                "Comedor de Profesores / Auditorio", "Sala de Profesores (Módulo Parvularia)"
            ):
                salas_utilizadas[h.sala][(h.dia, h.bloque)].append(h)

        topes_espacios = 0
        salas_con_conflicto = set()
        for s_nom, ocup in salas_utilizadas.items():
            if any(k in s_nom.lower() for k in ("profesor", "comedor", "auditorio", "consejo", "reuniones", "patio")):
                continue
            for (d, b), items in ocup.items():
                cursos_distintos = {
                    it.curso_id for it in items
                    if it.curso_id and it.tipo_actividad not in ("CONSEJO_PROFESORES", "CO_DOCENCIA", "ELECTIVO")
                }
                if len(cursos_distintos) > 1:
                    topes_espacios += 1
                    salas_con_conflicto.add(s_nom)

        if topes_espacios > 0:
            recomendaciones.append({
                "id": "infra-espacios-tope",
                "categoria": "Infraestructura y Recursos",
                "titulo": f"Resolver {topes_espacios} coincidencia(s) en espacios especializados",
                "descripcion": f"Cursos distintos coinciden en el mismo bloque en: {', '.join(salas_con_conflicto)}.",
                "impacto": "ALTO",
                "accion_sugerida": "Reasignar sala en la grilla",
                "tipo_accion": "VER_GRILLA",
                "afectados": list(salas_con_conflicto),
            })
        else:
            recomendaciones.append({
                "id": "infra-espacios-ok",
                "categoria": "Infraestructura y Recursos",
                "titulo": "Uso armónico de laboratorios, talleres y gimnasio",
                "descripcion": "No se registran colisiones ni sobreocupación en salas de ciencias, artes ni recintos deportivos.",
                "impacto": "OPTIMIZADO",
                "accion_sugerida": "Infraestructura en balance",
                "tipo_accion": "INFO",
                "afectados": [],
            })

        # -------------------------------------------------------------------------
        # 6. COBERTURA CURRICULAR DE 3° Y 4° MEDIO (PLAN COMÚN + ELECTIVOS)
        # -------------------------------------------------------------------------
        c3 = next((c for c in cursos if c.nombre == "3° Medio"), None)
        c4 = next((c for c in cursos if c.nombre == "4° Medio"), None)
        if c3 and c4:
            h3 = [h for h in horarios if h.curso_id == c3.id]
            h4 = [h for h in horarios if h.curso_id == c4.id]
            # Bandas electivas compartidas = 18 bloques
            tot_3 = len(h3) + (len(bandas) * 6 if bandas else 0)
            tot_4 = len(h4) + (len(bandas) * 6 if bandas else 0)

            if tot_3 == 42 and tot_4 == 42:
                recomendaciones.append({
                    "id": "media-malla-ok",
                    "categoria": "Continuidad Pedagógica",
                    "titulo": "Malla oficial 3° y 4° Medio al 100% (42 bloques exactos)",
                    "descripcion": (
                        "3° y 4° Medio cuentan con sus 24 bloques de Plan Común MINEDUC y sus 18 bloques de Electivos simultáneos "
                        "sin vacíos y sin talleres inventados."
                    ),
                    "impacto": "OPTIMIZADO",
                    "accion_sugerida": "Plan curricular ministerial perfecto",
                    "tipo_accion": "INFO",
                    "afectados": [],
                })

        # -------------------------------------------------------------------------
        # CÁLCULO DE SCORE GLOBAL (0 a 100)
        # -------------------------------------------------------------------------
        # Base 100
        score = 100
        # Penalización por días cortos (hasta -15)
        score -= min(15, len(docentes_con_dias_cortos) * 3)
        # Penalización por ventanas (hasta -15)
        score -= min(15, total_ventanas * 2)
        # Penalización por bloques separados de 2 horas (hasta -10)
        score -= min(10, bloques_separados_cursos * 2)
        # Penalización por saldo de horas no lectivas (hasta -10)
        score -= min(10, len(docentes_con_saldo_horas) * 2)
        # Bonificación por días libres completos logrados (+5)
        if docentes_dias_libres_ganados > 10:
            score = min(100, score + 4)

        score = max(50, min(100, score))

        prioridad_alta = sum(1 for r in recomendaciones if r["impacto"] == "ALTO")
        prioridad_media = sum(1 for r in recomendaciones if r["impacto"] == "MEDIO")
        optimizadas = sum(1 for r in recomendaciones if r["impacto"] == "OPTIMIZADO")

        nivel_texto = (
            "EXCELENTE" if score >= 90 else "BUENO" if score >= 75 else "MEJORABLE"
        )

        return {
            "score_rendimiento_global": round(score, 1),
            "nivel": nivel_texto,
            "resumen": (
                f"Horario escolar con calificación de {score}/100 ({nivel_texto}). "
                f"Se detectaron {prioridad_alta} recomendación(es) de alta prioridad y {prioridad_media} de mejora operativa."
            ),
            "total_recomendaciones": len(recomendaciones),
            "prioridad_alta": prioridad_alta,
            "prioridad_media": prioridad_media,
            "optimizaciones_activas": optimizadas,
            "recomendaciones": recomendaciones,
            "kpis": {
                "total_bloques_programados": total_horarios,
                "total_docentes_evaluados": len(profesores),
                "docentes_con_dias_libres": docentes_dias_libres_ganados,
                "docentes_con_dias_cortos": len(docentes_con_dias_cortos),
                "total_ventanas_colegio": total_ventanas,
                "bloques_separados_90m": bloques_separados_cursos,
            },
        }
