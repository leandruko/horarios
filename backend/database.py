"""
database.py
Configuración de la conexión a la base de datos SQLite utilizando SQLAlchemy ORM.
"""

import os
import sys
import shutil
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

# Configuración de ruta de base de datos SQLite
if getattr(sys, "frozen", False):
    # En modo ejecutable (.exe empaquetado con PyInstaller)
    EXE_DIR = os.path.dirname(sys.executable)
    db_path = os.path.join(EXE_DIR, "horarios.db")
    # Si la base de datos no existe en la carpeta del ejecutable, copiar la plantilla incluida en el bundle
    bundle_db = os.path.join(getattr(sys, "_MEIPASS", EXE_DIR), "horarios.db")
    if not os.path.exists(db_path) and os.path.exists(bundle_db):
        try:
            shutil.copy2(bundle_db, db_path)
        except Exception as e:
            print("No se pudo copiar plantilla horarios.db:", e)
    BASE_DIR = EXE_DIR
else:
    # Modo desarrollo normal
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

SQLALCHEMY_DATABASE_URL = f"sqlite:///{os.path.join(BASE_DIR, 'horarios.db')}"

# connect_args={"check_same_thread": False} es necesario para SQLite en FastAPI (hilos concurrentes)
engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False}
)

# Habilitar claves foráneas y cascadas en SQLite
@event.listens_for(Engine, "connect")
def set_sqlite_pragma(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()

from sqlalchemy import text

def ejecutar_migraciones():
    """
    Verifica y añade de forma no destructiva nuevas columnas a tablas SQLite existentes.
    """
    with engine.connect() as conn:
        try:
            res = conn.execute(text("PRAGMA table_info(profesores)")).fetchall()
            cols_prof = [r[1] for r in res]
            if cols_prof:
                if "jornada_laboral" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN jornada_laboral VARCHAR(20) DEFAULT 'COMPLETA'"))
                if "bloques_no_disponibles" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN bloques_no_disponibles TEXT"))
                if "minutos_lectivos_manual" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_lectivos_manual INTEGER"))
                if "minutos_ley_20903" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_ley_20903 INTEGER DEFAULT 240"))
                if "minutos_coordinacion" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_coordinacion INTEGER DEFAULT 120"))
                if "minutos_reunion_pie" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_reunion_pie INTEGER DEFAULT 65"))
                if "minutos_trabajo_pedagogico" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_trabajo_pedagogico INTEGER DEFAULT 155"))
                if "minutos_colaborativo_pie" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_colaborativo_pie INTEGER DEFAULT 0"))
                if "minutos_recreo" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN minutos_recreo INTEGER DEFAULT 170"))
                if "beneficio_epja_ingreso_tardio" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN beneficio_epja_ingreso_tardio BOOLEAN DEFAULT 0"))
                if "asiste_consejo_profesores" not in cols_prof:
                    conn.execute(text("ALTER TABLE profesores ADD COLUMN asiste_consejo_profesores BOOLEAN DEFAULT 1"))
                    # Por requerimiento institucional, Cristian Alegría (14h) está exento de Consejo
                    conn.execute(text("UPDATE profesores SET asiste_consejo_profesores = 0 WHERE nombre LIKE '%Cristian Alegr%'"))
        except Exception as e:
            print("Migracion profesores advertencia:", e)

        try:
            res = conn.execute(text("PRAGMA table_info(cursos)")).fetchall()
            cols_curso = [r[1] for r in res]
            if cols_curso:
                if "jornada" not in cols_curso:
                    conn.execute(text("ALTER TABLE cursos ADD COLUMN jornada VARCHAR(20) DEFAULT 'COMPLETA'"))
        except Exception as e:
            print("Migracion cursos advertencia:", e)

        try:
            res = conn.execute(text("PRAGMA table_info(horarios_generados)")).fetchall()
            cols_horario = [r[1] for r in res]
            if cols_horario:
                if "posicion_anterior_dia" not in cols_horario:
                    conn.execute(text("ALTER TABLE horarios_generados ADD COLUMN posicion_anterior_dia VARCHAR(20)"))
                if "posicion_anterior_bloque" not in cols_horario:
                    conn.execute(text("ALTER TABLE horarios_generados ADD COLUMN posicion_anterior_bloque VARCHAR(50)"))
                if "bloque_fijo" not in cols_horario:
                    conn.execute(text("ALTER TABLE horarios_generados ADD COLUMN bloque_fijo BOOLEAN DEFAULT 0"))
        except Exception as e:
            print("Migracion horarios_generados advertencia:", e)

        try:
            res = conn.execute(text("PRAGMA table_info(bandas_electivas)")).fetchall()
            cols_banda = [r[1] for r in res]
            if cols_banda and "bloques_por_dia" not in cols_banda:
                conn.execute(text("ALTER TABLE bandas_electivas ADD COLUMN bloques_por_dia INTEGER DEFAULT 2"))
        except Exception as e:
            print("Migracion bandas_electivas advertencia:", e)

        try:
            cursos_res = conn.execute(text("SELECT nombre FROM cursos")).fetchall()
            cursos_nombres = [r[0] for r in cursos_res]
            if "EPJA Nivel 1" not in cursos_nombres:
                conn.execute(text("INSERT INTO cursos (nombre, nivel, jornada, sala) VALUES ('EPJA Nivel 1', 'EPJA', 'VESPERTINA', 'Sala EPJA 1')"))
            if "EPJA Nivel 2" not in cursos_nombres:
                conn.execute(text("INSERT INTO cursos (nombre, nivel, jornada, sala) VALUES ('EPJA Nivel 2', 'EPJA', 'VESPERTINA', 'Sala EPJA 2')"))
        except Exception as e:
            print("Migracion cursos EPJA advertencia:", e)

        try:
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS salas_compartidas (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    nombre VARCHAR(120) NOT NULL UNIQUE,
                    capacidad_simultanea INTEGER NOT NULL DEFAULT 1,
                    activa BOOLEAN DEFAULT 1
                )
            """))
            existentes = {r[0] for r in conn.execute(text("SELECT nombre FROM salas_compartidas")).fetchall()}
            salas_default = [
                ("Gimnasio Techado / Cancha", 1),
                ("Laboratorio de Ciencias", 1),
                ("Laboratorio de Informática / Enlaces", 1),
                ("Sala de Música y Sonido", 1),
                ("Taller de Artes", 1),
                ("Biblioteca CRA", 1),
            ]
            for nom_s, cap_s in salas_default:
                if nom_s not in existentes:
                    conn.execute(
                        text("INSERT INTO salas_compartidas (nombre, capacidad_simultanea, activa) VALUES (:n, :c, 1)"),
                        {"n": nom_s, "c": cap_s},
                    )
        except Exception as e:
            print("Migracion salas_compartidas advertencia:", e)

        try:
            res = conn.execute(text("PRAGMA table_info(perfiles_horario)")).fetchall()
            cols_perf = [r[1] for r in res]
            if cols_perf:
                if "codigo_version" not in cols_perf:
                    conn.execute(text("ALTER TABLE perfiles_horario ADD COLUMN codigo_version VARCHAR(24) DEFAULT 'v1.0'"))
                if "estado" not in cols_perf:
                    conn.execute(text("ALTER TABLE perfiles_horario ADD COLUMN estado VARCHAR(30) DEFAULT 'BORRADOR'"))
                if "notas_cambio" not in cols_perf:
                    conn.execute(text("ALTER TABLE perfiles_horario ADD COLUMN notas_cambio TEXT"))
                if "es_automatico" not in cols_perf:
                    conn.execute(text("ALTER TABLE perfiles_horario ADD COLUMN es_automatico BOOLEAN DEFAULT 0"))
                if "origen_version" not in cols_perf:
                    conn.execute(text("ALTER TABLE perfiles_horario ADD COLUMN origen_version VARCHAR(150)"))
                # Asignar códigos secuenciales a perfiles antiguos que aún no tenían versión
                sin_ver = conn.execute(
                    text("SELECT id FROM perfiles_horario WHERE codigo_version IS NULL OR codigo_version = '' ORDER BY fecha_creacion ASC, id ASC")
                ).fetchall()
                for idx, row in enumerate(sin_ver):
                    conn.execute(
                        text("UPDATE perfiles_horario SET codigo_version = :cv, estado = COALESCE(estado, 'BORRADOR') WHERE id = :pid"),
                        {"cv": f"v1.{idx}", "pid": row[0]},
                    )
        except Exception as e:
            print("Migracion perfiles_horario advertencia:", e)
        conn.commit()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    """
    Generador de dependencias para FastAPI. Proporciona una sesión de BD por request
    y asegura su cierre al terminar.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

