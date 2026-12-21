"""
services/cloud_sync.py
Sincronización en vivo y migración SQLite <-> Supabase PostgreSQL para el modo híbrido:
- Permite conectar 2 o más ejecutables `.exe` locales a la misma base de datos PostgreSQL en Supabase.
- Migra completamente `horarios.db` hacia Supabase (reseteando secuencias SERIAL de PostgreSQL).
- Lleva un contador global de revisión (`sync_estado`) para avisar y refrescar automáticamente
  la pantalla del otro usuario cuando hay cambios.
"""

import asyncio
import json
import os
import select
import shutil
import threading
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session, sessionmaker

import database
import models

_SYNC_WRITE_LOCK = threading.Lock()
_HORARIOS_CACHE: Dict[str, Any] = {"url": None, "revision": None, "payload": None}
_BOOTSTRAP_CACHE: Dict[str, Any] = {"url": None, "revision": None, "payload": None}

# Estado en memoria del candado global de generación (evita consultas extra en middleware)
LOCK_GENERACION_TIMEOUT_SEG = 180
_GENERANDO_STATE: Dict[str, Any] = {
    "activo": False,
    "por": None,
    "desde_ts": 0.0,
    "es_local": False,
}

# Suscriptores SSE activos: lista de tuplas (asyncio.AbstractEventLoop, asyncio.Queue)
_SSE_LOCK = threading.Lock()
_SSE_SUBSCRIBERS: List[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []

# Control del hilo LISTEN de PostgreSQL (real-time push)
_PG_LISTENER_LOCK = threading.Lock()
_PG_LISTENER_STOP: Optional[threading.Event] = None
_PG_LISTENER_THREAD: Optional[threading.Thread] = None
_PG_LISTENER_URL: Optional[str] = None
_PG_LISTENER_CONECTADO: bool = False


def suscribir_sse(loop: asyncio.AbstractEventLoop) -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=32)
    with _SSE_LOCK:
        _SSE_SUBSCRIBERS.append((loop, q))
    return q


def desuscribir_sse(q: asyncio.Queue) -> None:
    with _SSE_LOCK:
        _SSE_SUBSCRIBERS[:] = [(lp, item) for (lp, item) in _SSE_SUBSCRIBERS if item is not q]


def publicar_evento_sse(evento: Dict[str, Any]) -> None:
    """Empuja un evento real-time a todos los navegadores conectados vía SSE."""
    with _SSE_LOCK:
        suscriptores = list(_SSE_SUBSCRIBERS)
    for loop, q in suscriptores:
        try:
            def _put(queue=q, data=evento):
                if queue.full():
                    try:
                        queue.get_nowait()
                    except Exception:
                        pass
                try:
                    queue.put_nowait(data)
                except Exception:
                    pass
            loop.call_soon_threadsafe(_put)
        except Exception:
            pass


def _dsn_psycopg2_desde_sqlalchemy(url: str) -> str:
    dsn = (url or "").strip()
    if dsn.startswith("postgresql+psycopg2://"):
        dsn = "postgresql://" + dsn[len("postgresql+psycopg2://"):]
    return dsn


def detener_listener_pg() -> None:
    global _PG_LISTENER_STOP, _PG_LISTENER_THREAD, _PG_LISTENER_URL, _PG_LISTENER_CONECTADO
    with _PG_LISTENER_LOCK:
        if _PG_LISTENER_STOP is not None:
            _PG_LISTENER_STOP.set()
        _PG_LISTENER_STOP = None
        _PG_LISTENER_THREAD = None
        _PG_LISTENER_URL = None
        _PG_LISTENER_CONECTADO = False


