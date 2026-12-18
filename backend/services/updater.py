"""
services/updater.py
Sistema de verificación y actualización segura desde el repositorio público `leandruko/horarios`.
- Descarga cambios directamente desde GitHub sin requerir cuenta ni tokens en los PCs del colegio.
- Combina certificados oficiales de `certifi` + almacén raíz de Windows para evitar errores SSL en redes escolares o `.exe`.
- En modo ejecutable (`.exe`): actualiza la interfaz compilada `static/` en caliente (basta recargar la página).
- En modo código (`.bat`): actualiza `backend/static/`, módulos Python del backend y scripts `.bat`.
- NUNCA sobrescribe `horarios.db` ni datos locales (y siempre crea respaldo automático en `backups/`).
"""

import json
import os
import shutil
import ssl
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile
from datetime import datetime
from typing import Any, Dict, Optional

try:
    import certifi
except Exception:
    certifi = None

GITHUB_OWNER = "leandruko"
GITHUB_REPO = "horarios"
GITHUB_BRANCH = "main"
USER_AGENT = "Horarios-ALafken-Updater/2.0"

EXCLUDED_BASENAMES = {
    "horarios.db",
    ".env",
    ".version_actual.json",
    "cursos.md",
    "cloud_config.json",
}
EXCLUDED_EXTENSIONS = (".db", ".sqlite", ".sqlite3", ".db-journal", ".db-wal", ".db-shm")
EXCLUDED_DIRS = {"backups", "__pycache__", "venv", ".venv", "node_modules", ".git", ".next", "dist_exe", "build_exe"}


def es_modo_exe() -> bool:
    return bool(getattr(sys, "frozen", False))


def obtener_rutas_sistema() -> Dict[str, str]:
    """Determina las rutas activas según si corre en .exe (PyInstaller) o en .bat/desarrollo."""
    if es_modo_exe():
        exe_dir = os.path.dirname(sys.executable)
        return {
            "modo": "EXE",
            "root_dir": exe_dir,
            "backend_dir": exe_dir,
            "static_dir": os.path.join(exe_dir, "static"),
            "db_path": os.path.join(exe_dir, "horarios.db"),
            "backups_dir": os.path.join(exe_dir, "backups"),
            "version_file": os.path.join(exe_dir, ".version_actual.json"),
        }

    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    root_dir = os.path.dirname(backend_dir)
    return {
        "modo": "BAT_REPO",
        "root_dir": root_dir,
        "backend_dir": backend_dir,
        "static_dir": os.path.join(backend_dir, "static"),
        "db_path": os.path.join(backend_dir, "horarios.db"),
        "backups_dir": os.path.join(backend_dir, "backups"),
        "version_file": os.path.join(backend_dir, ".version_actual.json"),
    }


def _construir_ssl_context() -> ssl.SSLContext:
    """
    Construye un contexto TLS/SSL seguro combinando:
    1. El paquete oficial de certificados CA de certifi (empaquetado en .exe y .venv).
    2. Los certificados raíz del almacén nativo de Windows (redes escolares, proxies y antivirus).
    """
    cafile = None
    if certifi is not None:
        try:
            ruta_ca = certifi.where()
            if ruta_ca and os.path.exists(ruta_ca):
                cafile = ruta_ca
        except Exception:
            cafile = None

    ctx = ssl.create_default_context(cafile=cafile) if cafile else ssl.create_default_context()

    if hasattr(ssl, "enum_certificates"):
        for store_name in ("ROOT", "CA"):
            try:
                for cert_bytes, encoding, _trust in ssl.enum_certificates(store_name):
                    if encoding == "x509_asn":
                        try:
                            pem = ssl.DER_cert_to_PEM_cert(cert_bytes)
                            ctx.load_verify_locations(cadata=pem)
                        except Exception:
                            continue
            except Exception:
                continue

    return ctx


def leer_version_local() -> Dict[str, Any]:
    rutas = obtener_rutas_sistema()
    version_file = rutas["version_file"]

    if os.path.exists(version_file):
        try:
            with open(version_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict) and (data.get("sha") or data.get("version")):
                    sha = data.get("sha") or data.get("version")
                    return {
                        "sha": sha,
                        "mensaje": data.get("mensaje"),
                        "fecha": data.get("fecha"),
                    }
        except Exception:
            pass

    return {
        "sha": None,
        "mensaje": "Versión inicial instalada",
        "fecha": None,
    }


