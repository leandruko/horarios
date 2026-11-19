"""
database.py
Configuración de la conexión a la base de datos SQLite utilizando SQLAlchemy ORM.
"""

import os
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

# URL para base de datos SQLite local (siempre apunta a backend/horarios.db)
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
        except Exception as e:
            print("Migracion horarios_generados advertencia:", e)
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