def _bucle_listener_pg(url_objetivo: str, stop_event: threading.Event) -> None:
    global _PG_LISTENER_CONECTADO
    try:
        import psycopg2
    except Exception:
        return

    dsn = _dsn_psycopg2_desde_sqlalchemy(url_objetivo)
    while not stop_event.is_set() and database.SQLALCHEMY_DATABASE_URL == url_objetivo:
        conn = None
        try:
            conn = psycopg2.connect(
                dsn,
                connect_timeout=10,
                keepalives=1,
                keepalives_idle=25,
                keepalives_interval=10,
                keepalives_count=4,
            )
            conn.set_isolation_level(psycopg2.extensions.ISOLATION_LEVEL_AUTOCOMMIT)
            with conn.cursor() as cur:
                cur.execute("LISTEN horarios_sync;")
            _PG_LISTENER_CONECTADO = True

            while not stop_event.is_set() and database.SQLALCHEMY_DATABASE_URL == url_objetivo:
                readable, _, _ = select.select([conn], [], [], 2.0)
                if not readable:
                    continue
                conn.poll()
                while conn.notifies:
                    notify = conn.notifies.pop(0)
                    invalidar_cache_horarios()
                    try:
                        payload = json.loads(notify.payload) if notify.payload else {}
                    except Exception:
                        payload = {}
                    # Actualizar candado de generación en RAM al instante cuando llega por push
                    if "generando_activo" in payload:
                        gen_act = bool(payload.get("generando_activo"))
                        _GENERANDO_STATE["activo"] = gen_act
                        _GENERANDO_STATE["por"] = payload.get("generando_por") if gen_act else None
                        _GENERANDO_STATE["desde_ts"] = time.time() if gen_act else 0.0
                        if not gen_act:
                            _GENERANDO_STATE["es_local"] = False

                    evento = {
                        **database.obtener_estado_conexion(),
                        "realtime_activo": True,
                        "revision": int(payload.get("revision") or 0),
                        "ultimo_cambio_en": payload.get("ultimo_cambio_en"),
                        "ultimo_autor": payload.get("ultimo_autor") or "Otro PC",
                        "ultimo_resumen": payload.get("ultimo_resumen") or "Actualizó el horario",
                        "entidad": payload.get("entidad") or "todo",
                        "delta": payload.get("delta"),
                        "generando_activo": bool(payload.get("generando_activo", _GENERANDO_STATE["activo"])),
                        "generando_por": payload.get("generando_por", _GENERANDO_STATE["por"]),
                        "generando_desde": payload.get("generando_desde"),
                    }
                    publicar_evento_sse(evento)
        except Exception:
            _PG_LISTENER_CONECTADO = False
            if stop_event.wait(3.0):
                break
        finally:
            _PG_LISTENER_CONECTADO = False
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass


def asegurar_listener_pg() -> None:
    """Inicia el hilo real-time PostgreSQL LISTEN/NOTIFY si el sistema está en Modo Nube."""
    global _PG_LISTENER_STOP, _PG_LISTENER_THREAD, _PG_LISTENER_URL
    if not database.es_postgresql():
        detener_listener_pg()
        return

    url_actual = database.SQLALCHEMY_DATABASE_URL
    with _PG_LISTENER_LOCK:
        if (
            _PG_LISTENER_THREAD is not None
            and _PG_LISTENER_THREAD.is_alive()
            and _PG_LISTENER_URL == url_actual
        ):
            return
        if _PG_LISTENER_STOP is not None:
            _PG_LISTENER_STOP.set()
        stop_ev = threading.Event()
        t = threading.Thread(
            target=_bucle_listener_pg,
            args=(url_actual, stop_ev),
            daemon=True,
            name="pg-realtime-listener",
        )
        _PG_LISTENER_STOP = stop_ev
        _PG_LISTENER_THREAD = t
        _PG_LISTENER_URL = url_actual
        t.start()


def invalidar_cache_horarios() -> None:
    _HORARIOS_CACHE["url"] = None
    _HORARIOS_CACHE["revision"] = None
    _HORARIOS_CACHE["payload"] = None
    _BOOTSTRAP_CACHE["url"] = None
    _BOOTSTRAP_CACHE["revision"] = None
    _BOOTSTRAP_CACHE["payload"] = None


