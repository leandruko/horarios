"""
database.py
Configuración híbrida de base de datos con SQLAlchemy ORM:
- Modo Local (por defecto): SQLite (`horarios.db` junto al `.exe` o en `backend/`).
- Modo Nube (Supabase): PostgreSQL compartido mediante `DATABASE_URL` o `cloud_config.json`
  para que 2 o más usuarios con su `.exe` local trabajen sincronizados en vivo.
"""

import json
import os
import sys
import shutil
from urllib.parse import urlparse
from typing import Dict, Any, Optional
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

# Determinar carpeta base persistente
if getattr(sys, "frozen", False):
    EXE_DIR = os.path.dirname(sys.executable)
    db_path_init = os.path.join(EXE_DIR, "horarios.db")
    bundle_db = os.path.join(getattr(sys, "_MEIPASS", EXE_DIR), "horarios.db")
    if not os.path.exists(db_path_init) and os.path.exists(bundle_db):
        try:
            shutil.copy2(bundle_db, db_path_init)
        except Exception as e:
            print("No se pudo copiar plantilla horarios.db:", e)
    BASE_DIR = EXE_DIR
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

LOCAL_DB_PATH = os.path.join(BASE_DIR, "horarios.db")
LOCAL_SQLITE_URL = f"sqlite:///{LOCAL_DB_PATH}"
CLOUD_CONFIG_PATH = os.path.join(BASE_DIR, "cloud_config.json")
APPDATA_CONFIG_DIR = os.path.join(
    os.environ.get("APPDATA") or os.path.expanduser("~"),
    "Horarios_ALafken",
)
APPDATA_CONFIG_PATH = os.path.join(APPDATA_CONFIG_DIR, "cloud_config.json")
_CLOUD_CONFIG_CACHE: Optional[Dict[str, Any]] = None


def normalizar_database_url(raw_url: str) -> str:
    """Normaliza URIs de Supabase/PostgreSQL para SQLAlchemy + psycopg2 con SSL."""
    url = (raw_url or "").strip()
    if not url:
        return ""
    if url.startswith("postgres://"):
        url = "postgresql+psycopg2://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg2://" + url[len("postgresql://"):]

    if url.startswith("postgresql+psycopg2://") and "sslmode=" not in url.lower():
        if "localhost" not in url.lower() and "127.0.0.1" not in url.lower():
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}sslmode=require"
    return url


def leer_cloud_config(forzar_disco: bool = False) -> Dict[str, Any]:
    """Lee la configuración de nube (local junto al .exe o persistente en %APPDATA%, cacheada en RAM)."""
    global _CLOUD_CONFIG_CACHE
    if _CLOUD_CONFIG_CACHE is not None and not forzar_disco:
        return dict(_CLOUD_CONFIG_CACHE)

    for ruta in (CLOUD_CONFIG_PATH, APPDATA_CONFIG_PATH):
        if os.path.exists(ruta):
            try:
                with open(ruta, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict) and (data.get("database_url") or data.get("modo") == "cloud"):
                        _CLOUD_CONFIG_CACHE = dict(data)
                        # Si vino desde %APPDATA% (tras actualizar el .zip), reflejar junto al .exe
                        if ruta == APPDATA_CONFIG_PATH and not os.path.exists(CLOUD_CONFIG_PATH):
                            try:
                                with open(CLOUD_CONFIG_PATH, "w", encoding="utf-8") as fw:
                                    json.dump(data, fw, ensure_ascii=False, indent=2)
                            except Exception:
                                pass
                        return dict(data)
            except Exception:
                pass

    default_cfg = {"modo": "local", "database_url": "", "usuario_nombre": ""}
    _CLOUD_CONFIG_CACHE = dict(default_cfg)
    return default_cfg


