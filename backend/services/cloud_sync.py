"""
services/cloud_sync.py
Sincronización en vivo y migración SQLite <-> Supabase PostgreSQL para el modo híbrido:
- Permite conectar 2 o más ejecutables `.exe` locales a la misma base de datos PostgreSQL en Supabase.
- Migra completamente `horarios.db` hacia Supabase (reseteando secuencias SERIAL de PostgreSQL).
- Lleva un contador global de revisión (`sync_estado`) para avisar y refrescar automáticamente
  la pantalla del otro usuario cuando hay cambios.
"""

import os
import shutil
import threading
from datetime import datetime
from typing import Any, Dict, Optional
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session, sessionmaker

import database
import models

_SYNC_WRITE_LOCK = threading.Lock()
_HORARIOS_CACHE: Dict[str, Any] = {"url": None, "revision": None, "payload": None}


def invalidar_cache_horarios() -> None:
    _HORARIOS_CACHE["url"] = None
    _HORARIOS_CACHE["revision"] = None
    _HORARIOS_CACHE["payload"] = None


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


def obtener_sync_estado(db: Session) -> Dict[str, Any]:
    estado_conn = database.obtener_estado_conexion()
    try:
        row = db.execute(
            text("SELECT revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen FROM sync_estado WHERE id = 1")
        ).fetchone()
        if not row:
            ahora = datetime.utcnow()
            db.execute(
                text(
                    "INSERT INTO sync_estado (id, revision, ultimo_cambio_en, ultimo_autor, ultimo_resumen) "
                    "VALUES (1, 1, :dt, 'Sistema', 'Estado inicial')"
                ),
                {"dt": ahora},
            )
            db.commit()
            return {
                **estado_conn,
                "revision": 1,
                "ultimo_cambio_en": ahora.isoformat(),
                "ultimo_autor": "Sistema",
                "ultimo_resumen": "Estado inicial",
            }
        dt_val = row[1]
        dt_iso = dt_val.isoformat() if hasattr(dt_val, "isoformat") else (str(dt_val) if dt_val else None)
        return {
            **estado_conn,
            "revision": int(row[0] or 1),
            "ultimo_cambio_en": dt_iso,
            "ultimo_autor": row[2] or "Sistema",
            "ultimo_resumen": row[3] or "",
        }
    except Exception:
        return {
            **estado_conn,
            "revision": 1,
            "ultimo_cambio_en": None,
            "ultimo_autor": "Sistema",
            "ultimo_resumen": "",
        }


def incrementar_revision(resumen: str, autor: Optional[str] = None) -> Optional[int]:
    """Incrementa la revisión global en 1 solo UPDATE atómico para máxima velocidad en la nube."""
    try:
        cfg = database.leer_cloud_config()
        autor_final = (autor or cfg.get("usuario_nombre") or "Usuario").strip()[:80]
        resumen_final = (resumen or "Cambio en el sistema")[:190]
        ahora = datetime.utcnow()
        with _SYNC_WRITE_LOCK:
            with database.engine.begin() as conn:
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
                    return 2
                row = conn.execute(text("SELECT revision FROM sync_estado WHERE id = 1")).fetchone()
                return int(row[0]) if row else None
    except Exception:
        return None


def incrementar_revision_async(resumen: str, autor: Optional[str] = None) -> None:
    """Ejecuta el incremento de revisión en segundo plano para no retrasar la respuesta al usuario."""
    invalidar_cache_horarios()
    t = threading.Thread(
        target=incrementar_revision,
        args=(resumen, autor),
        daemon=True,
    )
    t.start()