def obtener_cache_horarios(revision: int) -> Optional[Dict[str, Any]]:
    if (
        _HORARIOS_CACHE["payload"] is not None
        and _HORARIOS_CACHE["url"] == database.SQLALCHEMY_DATABASE_URL
        and _HORARIOS_CACHE["revision"] == revision
    ):
        return _HORARIOS_CACHE["payload"]
    return None


def guardar_cache_horarios(revision: int, payload: Dict[str, Any]) -> None:
    _HORARIOS_CACHE["url"] = database.SQLALCHEMY_DATABASE_URL
    _HORARIOS_CACHE["revision"] = revision
    _HORARIOS_CACHE["payload"] = payload


def obtener_cache_bootstrap(revision: int) -> Optional[Dict[str, Any]]:
    if (
        _BOOTSTRAP_CACHE["payload"] is not None
        and _BOOTSTRAP_CACHE["url"] == database.SQLALCHEMY_DATABASE_URL
        and _BOOTSTRAP_CACHE["revision"] == revision
    ):
        return _BOOTSTRAP_CACHE["payload"]
    return None


def guardar_cache_bootstrap(revision: int, payload: Dict[str, Any]) -> None:
    _BOOTSTRAP_CACHE["url"] = database.SQLALCHEMY_DATABASE_URL
    _BOOTSTRAP_CACHE["revision"] = revision
    _BOOTSTRAP_CACHE["payload"] = payload

TABLAS_EN_ORDEN = [
    models.Profesor.__table__,
    models.Curso.__table__,
    models.Materia.__table__,
    models.SalaCompartida.__table__,
    models.CargaAcademica.__table__,
    models.GrupoColaborativo.__table__,
    models.grupo_colaborativo_profesores,
    models.BandaElectiva.__table__,
    models.banda_electiva_cursos,
    models.BandaElectivaItem.__table__,
    models.HorarioGenerado.__table__,
    models.PerfilHorario.__table__,
]

TABLAS_CON_SERIAL = [
    "profesores",
    "cursos",
    "materias",
    "salas_compartidas",
    "cargas_academicas",
    "grupos_colaborativos",
    "bandas_electivas",
    "banda_electiva_items",
    "horarios_generados",
    "perfiles_horario",
]


def _explicar_error_pg(exc: Exception) -> str:
    msg = str(exc)
    low = msg.lower()
    if "password authentication failed" in low:
        return "Contraseña incorrecta en la URI de Supabase. Revisa la contraseña de tu proyecto PostgreSQL."
    if "could not translate host name" in low or "name or service not known" in low or "network is unreachable" in low:
        return (
            "No se pudo resolver o alcanzar el servidor de Supabase. "
            "IMPORTANTE: En Supabase → Connect, copia la URI de 'Session pooler' (puerto 5432, compatible con IPv4 en Windows)."
        )
    if "timeout" in low or "timed out" in low:
        return "Tiempo de espera agotado al conectar con Supabase. Verifica tu conexión a internet y usa la URI de 'Session pooler'."
    return f"Error al conectar con Supabase PostgreSQL: {msg}"


