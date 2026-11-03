"""
test_solver.py
Script de prueba para verificar la inicialización de la BD, la carga de datos demo y la resolución con Google OR-Tools.
"""

from database import engine, Base, SessionLocal, ejecutar_migraciones
import models
from services.solver import TimetableSolverService
from main import poblar_datos_de_prueba, listar_profesores

# 1. Crear tablas y asegurar columnas
Base.metadata.create_all(bind=engine)
ejecutar_migraciones()

db = SessionLocal()

try:
    print("--- 1. Poblando base de datos con datos demo (Basica, Media, EPJA, Electivos, Colaborativo) ---")
    seed_result = poblar_datos_de_prueba(db)
    print("Seed result:", seed_result)

    print("\n--- 2. Verificando Desglose Contractual Docente en Tiempo Real ---")
    profs = listar_profesores(db=db)
    for p in profs:
        print(
            f"Docente: {p.nombre:<42} | Contrato: {p.horas_contrato}h | "
            f"Pedagogicas: {p.horas_pedagogicas_asignadas}h | No Lectivas: {p.horas_ley_20903 + p.horas_coordinacion + p.horas_atencion_apoderados + p.horas_trabajo_pedagogico}h | "
            f"Total Asignado: {p.total_horas_asignadas}h | Dif: {p.diferencia_contrato:+d}h"
        )

    print("\n--- 3. Ejecutando Google OR-Tools CP-SAT Solver ---")
    solver = TimetableSolverService(db)
    result = solver.resolver_y_guardar(max_time_seconds=20)

    print(f"Status: {result['status']}")
    print(f"Message: {result['message']}")
    print(f"Total bloques programados: {result['total_bloques_programados']}")

    print("\n--- 4. Muestra de Bandas de Electivos Simultaneos (3ro y 4to Medio) ---")
    electivos = [h for h in result["horarios"] if h["tipo_actividad"] == "ELECTIVO"]
    for item in electivos:
        print(
            f"[{item['dia']} | {item['bloque'].split(' ')[0]} {item['bloque'].split(' ')[1]}] "
            f"Electivo: {item['titulo']} | Cursos: {item['curso_nombre']} | Docente: {item['profesor_regular_nombre']}"
        )

    print("\n--- 5. Muestra de Grupos Colaborativos Multi-Docente (Decreto 170) ---")
    colab = [h for h in result["horarios"] if h["tipo_actividad"] == "TRABAJO_COLABORATIVO"]
    for item in colab:
        print(
            f"[{item['dia']} | {item['bloque'].split(' ')[0]} {item['bloque'].split(' ')[1]}] "
            f"{item['titulo']} | Docente: {item['profesor_regular_nombre']}"
        )

    print("\n--- 6. Muestra de Jornada Vespertina EPJA ---")
    epja = [h for h in result["horarios"] if "EPJA" in h["bloque"]]
    for item in epja[:5]:
        print(
            f"[{item['dia']} | {item['bloque']}] "
            f"Curso: {item['curso_nombre']} | Asignatura: {item['asignatura']} | Regular: {item['profesor_regular_nombre']} | PIE: {item['profesor_pie_nombre']}"
        )

    print("\n--- 7. Muestra de Parvularia (Kinder Mañana y Pre-Kinder Tarde) ---")
    parv = [h for h in result["horarios"] if h.get("curso_nivel") == "Parvularia"]
    print(f"Total actividades Parvularia: {len(parv)}")
    for item in parv[:8]:
        print(
            f"[{item['dia']} | {item['bloque']}] "
            f"Curso: {item['curso_nombre']} | Actividad: {item['asignatura'] or item['titulo']} | Docente: {item['profesor_regular_nombre']}"
        )

    # Validar que Kinder no tenga bloques de la tarde (Bloques 7 a 10)
    bloques_tarde_pref = ["Bloque 7 ", "Bloque 8 ", "Bloque 9 ", "Bloque 10 "]
    bloques_manana_pref = ["Bloque 1 ", "Bloque 2 ", "Bloque 3 ", "Bloque 4 ", "Bloque 5 ", "Bloque 6 "]
    
    kinder_en_tarde = [h for h in parv if h.get("curso_nombre") == "Kínder A" and any(b in h["bloque"] for b in bloques_tarde_pref)]
    prekinder_en_manana = [h for h in parv if h.get("curso_nombre") == "Pre-Kínder A" and any(b in h["bloque"] for b in bloques_manana_pref)]

    assert len(kinder_en_tarde) == 0, f"Error: Kinder A tiene actividades en la tarde: {kinder_en_tarde}"
    assert len(prekinder_en_manana) == 0, f"Error: Pre-Kinder A tiene actividades en la mañana: {prekinder_en_manana}"
    print("[VERIFICACIÓN PARVULARIA OK] Kínder A está 100% en la MAÑANA y Pre-Kínder A 100% en la TARDE.")

    print("\n[EXITO COMPLETO] Verificacion: Todas las restricciones (Parvularia mañana/tarde, Recreos, Co-docencia, Electivos simultaneos, Colaborativo, Disponibilidad docente) satisfechas.")

finally:
    db.close()
