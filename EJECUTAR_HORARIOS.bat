@echo off
setlocal enabledelayedexpansion
chcp 65001 > nul
cd /d "%~dp0"
title Sistema de Generación de Horarios Escolares - Colegio A-Lafken

echo ===============================================================================
echo     SISTEMA DE HORARIOS ESCOLARES - COLEGIO A-LAFKEN (INICIO RAPIDO)
echo ===============================================================================
echo.

:: 1. Verificar si ya existe el entorno virtual listo con las librerias
set "VENV_PY=%~dp0.venv\Scripts\python.exe"
if exist "%VENV_PY%" (
    "%VENV_PY%" -c "import fastapi, uvicorn, sqlalchemy, ortools, openpyxl, fpdf, PIL, certifi, psycopg2" >nul 2>&1
    if !errorlevel! equ 0 (
        goto :INICIAR_APP
    )
)

echo [CONFIGURACION INICIAL] Preparando entorno por primera vez (solo toma 1 minuto)...
echo No se requiere Node.js: la interfaz ya viene lista para usar.
echo.

:: 2. Detectar Python real (evita el falso acceso directo de Microsoft Store)
set "SYS_PY="
python -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>&1
if !errorlevel! equ 0 (
    set "SYS_PY=python"
) else (
    py -3 -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>&1
    if !errorlevel! equ 0 (
        set "SYS_PY=py -3"
    )
)

if "!SYS_PY!"=="" (
    echo [AVISO] Python 3.9+ no esta instalado en este computador.
    echo.
    where winget >nul 2>&1
    if !errorlevel! equ 0 (
        echo Intentando instalar Python 3.11 automaticamente con Windows Winget...
        winget install -e --id Python.Python.3.11 --accept-package-agreements --accept-source-agreements
        echo.
        echo Si la instalacion termino correctamente, CIERRA esta ventana y vuelve a
        echo hacer doble clic en EJECUTAR_HORARIOS.bat.
        pause
        exit /b 0
    ) else (
        echo Por favor descarga e instala Python desde: https://www.python.org/downloads/
        echo IMPORTANTE: Marca la casilla "Add Python to PATH" en el instalador.
        echo.
        start https://www.python.org/downloads/
        pause
        exit /b 1
    )
)

echo [1/2] Creando entorno virtual aislado (.venv)...
if not exist "%VENV_PY%" (
    !SYS_PY! -m venv .venv
    if !errorlevel! neq 0 (
        echo [ERROR] No se pudo crear el entorno virtual .venv.
        pause
        exit /b 1
    )
)

echo [2/2] Instalando librerias del sistema (FastAPI, OR-Tools, SQLAlchemy, OpenPyXL)...
"%VENV_PY%" -m pip install --upgrade pip --quiet
"%VENV_PY%" -m pip install -r backend\requirements.txt
if !errorlevel! neq 0 (
    echo.
    echo [ERROR] Fallo la instalacion de librerias. Revisa tu conexion a internet e intenta de nuevo.
    pause
    exit /b 1
)

echo.
echo [OK] Instalacion completada. Iniciando aplicacion...
echo.

:INICIAR_APP
"%VENV_PY%" backend\desktop_launcher.py
if !errorlevel! neq 0 (
    echo.
    echo [AVISO] La aplicacion finalizo con un codigo de error (!errorlevel!).
    pause
)
endlocal