def probar_conexion_nube(raw_url: str) -> Dict[str, Any]:
    url = database.normalizar_database_url(raw_url)
    if not url or not url.startswith("postgresql"):
        raise ValueError("Ingresa una URI válida de PostgreSQL / Supabase (debe comenzar con postgresql:// o postgres://).")

    eng = database.crear_engine_para_url(url)
    try:
        with eng.connect() as conn:
            conn.execute(text("SELECT 1"))
            insp = inspect(eng)
            tablas = set(insp.get_table_names())
            conteos = {"cursos": 0, "profesores": 0, "cargas": 0, "horarios": 0}
            if "cursos" in tablas:
                conteos["cursos"] = conn.execute(text("SELECT COUNT(*) FROM cursos")).fetchone()[0]
            if "profesores" in tablas:
                conteos["profesores"] = conn.execute(text("SELECT COUNT(*) FROM profesores")).fetchone()[0]
            if "cargas_academicas" in tablas:
                conteos["cargas"] = conn.execute(text("SELECT COUNT(*) FROM cargas_academicas")).fetchone()[0]
            if "horarios_generados" in tablas:
                conteos["horarios"] = conn.execute(text("SELECT COUNT(*) FROM horarios_generados")).fetchone()[0]

            tiene_datos = any(v > 0 for v in conteos.values())
            return {
                "ok": True,
                "destino": database.enmascarar_url(url),
                "tiene_datos": tiene_datos,
                "conteos": conteos,
                "mensaje": (
                    f"Conexión exitosa con {database.enmascarar_url(url)}. "
                    + (
                        f"Ya contiene {conteos['cursos']} cursos, {conteos['profesores']} docentes y {conteos['horarios']} bloques."
                        if tiene_datos
                        else "La base de datos en Supabase está lista y vacía (puedes subir tu horarios.db actual)."
                    )
                ),
            }
    except Exception as exc:
        raise RuntimeError(_explicar_error_pg(exc))
    finally:
        try:
            eng.dispose()
        except Exception:
            pass


def _copiar_entre_engines(src_engine, dst_engine, limpiar_destino: bool = True) -> Dict[str, int]:
    """Copia todas las tablas del sistema preservando IDs y relaciones."""
    models.Base.metadata.create_all(bind=dst_engine)
    dst_es_pg = not str(dst_engine.url).startswith("sqlite")
    src_insp = inspect(src_engine)
    src_tablas = set(src_insp.get_table_names())

    conteos: Dict[str, int] = {}

    with src_engine.connect() as src_conn, dst_engine.begin() as dst_conn:
        if limpiar_destino:
            for tbl in reversed(TABLAS_EN_ORDEN):
                dst_conn.execute(tbl.delete())

        for tbl in TABLAS_EN_ORDEN:
            if tbl.name not in src_tablas:
                conteos[tbl.name] = 0
                continue

            src_cols = {c["name"] for c in src_insp.get_columns(tbl.name)}
            dst_cols = [c.name for c in tbl.columns if c.name in src_cols]
            if not dst_cols:
                conteos[tbl.name] = 0
                continue

            cols_sql = ", ".join(dst_cols)
            rows = src_conn.execute(text(f"SELECT {cols_sql} FROM {tbl.name}")).fetchall()
            if rows:
                payload = []
                bool_cols = {
                    c.name for c in tbl.columns
                    if str(c.type).upper().startswith("BOOL")
                }
                dt_cols = {
                    c.name for c in tbl.columns
                    if "DATE" in str(c.type).upper() or "TIME" in str(c.type).upper()
                }
                for r in rows:
                    item = {}
                    for idx, col_name in enumerate(dst_cols):
                        val = r[idx]
                        if col_name in bool_cols and val is not None:
                            val = bool(val)
                        elif col_name in dt_cols and isinstance(val, str):
                            txt = val.strip()
                            if txt:
                                try:
                                    val = datetime.fromisoformat(txt.replace("Z", "+00:00"))
                                except Exception:
                                    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
                                        try:
                                            val = datetime.strptime(txt, fmt)
                                            break
                                        except Exception:
                                            pass
                            else:
                                val = None
                        item[col_name] = val
                    payload.append(item)
                dst_conn.execute(tbl.insert(), payload)
            conteos[tbl.name] = len(rows)

        # Resetear secuencias SERIAL de PostgreSQL para evitar choques de ID en futuros INSERTs
        if dst_es_pg:
            for tabla_nom in TABLAS_CON_SERIAL:
                dst_conn.execute(
                    text(
                        f"SELECT setval(pg_get_serial_sequence('{tabla_nom}', 'id'), "
                        f"COALESCE((SELECT MAX(id) FROM {tabla_nom}), 1), "
                        f"(SELECT COUNT(*) > 0 FROM {tabla_nom}))"
                    )
                )

        # Inicializar / avanzar sync_estado en destino
        existe_sync = dst_conn.execute(text("SELECT id, revision FROM sync_estado WHERE id = 1")).fetchone()
        ahora = datetime.utcnow()
        if existe_sync:
            dst_conn.execute(
                text("UPDATE sync_estado SET revision = :rev, ultimo_cambio_en = :dt, ultimo_autor = 'Migración', ultimo_resumen = 'Datos sincronizados desde SQLite local' WHERE id = 1"),
                {"rev": int(existe_sync[1] or 1) + 1, "dt": ahora},
            )
        else:
            dst_conn.execute(
                text("INSERT INTO sync_estado (id, revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen) VALUES (1, 2, :dt, 'Migración', 'Migración inicial a la nube')"),
                {"dt": ahora},
            )

    return conteos


