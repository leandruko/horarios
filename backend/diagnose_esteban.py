from database import SessionLocal
import models

db = SessionLocal()
p = db.query(models.Profesor).filter(models.Profesor.nombre.contains("Esteban Paredes")).first()

print("Profesor:", p.nombre)
print("Tipo:", p.tipo)
print("Jornada:", p.jornada_laboral)
print("Horas contrato:", p.horas_contrato)
print("Ley:", p.horas_ley_20903)
print("Coord:", p.horas_coordinacion)
print("Apod:", p.horas_atencion_apoderados)
print("Trab ped:", p.horas_trabajo_pedagogico)
print("Bloques no disp:", p.bloques_no_disponibles)

cargas = db.query(models.CargaAcademica).filter(
    (models.CargaAcademica.profesor_regular_id == p.id) | (models.CargaAcademica.profesor_pie_id == p.id)
).all()

print(f"Cargas ({len(cargas)}):")
for cg in cargas:
    curso = cg.curso
    print(f"  - Asignatura: {cg.asignatura}, Curso: {curso.nombre} (Nivel: {curso.nivel}, Jornada: {getattr(curso, 'jornada', None)}), Totales: {cg.bloques_totales}, CoDoc: {cg.bloques_co_docencia}, AR: {cg.bloques_aula_recursos}")

db.close()
