"""
services/updater.py
Sistema de verificación y actualización segura desde GitHub (leandruko/horarios).
- No requiere Git instalado en el computador del usuario.
- NUNCA sobrescribe la base de datos local `horarios.db` (además crea respaldo automático antes de actualizar).
- En modo ZIP / EJECUTAR_HORARIOS.bat: actualiza diseño (backend/static/) y código Python (backend/*.py, services/, requirements.txt).
- En modo .exe (PyInstaller): actualiza en caliente la carpeta externa `static/` junto al ejecutable.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile
from datetime import datetime
from typing import Any, Dict, Optional

GITHUB_OWNER = "leandruko"
GITHUB_REPO = "horarios"
GITHUB_BRANCH = "main"
USER_AGENT = "Horarios-ALafken-Updater/1.0"


def es_modo_exe() -> bool:
    return bool(getattr(sys, "frozen", False))


def obtener_rutas_sistema() -> Dict[str, str]:
    """Determina las rutas activas del proyecto según si corre en .bat/desarrollo o .exe."""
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


def leer_version_local() -> Dict[str, Any]:
    rutas = obtener_rutas_sistema()
    version_file = rutas["version_file"]

    if os.path.exists(version_file):
        try:
            with open(version_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict) and data.get("sha"):
                    return data
        except Exception:
            pass

    # Si es un repositorio Git local y no existe .version_actual.json, leer HEAD
    if not es_modo_exe() and os.path.exists(os.path.join(rutas["root_dir"], ".git")):
        try:
            sha = subprocess.check_output(
                ["git", "rev-parse", "HEAD"],
                cwd=rutas["root_dir"],
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=4,
            ).strip()
            msg = subprocess.check_output(
                ["git", "log", "-1", "--pretty=%s"],
                cwd=rutas["root_dir"],
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=4,
            ).strip()
            fecha = subprocess.check_output(
                ["git", "log", "-1", "--pretty=%cI"],
                cwd=rutas["root_dir"],
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=4,
            ).strip()
            if sha:
                return {"sha": sha, "mensaje": msg, "fecha": fecha, "origen": "git"}
        except Exception:
            pass

    return {"sha": None, "mensaje": "Versión inicial sin registrar", "fecha": None, "origen": "local"}


def guardar_version_local(sha: str, mensaje: str, fecha: Optional[str]) -> None:
    rutas = obtener_rutas_sistema()
    payload = {
        "sha": sha,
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
    tk = (token or os.environ.get("GITHUB_TOKEN") or "").strip()
    if tk:
        headers["Authorization"] = f"Bearer {tk}"
    return headers


def consultar_ultimo_commit_github(token: Optional[str] = None) -> Dict[str, Any]:
    """Consulta el último commit de la rama main en GitHub vía API REST."""
    url = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/commits/{GITHUB_BRANCH}"
    req = urllib.request.Request(url, headers=_headers_github(token))
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 404):
            raise RuntimeError(
                f"No se pudo acceder a GitHub (HTTP {e.code}). "
                "Si el repositorio es privado, ingresa un Token de lectura (PAT) o cámbialo a público."
            )
        raise RuntimeError(f"Error de GitHub al verificar versión (HTTP {e.code}).")
    except Exception as e:
        raise RuntimeError(f"Sin conexión a GitHub. Verifica tu conexión a internet ({e}).")

    commit_info = raw.get("commit") or {}
    author_info = commit_info.get("committer") or commit_info.get("author") or {}
    return {
        "sha": raw.get("sha", ""),
        "sha_corto": (raw.get("sha", "") or "")[:7],
        "mensaje": (commit_info.get("message") or "").splitlines()[0].strip(),
        "fecha": author_info.get("date"),
        "autor": author_info.get("name") or "",
        "url_commit": raw.get("html_url") or f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}",
    }


def verificar_actualizacion(token: Optional[str] = None) -> Dict[str, Any]:
    """Compara la versión local instalada contra el último commit en GitHub."""
    rutas = obtener_rutas_sistema()
    local = leer_version_local()
    remoto = consultar_ultimo_commit_github(token=token)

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
            "sha_corto": (sha_local or "inicial")[:7],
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


def _reemplazar_directorio(origen: str, destino: str) -> int:
    """Reemplaza el contenido de destino con origen de forma segura y retorna cantidad de archivos copiados."""
    if not os.path.isdir(origen):
        return 0
    os.makedirs(destino, exist_ok=True)
    # Limpiar archivos antiguos dentro de destino sin borrar la carpeta raíz si está en uso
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
    for root, dirs, files in os.walk(origen):
        rel = os.path.relpath(root, origen)
        dest_root = destino if rel == "." else os.path.join(destino, rel)
        os.makedirs(dest_root, exist_ok=True)
        for fname in files:
            shutil.copy2(os.path.join(root, fname), os.path.join(dest_root, fname))
            copiados += 1
    return copiados


def aplicar_actualizacion(token: Optional[str] = None) -> Dict[str, Any]:
    """
    Descarga la última versión desde GitHub, respalda `horarios.db` (sin sobrescribirla),
    actualiza la interfaz (`static/`) y el código backend (en modo BAT/ZIP), y guarda la nueva versión.
    """
    rutas = obtener_rutas_sistema()
    remoto = consultar_ultimo_commit_github(token=token)

    # 1. Respaldar siempre la base de datos local del usuario
    respaldo_creado = _crear_respaldo_bd(rutas["db_path"], rutas["backups_dir"])

    # 2. Descargar ZIP de la rama main desde GitHub
    zip_url = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/zipball/{GITHUB_BRANCH}"
    req = urllib.request.Request(zip_url, headers=_headers_github(token))

    tmp_dir = tempfile.mkdtemp(prefix="horarios_update_")
    archivos_actualizados = 0
    requiere_reinicio = False
    detalles = []

    try:
        zip_path = os.path.join(tmp_dir, "repo.zip")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp, open(zip_path, "wb") as out_f:
                shutil.copyfileobj(resp, out_f)
        except urllib.error.HTTPError as e:
            raise RuntimeError(
                f"No se pudo descargar la actualización desde GitHub (HTTP {e.code}). "
                "Si el repositorio es privado, proporciona un Token de lectura (PAT)."
            )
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
            raise RuntimeError("El paquete descargado desde GitHub está vacío o dañado.")
        repo_root = carpetas[0]
        repo_backend = os.path.join(repo_root, "backend")
        repo_static = os.path.join(repo_backend, "static")

        # 3. Actualizar interfaz web compilada (backend/static -> static_dir)
        if os.path.isdir(repo_static):
            n_static = _reemplazar_directorio(repo_static, rutas["static_dir"])
            archivos_actualizados += n_static
            detalles.append(f"Interfaz visual actualizada ({n_static} archivos en static/)")
        else:
            detalles.append("Aviso: el repositorio no incluía backend/static compilado.")

        # 4. En modo ZIP/BAT, actualizar también código Python y scripts (NUNCA horarios.db)
        if not es_modo_exe():
            archivos_py_modificados = 0
            if os.path.isdir(repo_backend):
                for fname in os.listdir(repo_backend):
                    if fname.endswith(".py") or fname == "requirements.txt":
                        shutil.copy2(
                            os.path.join(repo_backend, fname),
                            os.path.join(rutas["backend_dir"], fname),
                        )
                        archivos_py_modificados += 1

                repo_services = os.path.join(repo_backend, "services")
                dest_services = os.path.join(rutas["backend_dir"], "services")
                if os.path.isdir(repo_services):
                    os.makedirs(dest_services, exist_ok=True)
                    for fname in os.listdir(repo_services):
                        if fname.endswith(".py"):
                            shutil.copy2(
                                os.path.join(repo_services, fname),
                                os.path.join(dest_services, fname),
                            )
                            archivos_py_modificados += 1

            # Actualizar scripts .bat de la raíz si existen en el repo
            for bat_name in ("EJECUTAR_HORARIOS.bat", "compilar_exe.bat", "actualizar_interfaz.bat", "iniciar_desarrollo.bat"):
                src_bat = os.path.join(repo_root, bat_name)
                if os.path.isfile(src_bat):
                    shutil.copy2(src_bat, os.path.join(rutas["root_dir"], bat_name))
                    archivos_actualizados += 1

            archivos_actualizados += archivos_py_modificados
            if archivos_py_modificados > 0:
                requiere_reinicio = True
                detalles.append(f"Lógica del servidor actualizada ({archivos_py_modificados} archivos Python)")

            # Ejecutar migraciones no destructivas sobre la BD actual
            try:
                from database import ejecutar_migraciones
                ejecutar_migraciones()
                detalles.append("Migraciones de base de datos verificadas (datos intactos)")
            except Exception as exc:
                detalles.append(f"Verificación de migraciones: {exc}")
        else:
            detalles.append(
                "Modo ejecutable (.exe): diseño visual actualizado al instante. "
                "Si hubo cambios internos en el motor Python, actualiza también el paquete .exe."
            )

        # 5. Guardar registro de la versión aplicada
        guardar_version_local(
            sha=remoto.get("sha", ""),
            mensaje=remoto.get("mensaje", ""),
            fecha=remoto.get("fecha"),
        )

        return {
            "status": "OK",
            "modo_ejecucion": rutas["modo"],
            "version_aplicada": remoto,
            "archivos_actualizados": archivos_actualizados,
            "respaldo_bd": os.path.basename(respaldo_creado) if respaldo_creado else None,
            "requiere_reinicio": requiere_reinicio,
            "detalles": detalles,
            "mensaje": (
                "¡Actualización aplicada con éxito! Recarga la página (F5) para ver el nuevo diseño."
                + (" Si hubo cambios en el motor de horarios, cierra y vuelve a abrir EJECUTAR_HORARIOS.bat." if requiere_reinicio else "")
            ),
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