def migrar_sqlite_a_nube(raw_url: str, reemplazar_nube: bool = False) -> Dict[str, Any]:
    """Sube todos los datos del archivo local `horarios.db` hacia Supabase PostgreSQL."""
    if not os.path.exists(database.LOCAL_DB_PATH):
        raise ValueError("No se encontró el archivo local horarios.db para migrar.")

    info = probar_conexion_nube(raw_url)
    if info["tiene_datos"] and not reemplazar_nube:
        raise ValueError(
            "La base de datos en Supabase ya contiene datos "
            f"({info['conteos']['cursos']} cursos, {info['conteos']['profesores']} docentes). "
            "Si eres el segundo PC, solo conecta sin migrar. Si realmente deseas reemplazar la nube con tu horarios.db local, marca la opción 'Reemplazar datos existentes en Supabase'."
        )

    dst_url = database.normalizar_database_url(raw_url)
    src_eng = database.crear_engine_para_url(database.LOCAL_SQLITE_URL)
    dst_eng = database.crear_engine_para_url(dst_url)
    try:
        conteos = _copiar_entre_engines(src_eng, dst_eng, limpiar_destino=True)
        return {
            "status": "SUCCESS",
            "destino": database.enmascarar_url(dst_url),
            "conteos": conteos,
            "message": (
                f"¡Migración completada! Se subieron {conteos.get('cursos', 0)} cursos, "
                f"{conteos.get('profesores', 0)} docentes, {conteos.get('cargas_academicas', 0)} cargas, "
                f"{conteos.get('horarios_generados', 0)} bloques de horario y {conteos.get('perfiles_horario', 0)} versiones a Supabase."
            ),
        }
    except Exception as exc:
        raise RuntimeError(_explicar_error_pg(exc))
    finally:
        try:
            src_eng.dispose()
            dst_eng.dispose()
        except Exception:
            pass


