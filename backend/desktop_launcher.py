"""
desktop_launcher.py
Lanzador unificado para el Sistema de Generación de Horarios Escolares (Colegio A-Lafken).
Funciona tanto desde el repositorio/ZIP (vía .bat / .ps1) como empaquetado en un .exe con PyInstaller.
Sirve automáticamente el Backend FastAPI + la interfaz web compilada (backend/static) en un solo proceso.
"""

import os
import sys
import time
import socket
import threading
import webbrowser


def configurar_consola_utf8() -> None:
    """Evita errores de codificación en consolas Windows con tildes/emojis."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def configurar_rutas() -> str:
    """Asegura que el directorio del backend esté en sys.path."""
    if getattr(sys, "frozen", False):
        base_dir = getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    else:
        base_dir = os.path.dirname(os.path.abspath(__file__))

    if base_dir not in sys.path:
        sys.path.insert(0, base_dir)
    return base_dir


def encontrar_puerto_libre(puerto_inicial: int = 8000, intentos: int = 20) -> int:
    """Busca un puerto TCP disponible en 127.0.0.1 comenzando en puerto_inicial."""
    for puerto in range(puerto_inicial, puerto_inicial + intentos):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", puerto))
                return puerto
            except OSError:
                continue
    return puerto_inicial


def esperar_y_abrir_navegador(host: str, port: int, timeout_seg: float = 25.0) -> None:
    """Espera a que el servidor HTTP esté escuchando antes de abrir el navegador."""
    url = f"http://{host}:{port}"
    inicio = time.time()
    listo = False

    while time.time() - inicio < timeout_seg:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                listo = True
                break
        except OSError:
            time.sleep(0.3)

    if listo:
        time.sleep(0.4)
        print(f"\n[OK] Abriendo la plataforma en tu navegador: {url}", flush=True)
        try:
            webbrowser.open(url)
        except Exception as exc:
            print(f"[AVISO] Abre manualmente esta dirección en tu navegador: {url} ({exc})", flush=True)
    else:
        print(f"\n[AVISO] El servidor tardó más de lo esperado. Intenta abrir: {url}", flush=True)


def main() -> None:
    configurar_consola_utf8()
    configurar_rutas()

    print("=" * 78, flush=True)
    print("   SISTEMA DE GENERACION DE HORARIOS ESCOLARES - COLEGIO A-LAFKEN", flush=True)
    print("=" * 78, flush=True)
    print("[1/3] Cargando motor de optimización (OR-Tools) y base de datos...", flush=True)

    try:
        import uvicorn
        import main as backend_main
        import database as backend_db
    except Exception as exc:
        print("\n[ERROR] No se pudieron cargar los módulos del sistema:", flush=True)
        print(f"        {exc}", flush=True)
        input("\nPresiona ENTER para cerrar...")
        sys.exit(1)

    if not backend_main.STATIC_FRONTEND_DIR:
        print("[ADVERTENCIA] No se encontró la interfaz compilada en backend/static.", flush=True)
        print("              Se iniciará solo la API en /docs.", flush=True)
    else:
        print(f"[2/3] Interfaz web lista ({backend_main.STATIC_FRONTEND_DIR})", flush=True)

    host = "127.0.0.1"
    port = encontrar_puerto_libre(8000)
    url = f"http://{host}:{port}"
    db_file = os.path.join(backend_db.BASE_DIR, "horarios.db")

    print(f"[3/3] Iniciando servidor local en {url}", flush=True)
    print(f"      Base de datos activa: {db_file}", flush=True)
    print("-" * 78, flush=True)
    print("  IMPORTANTE: Mantén esta ventana abierta mientras uses el sistema.", flush=True)
    print("  Para cerrar la aplicación de forma segura, cierra esta ventana o", flush=True)
    print("  presiona Ctrl + C.", flush=True)
    print("=" * 78, flush=True)

    hilo_browser = threading.Thread(
        target=esperar_y_abrir_navegador,
        args=(host, port),
        daemon=True,
    )
    hilo_browser.start()

    config = uvicorn.Config(
        app=backend_main.app,
        host=host,
        port=port,
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)
    try:
        server.run()
    except KeyboardInterrupt:
        print("\n[OK] Cerrando Sistema de Horarios Escolares...", flush=True)


if __name__ == "__main__":
    main()