def guardar_version_local(sha: str, mensaje: str, fecha: Optional[str]) -> None:
    rutas = obtener_rutas_sistema()
    payload = {
        "sha": sha,
        "version": sha[:7],
        "mensaje": mensaje,
        "fecha": fecha,
        "actualizado_el": datetime.now().isoformat(timespec="seconds"),
    }
    with open(rutas["version_file"], "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)


def _headers_github(token: Optional[str] = None) -> Dict[str, str]:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/vnd.github+json",
    }
    if token and token.strip():
        headers["Authorization"] = f"Bearer {token.strip()}"
    return headers


def consultar_ultimo_commit(token: Optional[str] = None) -> Dict[str, Any]:
    """Consulta el último commit de `main` en el repositorio público `leandruko/horarios`."""
    api_url = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/commits/{GITHUB_BRANCH}"
    req = urllib.request.Request(api_url, headers=_headers_github(token))
    ssl_ctx = _construir_ssl_context()

    try:
        with urllib.request.urlopen(req, timeout=12, context=ssl_ctx) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise RuntimeError(
                f"No se pudo acceder a '{GITHUB_OWNER}/{GITHUB_REPO}' en GitHub (HTTP 404). "
                "Verifica que el repositorio esté configurado como Público en GitHub."
            )
        if e.code == 403:
            raise RuntimeError(
                "GitHub limitó temporalmente las consultas desde esta red (HTTP 403). Intenta nuevamente en unos minutos."
            )
        raise RuntimeError(f"Error al consultar GitHub (HTTP {e.code}).")
    except Exception as e:
        raise RuntimeError(f"Sin conexión a GitHub. Verifica tu conexión a internet ({e}).")

    sha = str(data.get("sha") or "").strip()
    if not sha:
        raise RuntimeError("Respuesta inesperada de GitHub al consultar la última versión.")

    commit_info = data.get("commit") or {}
    raw_msg = str(commit_info.get("message") or "Actualización disponible").strip()
    first_line = raw_msg.splitlines()[0] if raw_msg else "Actualización disponible"
    author_info = commit_info.get("author") or {}

    return {
        "sha": sha,
        "sha_corto": sha[:7],
        "mensaje": first_line,
        "fecha": author_info.get("date"),
        "autor": str(author_info.get("name") or GITHUB_OWNER),
        "url_commit": data.get("html_url") or f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}",
    }


def verificar_actualizacion(token: Optional[str] = None) -> Dict[str, Any]:
    """Compara la versión local instalada contra el último commit publicado en GitHub."""
    rutas = obtener_rutas_sistema()
    local = leer_version_local()
    remoto = consultar_ultimo_commit(token=token)

    sha_local = local.get("sha")
    sha_remoto = remoto.get("sha")
    hay_actualizacion = bool(sha_remoto and sha_local != sha_remoto)

    return {
        "repo": f"{GITHUB_OWNER}/{GITHUB_REPO}",
        "rama": GITHUB_BRANCH,
        "modo_ejecucion": rutas["modo"],
        "hay_actualizacion": hay_actualizacion,
        "version_local": {
            "sha": sha_local,
            "sha_corto": sha_local[:7] if sha_local else "inicial",
            "mensaje": local.get("mensaje"),
            "fecha": local.get("fecha"),
        },
        "version_remota": remoto,
        "db_protegida": True,
    }