def respaldar_nube_a_sqlite_local() -> Dict[str, Any]:
    """Descarga una copia exacta de la nube actual hacia `horarios.db` local (para respaldo offline)."""
    if not database.es_postgresql():
        raise ValueError("El sistema ya está trabajando en Modo Local (SQLite).")

    # Respaldar el horarios.db local anterior antes de actualizarlo
    if os.path.exists(database.LOCAL_DB_PATH):
        backups_dir = os.path.join(database.BASE_DIR, "backups")
        os.makedirs(backups_dir, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        shutil.copy2(database.LOCAL_DB_PATH, os.path.join(backups_dir, f"horarios_local_previo_{stamp}.db"))

    dst_eng = database.crear_engine_para_url(database.LOCAL_SQLITE_URL)
    try:
        conteos = _copiar_entre_engines(database.engine, dst_eng, limpiar_destino=True)
        return {
            "status": "SUCCESS",
            "conteos": conteos,
            "message": (
                f"Copia local actualizada en horarios.db ({conteos.get('cursos', 0)} cursos, "
                f"{conteos.get('profesores', 0)} docentes y {conteos.get('horarios_generados', 0)} bloques)."
            ),
        }
    finally:
        try:
            dst_eng.dispose()
        except Exception:
            pass


def _parse_dt(val: Any) -> Optional[datetime]:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.replace(tzinfo=None)
    if isinstance(val, str):
        txt = val.strip()
        if not txt:
            return None
        try:
            return datetime.fromisoformat(txt.replace("Z", "+00:00")).replace(tzinfo=None)
        except Exception:
            for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S"):
                try:
                    return datetime.strptime(txt, fmt)
                except Exception:
                    pass
    return None


def esta_bloqueado_por_otra_generacion() -> Tuple[bool, Optional[str]]:
    """Retorna (True, autor) si otro PC está generando el horario y el candado no ha expirado."""
    if not _GENERANDO_STATE["activo"]:
        return False, None
    if _GENERANDO_STATE["es_local"]:
        return False, None
    if _GENERANDO_STATE["desde_ts"] and (time.time() - _GENERANDO_STATE["desde_ts"]) > LOCK_GENERACION_TIMEOUT_SEG:
        _GENERANDO_STATE["activo"] = False
        _GENERANDO_STATE["por"] = None
        _GENERANDO_STATE["desde_ts"] = 0.0
        return False, None
    return True, _GENERANDO_STATE.get("por") or "Otro usuario"


def marcar_generando(
    activo: bool,
    autor: Optional[str] = None,
    es_local: bool = True,
) -> Dict[str, Any]:
    """
    Activa o libera el candado global de generación en `sync_estado` y notifica
    en tiempo real vía `pg_notify` para pausar ediciones en los demás PCs.
    """
    cfg = database.leer_cloud_config()
    autor_final = (autor or cfg.get("usuario_nombre") or "Otro usuario").strip()[:80]
    ahora = datetime.utcnow()
    ahora_iso = ahora.isoformat()
    es_pg = database.es_postgresql()

    _GENERANDO_STATE["activo"] = bool(activo)
    _GENERANDO_STATE["por"] = autor_final if activo else None
    _GENERANDO_STATE["desde_ts"] = time.time() if activo else 0.0
    _GENERANDO_STATE["es_local"] = bool(activo and es_local)

    rev_actual = 1
    try:
        with _SYNC_WRITE_LOCK:
            with database.engine.begin() as conn:
                row_r = conn.execute(text("SELECT revision FROM sync_estado WHERE id = 1")).fetchone()
                rev_actual = int(row_r[0] or 1) if row_r else 1
                conn.execute(
                    text(
                        "UPDATE sync_estado "
                        "SET generando_activo = :act, "
                        "    generando_por = :por, "
                        "    generando_desde = :dt "
                        "WHERE id = 1"
                    ),
                    {
                        "act": bool(activo),
                        "por": autor_final if activo else None,
                        "dt": ahora if activo else None,
                    },
                )
                if es_pg:
                    notify_obj = {
                        "revision": rev_actual,
                        "ultimo_cambio_en": ahora_iso,
                        "ultimo_autor": autor_final,
                        "ultimo_resumen": (
                            f"{autor_final} está generando un nuevo horario..."
                            if activo
                            else "Generación finalizada"
                        ),
                        "entidad": "lock",
                        "generando_activo": bool(activo),
                        "generando_por": autor_final if activo else None,
                        "generando_desde": ahora_iso if activo else None,
                    }
                    conn.execute(
                        text("SELECT pg_notify('horarios_sync', :payload)"),
                        {"payload": json.dumps(notify_obj, ensure_ascii=False)},
                    )
    except Exception:
        pass

    evento_local = {
        **database.obtener_estado_conexion(),
        "realtime_activo": bool(_PG_LISTENER_CONECTADO and es_pg),
        "revision": rev_actual,
        "ultimo_cambio_en": ahora_iso,
        "ultimo_autor": autor_final,
        "ultimo_resumen": (
            f"{autor_final} está generando un nuevo horario..." if activo else "Generación finalizada"
        ),
        "entidad": "lock",
        "generando_activo": bool(activo),
        "generando_por": autor_final if activo else None,
        "generando_desde": ahora_iso if activo else None,
    }
    publicar_evento_sse(evento_local)
    return evento_local


def obtener_sync_estado(db: Session) -> Dict[str, Any]:
    estado_conn = database.obtener_estado_conexion()
    try:
        row = db.execute(
            text(
                "SELECT revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen, "
                "       generando_activo, generando_por, generando_desde "
                "FROM sync_estado WHERE id = 1"
            )
        ).fetchone()
        if not row:
            ahora = datetime.utcnow()
            db.execute(
                text(
                    "INSERT INTO sync_estado (id, revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen, generando_activo) "
                    "VALUES (1, 1, :dt, 'Sistema', 'Estado inicial', FALSE)"
                ),
                {"dt": ahora},
            )
            db.commit()
            return {
                **estado_conn,
                "realtime_activo": bool(_PG_LISTENER_CONECTADO and database.es_postgresql()),
                "revision": 1,
                "ultimo_cambio_en": ahora.isoformat(),
                "ultimo_autor": "Sistema",
                "ultimo_resumen": "Estado inicial",
                "generando_activo": False,
                "generando_por": None,
                "generando_desde": None,
            }
        dt_val = row[1]
        dt_iso = dt_val.isoformat() if hasattr(dt_val, "isoformat") else (str(dt_val) if dt_val else None)
        gen_activo = bool(row[4]) if len(row) > 4 and row[4] is not None else False
        gen_por = row[5] if len(row) > 5 else None
        gen_desde_dt = _parse_dt(row[6]) if len(row) > 6 else None

        # Expiración automática de seguridad tras 3 minutos (por si el otro PC se apagó en medio)
        if gen_activo and gen_desde_dt is not None:
            edad_seg = (datetime.utcnow() - gen_desde_dt).total_seconds()
            if edad_seg > LOCK_GENERACION_TIMEOUT_SEG:
                gen_activo = False
                gen_por = None
                gen_desde_dt = None

        # Sincronizar caché en memoria del candado
        _GENERANDO_STATE["activo"] = gen_activo
        _GENERANDO_STATE["por"] = gen_por if gen_activo else None
        if gen_activo and not _GENERANDO_STATE["desde_ts"]:
            _GENERANDO_STATE["desde_ts"] = time.time()
        elif not gen_activo:
            _GENERANDO_STATE["desde_ts"] = 0.0
            _GENERANDO_STATE["es_local"] = False

        return {
            **estado_conn,
            "realtime_activo": bool(_PG_LISTENER_CONECTADO and database.es_postgresql()),
            "revision": int(row[0] or 1),
            "ultimo_cambio_en": dt_iso,
            "ultimo_autor": row[2] or "Sistema",
            "ultimo_resumen": row[3] or "",
            "generando_activo": gen_activo,
            "generando_por": gen_por,
            "generando_desde": gen_desde_dt.isoformat() if gen_desde_dt else None,
        }
    except Exception:
        return {
            **estado_conn,
            "realtime_activo": False,
            "revision": 1,
            "ultimo_cambio_en": None,
            "ultimo_autor": "Sistema",
            "ultimo_resumen": "",
            "generando_activo": False,
            "generando_por": None,
            "generando_desde": None,
        }


def incrementar_revision(
    resumen: str,
    autor: Optional[str] = None,
    delta: Optional[Dict[str, Any]] = None,
    entidad: Optional[str] = None,
) -> Optional[int]:
    """Incrementa la revisión global en 1 UPDATE atómico y dispara NOTIFY real-time con Delta en PostgreSQL."""
    try:
        cfg = database.leer_cloud_config()
        autor_final = (autor or cfg.get("usuario_nombre") or "Usuario").strip()[:80]
        resumen_final = (resumen or "Cambio en el sistema")[:190]
        ahora = datetime.utcnow()
        ahora_iso = ahora.isoformat()
        es_pg = database.es_postgresql()

        with _SYNC_WRITE_LOCK:
            with database.engine.begin() as conn:
                nueva_rev: Optional[int] = None
                if es_pg:
                    row = conn.execute(
                        text(
                            "UPDATE sync_estado "
                            "SET revision = COALESCE(revision, 1) + 1, "
                            "    ultimo_cambio_en = :dt, "
                            "    ultimo_autor = :autor, "
                            "    ultimo_resumen = :resumen "
                            "WHERE id = 1 "
                            "RETURNING revision"
                        ),
                        {"dt": ahora, "autor": autor_final, "resumen": resumen_final},
                    ).fetchone()
                    if row is None:
                        conn.execute(
                            text(
                                "INSERT INTO sync_estado (id, revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen) "
                                "VALUES (1, 2, :dt, :autor, :resumen)"
                            ),
                            {"dt": ahora, "autor": autor_final, "resumen": resumen_final},
                        )
                        nueva_rev = 2
                    else:
                        nueva_rev = int(row[0])

                    notify_obj: Dict[str, Any] = {
                        "revision": nueva_rev,
                        "ultimo_cambio_en": ahora_iso,
                        "ultimo_autor": autor_final,
                        "ultimo_resumen": resumen_final,
                        "entidad": entidad or "todo",
                        "generando_activo": bool(_GENERANDO_STATE["activo"]),
                        "generando_por": _GENERANDO_STATE["por"],
                    }
                    if delta is not None:
                        notify_obj["delta"] = delta
                    payload_notify = json.dumps(notify_obj, ensure_ascii=False)
                    # PostgreSQL NOTIFY tiene límite de 8000 bytes; si excede, omitir delta y dejar que el cliente recargue
                    if len(payload_notify.encode("utf-8")) > 7200:
                        notify_obj.pop("delta", None)
                        payload_notify = json.dumps(notify_obj, ensure_ascii=False)
                    conn.execute(
                        text("SELECT pg_notify('horarios_sync', :payload)"),
                        {"payload": payload_notify},
                    )
                else:
                    res = conn.execute(
                        text(
                            "UPDATE sync_estado "
                            "SET revision = COALESCE(revision, 1) + 1, "
                            "    ultimo_cambio_en = :dt, "
                            "    ultimo_autor = :autor, "
                            "    ultimo_resumen = :resumen "
                            "WHERE id = 1"
                        ),
                        {"dt": ahora, "autor": autor_final, "resumen": resumen_final},
                    )
                    if res.rowcount == 0:
                        conn.execute(
                            text(
                                "INSERT INTO sync_estado (id, revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen) "
                                "VALUES (1, 2, :dt, :autor, :resumen)"
                            ),
                            {"dt": ahora, "autor": autor_final, "resumen": resumen_final},
                        )
                        nueva_rev = 2
                    else:
                        row = conn.execute(text("SELECT revision FROM sync_estado WHERE id = 1")).fetchone()
                        nueva_rev = int(row[0]) if row else None
                return nueva_rev
    except Exception:
        return None


def incrementar_revision_async(
    resumen: str,
    autor: Optional[str] = None,
    delta: Optional[Dict[str, Any]] = None,
    entidad: Optional[str] = None,
) -> None:
    """Ejecuta el incremento de revisión + NOTIFY con Delta en segundo plano sin retrasar al usuario."""
    invalidar_cache_horarios()
    t = threading.Thread(
        target=incrementar_revision,
        args=(resumen, autor, delta, entidad),
        daemon=True,
    )
    t.start()