def guardar_cloud_config(modo: str, database_url: str = "", usuario_nombre: str = "") -> None:
    global _CLOUD_CONFIG_CACHE
    payload = {
        "modo": "cloud" if modo == "cloud" else "local",
        "database_url": (database_url or "").strip(),
        "usuario_nombre": (usuario_nombre or "").strip(),
    }
    with open(CLOUD_CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    try:
        os.makedirs(APPDATA_CONFIG_DIR, exist_ok=True)
        with open(APPDATA_CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
    except Exception:
        pass
    _CLOUD_CONFIG_CACHE = dict(payload)


def _resolver_url_inicial() -> str:
    env_url = os.environ.get("DATABASE_URL", "").strip()
    if env_url:
        return normalizar_database_url(env_url)
    cfg = leer_cloud_config()
    if cfg.get("modo") == "cloud" and cfg.get("database_url"):
        return normalizar_database_url(cfg["database_url"])
    return LOCAL_SQLITE_URL


def crear_engine_para_url(url: str):
    """Crea un engine SQLAlchemy optimizado para SQLite o PostgreSQL (Supabase)."""
    if url.startswith("sqlite"):
        eng = create_engine(url, connect_args={"check_same_thread": False})

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return eng

    return create_engine(
        url,
        pool_pre_ping=False,
        pool_recycle=180,
        pool_size=2,
        max_overflow=1,
        pool_timeout=15,
        connect_args={
            "connect_timeout": 10,
            "keepalives": 1,
            "keepalives_idle": 30,
            "keepalives_interval": 10,
            "keepalives_count": 5,
        },
    )


SQLALCHEMY_DATABASE_URL = _resolver_url_inicial()

try:
    engine = crear_engine_para_url(SQLALCHEMY_DATABASE_URL)
    # Verificar conectividad si arranca en modo nube; si no hay internet, volver a local sin crashear el .exe
    if not SQLALCHEMY_DATABASE_URL.startswith("sqlite"):
        with engine.connect() as _test_conn:
            _test_conn.execute(text("SELECT 1"))
except Exception as _boot_err:
    print(f"[AVISO NUBE] No se pudo conectar a PostgreSQL al iniciar ({_boot_err}). Usando SQLite local.")
    SQLALCHEMY_DATABASE_URL = LOCAL_SQLITE_URL
    engine = crear_engine_para_url(SQLALCHEMY_DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def es_postgresql() -> bool:
    return not SQLALCHEMY_DATABASE_URL.startswith("sqlite")


def enmascarar_url(url: str) -> str:
    if not url or url.startswith("sqlite"):
        return "horarios.db (Local)"
    try:
        p = urlparse(url.replace("postgresql+psycopg2://", "postgresql://"))
        host = p.hostname or "supabase"
        port = f":{p.port}" if p.port else ""
        dbname = p.path or "/postgres"
        user = p.username or "postgres"
        return f"{user}@{host}{port}{dbname}"
    except Exception:
        return "PostgreSQL (Supabase)"


def obtener_estado_conexion() -> Dict[str, Any]:
    cfg = leer_cloud_config()
    return {
        "modo_bd": "POSTGRESQL" if es_postgresql() else "SQLITE",
        "conectado_nube": es_postgresql(),
        "destino": enmascarar_url(SQLALCHEMY_DATABASE_URL),
        "tiene_config_guardada": bool(cfg.get("database_url")),
        "usuario_nombre": cfg.get("usuario_nombre") or "",
        "config_path": CLOUD_CONFIG_PATH,
    }


def reconectar_bd(nueva_url: Optional[str] = None) -> Dict[str, Any]:
    """
    Reconfigura dinámicamente `engine` y `SessionLocal` en caliente (SQLite <-> Supabase PostgreSQL)
    sin necesidad de reiniciar el ejecutable.
    """
    global engine, SQLALCHEMY_DATABASE_URL

    destino_url = normalizar_database_url(nueva_url) if nueva_url else LOCAL_SQLITE_URL
    nuevo_engine = crear_engine_para_url(destino_url)

    # Validar conexión real antes de sustituir el engine activo
    with nuevo_engine.connect() as conn:
        conn.execute(text("SELECT 1"))

    antiguo_engine = engine
    engine = nuevo_engine
    SQLALCHEMY_DATABASE_URL = destino_url
    SessionLocal.configure(bind=engine)

    try:
        antiguo_engine.dispose()
    except Exception:
        pass

    Base.metadata.create_all(bind=engine)
    ejecutar_migraciones()
    return obtener_estado_conexion()


def ejecutar_migraciones():
    """
    Verifica y añade de forma no destructiva columnas y catálogos base.
    100% compatible con SQLite local y PostgreSQL (Supabase).
    """
    inspector = inspect(engine)
    tablas_existentes = set(inspector.get_table_names())
    es_pg = es_postgresql()
    bool_false = "FALSE" if es_pg else "0"
    bool_true = "TRUE" if es_pg else "1"

    def _cols(tabla: str) -> set:
        if tabla not in tablas_existentes:
            return set()
        return {c["name"] for c in inspector.get_columns(tabla)}

    with engine.connect() as conn:
        try:
            cols_prof = _cols("profesores")
            if cols_prof:
                alter_profs = [
                    ("jornada_laboral", "VARCHAR(20) DEFAULT 'COMPLETA'"),
                    ("bloques_no_disponibles", "TEXT"),
                    ("minutos_lectivos_manual", "INTEGER"),
                    ("minutos_ley_20903", "INTEGER DEFAULT 240"),
                    ("minutos_coordinacion", "INTEGER DEFAULT 120"),
                    ("minutos_reunion_pie", "INTEGER DEFAULT 65"),
                    ("minutos_trabajo_pedagogico", "INTEGER DEFAULT 155"),
                    ("minutos_colaborativo_pie", "INTEGER DEFAULT 0"),
                    ("minutos_recreo", "INTEGER DEFAULT 170"),
                    ("beneficio_epja_ingreso_tardio", f"BOOLEAN DEFAULT {bool_false}"),
                    ("asiste_consejo_profesores", f"BOOLEAN DEFAULT {bool_true}"),
                ]
                for col, ddl in alter_profs:
                    if col not in cols_prof:
                        conn.execute(text(f"ALTER TABLE profesores ADD COLUMN {col} {ddl}"))
                        if col == "asiste_consejo_profesores":
                            conn.execute(
                                text(f"UPDATE profesores SET asiste_consejo_profesores = {bool_false} WHERE nombre LIKE '%Cristian Alegr%'")
                            )
        except Exception as e:
            print("Migracion profesores advertencia:", e)

        try:
            cols_curso = _cols("cursos")
            if cols_curso and "jornada" not in cols_curso:
                conn.execute(text("ALTER TABLE cursos ADD COLUMN jornada VARCHAR(20) DEFAULT 'COMPLETA'"))
        except Exception as e:
            print("Migracion cursos advertencia:", e)

        try:
            cols_horario = _cols("horarios_generados")
            if cols_horario:
                if "posicion_anterior_dia" not in cols_horario:
                    conn.execute(text("ALTER TABLE horarios_generados ADD COLUMN posicion_anterior_dia VARCHAR(20)"))
                if "posicion_anterior_bloque" not in cols_horario:
                    conn.execute(text("ALTER TABLE horarios_generados ADD COLUMN posicion_anterior_bloque VARCHAR(50)"))
                if "bloque_fijo" not in cols_horario:
                    conn.execute(text(f"ALTER TABLE horarios_generados ADD COLUMN bloque_fijo BOOLEAN DEFAULT {bool_false}"))
        except Exception as e:
            print("Migracion horarios_generados advertencia:", e)

        try:
            cols_banda = _cols("bandas_electivas")
            if cols_banda and "bloques_por_dia" not in cols_banda:
                conn.execute(text("ALTER TABLE bandas_electivas ADD COLUMN bloques_por_dia INTEGER DEFAULT 2"))
        except Exception as e:
            print("Migracion bandas_electivas advertencia:", e)

        try:
            if "salas_compartidas" in tablas_existentes:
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
                            text(f"INSERT INTO salas_compartidas (nombre, capacidad_simultanea, activa) VALUES (:n, :c, {bool_true})"),
                            {"n": nom_s, "c": cap_s},
                        )
        except Exception as e:
            print("Migracion salas_compartidas advertencia:", e)

        try:
            cols_perf = _cols("perfiles_horario")
            if cols_perf:
                for col, ddl in [
                    ("codigo_version", "VARCHAR(24) DEFAULT 'v1.0'"),
                    ("estado", "VARCHAR(30) DEFAULT 'BORRADOR'"),
                    ("notas_cambio", "TEXT"),
                    ("es_automatico", f"BOOLEAN DEFAULT {bool_false}"),
                    ("origen_version", "VARCHAR(150)"),
                ]:
                    if col not in cols_perf:
                        conn.execute(text(f"ALTER TABLE perfiles_horario ADD COLUMN {col} {ddl}"))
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

        try:
            cols_sync = _cols("sync_estado")
            if cols_sync:
                for col, ddl in [
                    ("generando_activo", f"BOOLEAN DEFAULT {bool_false}"),
                    ("generando_por", "VARCHAR(100)"),
                    ("generando_desde", "TIMESTAMP" if es_pg else "DATETIME"),
                ]:
                    if col not in cols_sync:
                        conn.execute(text(f"ALTER TABLE sync_estado ADD COLUMN {col} {ddl}"))
                existe_sync = conn.execute(text("SELECT id FROM sync_estado WHERE id = 1")).fetchone()
                if not existe_sync:
                    conn.execute(
                        text(
                            f"INSERT INTO sync_estado (id, revision, ultimo_autor, ultimo_resumen, generando_activo) "
                            f"VALUES (1, 1, 'Sistema', 'Estado inicial', {bool_false})"
                        )
                    )
        except Exception as e:
            print("Migracion sync_estado advertencia:", e)

        conn.commit()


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