def _crear_respaldo_bd(db_path: str, backups_dir: str) -> Optional[str]:
    if not os.path.exists(db_path):
        return None
    os.makedirs(backups_dir, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    destino = os.path.join(backups_dir, f"horarios_backup_{stamp}.db")
    shutil.copy2(db_path, destino)
    return destino


def _es_archivo_protegido(nombre: str) -> bool:
    low = nombre.lower()
    if low in EXCLUDED_BASENAMES:
        return True
    return any(low.endswith(ext) for ext in EXCLUDED_EXTENSIONS)


def _reemplazar_directorio(origen: str, destino: str) -> int:
    if not os.path.isdir(origen):
        return 0
    os.makedirs(destino, exist_ok=True)
    for item in os.listdir(destino):
        ruta = os.path.join(destino, item)
        try:
            if os.path.isdir(ruta):
                shutil.rmtree(ruta)
            else:
                os.remove(ruta)
        except Exception:
            pass

    copiados = 0
    for root, _dirs, files in os.walk(origen):
        rel = os.path.relpath(root, origen)
        dest_root = destino if rel == "." else os.path.join(destino, rel)
        os.makedirs(dest_root, exist_ok=True)
        for fname in files:
            if _es_archivo_protegido(fname):
                continue
            shutil.copy2(os.path.join(root, fname), os.path.join(dest_root, fname))
            copiados += 1
    return copiados


def _copiar_codigo_backend(origen_backend: str, destino_backend: str) -> int:
    """Actualiza archivos del backend en modo BAT_REPO sin tocar nunca horarios.db ni backups."""
    if not os.path.isdir(origen_backend):
        return 0
    copiados = 0
    for root, dirs, files in os.walk(origen_backend):
        dirs[:] = [d for d in dirs if d not in EXCLUDED_DIRS and d != "static"]
        rel = os.path.relpath(root, origen_backend)
        dest_root = destino_backend if rel == "." else os.path.join(destino_backend, rel)
        os.makedirs(dest_root, exist_ok=True)
        for fname in files:
            if _es_archivo_protegido(fname):
                continue
            if fname.endswith((".py", ".txt", ".json")):
                shutil.copy2(os.path.join(root, fname), os.path.join(dest_root, fname))
                copiados += 1
    return copiados


def aplicar_actualizacion(token: Optional[str] = None) -> Dict[str, Any]:
    """
    Descarga el ZIP del repositorio público `leandruko/horarios`, respalda `horarios.db`
    sin sobrescribirla y actualiza la interfaz `static/` (y el backend en modo `.bat`).
    """
    rutas = obtener_rutas_sistema()
    remoto = consultar_ultimo_commit(token=token)

    respaldo_creado = _crear_respaldo_bd(rutas["db_path"], rutas["backups_dir"])

    zip_url = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}/archive/refs/heads/{GITHUB_BRANCH}.zip"
    req = urllib.request.Request(zip_url, headers=_headers_github(token))
    ssl_ctx = _construir_ssl_context()

    tmp_dir = tempfile.mkdtemp(prefix="horarios_update_")
    archivos_actualizados = 0
    detalles = []
    requiere_reinicio = False

    try:
        zip_path = os.path.join(tmp_dir, "repo.zip")
        try:
            with urllib.request.urlopen(req, timeout=60, context=ssl_ctx) as resp, open(zip_path, "wb") as out_f:
                shutil.copyfileobj(resp, out_f)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"No se pudo descargar la actualización desde GitHub (HTTP {e.code}).")
        except Exception as e:
            raise RuntimeError(f"Error de red al descargar la actualización: {e}")

        extract_dir = os.path.join(tmp_dir, "extracted")
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(extract_dir)

        carpetas = [
            os.path.join(extract_dir, d)
            for d in os.listdir(extract_dir)
            if os.path.isdir(os.path.join(extract_dir, d))
        ]
        if not carpetas:
            raise RuntimeError("El archivo descargado desde GitHub está vacío.")
        repo_root = carpetas[0]

        repo_static = os.path.join(repo_root, "backend", "static")
        if not os.path.isdir(repo_static):
            raise RuntimeError(
                "El repositorio no contiene la carpeta backend/static compilada. "
                "Ejecuta actualizar_interfaz.bat antes de hacer git push."
            )

        n_static = _reemplazar_directorio(repo_static, rutas["static_dir"])
        archivos_actualizados += n_static
        detalles.append(f"Interfaz visual actualizada ({n_static} archivos en static/)")

        if rutas["modo"] == "BAT_REPO":
            n_back = _copiar_codigo_backend(os.path.join(repo_root, "backend"), rutas["backend_dir"])
            archivos_actualizados += n_back
            if n_back > 0:
                detalles.append(f"Módulos del backend actualizados ({n_back} archivos)")
                requiere_reinicio = True

        detalles.append("Base de datos horarios.db intacta y protegida")

        guardar_version_local(
            sha=remoto["sha"],
            mensaje=remoto["mensaje"],
            fecha=remoto.get("fecha"),
        )

        mensaje_final = (
            "¡Actualización aplicada! Cierra y vuelve a abrir EJECUTAR_HORARIOS.bat para cargar las mejoras del motor."
            if requiere_reinicio
            else "¡Actualización aplicada con éxito! Presiona 'Recargar Página Ahora' para ver el nuevo diseño."
        )

        return {
            "status": "OK",
            "modo_ejecucion": rutas["modo"],
            "version_aplicada": remoto,
            "archivos_actualizados": archivos_actualizados,
            "respaldo_bd": os.path.basename(respaldo_creado) if respaldo_creado else None,
            "requiere_reinicio": requiere_reinicio,
            "detalles": detalles,
            "mensaje": mensaje_final,
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
