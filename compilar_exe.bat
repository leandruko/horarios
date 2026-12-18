@echo off
setlocal enabledelayedexpansion
chcp 65001 > nul
cd /d "%~dp0"
title Compilador de Ejecutable (.exe) - Colegio A-Lafken

echo ===============================================================================
echo   GENERADOR DE EJECUTABLE PORTABLE (.EXE) - COLEGIO A-LAFKEN
echo ===============================================================================
echo.

:: 1. Determinar el interprete de Python a usar (prioriza .venv si existe)
set "BUILD_PY="
if exist "%~dp0.venv\Scripts\python.exe" (
    set "BUILD_PY=%~dp0.venv\Scripts\python.exe"
) else (
    python -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>&1
    if !errorlevel! equ 0 (
        set "BUILD_PY=python"
    ) else (
        py -3 -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>&1
        if !errorlevel! equ 0 (
            set "BUILD_PY=py -3"
        )
    )
)

if "!BUILD_PY!"=="" (
    echo [ERROR] No se encontro Python 3.9+ instalado.
    pause
    exit /b 1
)
echo [OK] Usando Python: !BUILD_PY!

:: 2. Verificar que exista la interfaz compilada en backend\static
if not exist "backend\static\index.html" (
    echo [1/4] Compilando interfaz web Next.js...
    pushd frontend
    call npm run build
    if !errorlevel! neq 0 (
        popd
        echo [ERROR] Fallo la compilacion del frontend.
        pause
        exit /b 1
    )
    popd
    if exist "backend\static" rmdir /s /q "backend\static"
    xcopy /e /i /y "frontend\out" "backend\static" >nul
) else (
    echo [1/4] Interfaz web compilada detectada en backend\static.
)

:: 3. Verificar PyInstaller
echo [2/4] Verificando PyInstaller...
"!BUILD_PY!" -m PyInstaller --version >nul 2>&1
if !errorlevel! neq 0 (
    echo Instalando PyInstaller...
    "!BUILD_PY!" -m pip install pyinstaller --quiet
    if !errorlevel! neq 0 (
        echo [ERROR] No se pudo instalar PyInstaller.
        pause
        exit /b 1
    )
)

:: 4. Compilar ejecutable portable (--onedir para arranque rapido en 2 segundos y menos falsos positivos)
echo [3/4] Empaquetando aplicacion con PyInstaller (esto puede tardar 1-2 minutos)...
if exist "build_exe" rmdir /s /q "build_exe"
if exist "dist_exe" rmdir /s /q "dist_exe"

set "DB_DATA_ARG="
if exist "%~dp0backend\horarios.db" (
    set "DB_DATA_ARG=--add-data "%~dp0backend\horarios.db;.""
)

"!BUILD_PY!" -m PyInstaller ^
    --noconfirm ^
    --clean ^
    --onedir ^
    --console ^
    --name "Horarios_ALafken" ^
    --distpath "%~dp0dist_exe" ^
    --workpath "%~dp0build_exe" ^
    --specpath "%~dp0build_exe" ^
    --paths "%~dp0backend" ^
    --add-data "%~dp0backend\static;static" ^
    !DB_DATA_ARG! ^
    --collect-all "ortools" ^
    --collect-data "certifi" ^
    --collect-submodules "uvicorn" ^
    --hidden-import "certifi" ^
    --hidden-import "sqlalchemy.sql.default_comparator" ^
    --hidden-import "sqlalchemy.dialects.sqlite" ^
    --hidden-import "sqlalchemy.dialects.postgresql" ^
    --hidden-import "sqlalchemy.dialects.postgresql.psycopg2" ^
    --hidden-import "psycopg2" ^
    --hidden-import "openpyxl" ^
    --hidden-import "fpdf" ^
    --hidden-import "PIL.Image" ^
    --hidden-import "main" ^
    --hidden-import "database" ^
    --hidden-import "models" ^
    --hidden-import "schemas" ^
    --hidden-import "services.solver" ^
    --hidden-import "services.compliance" ^
    --hidden-import "services.excel_exporter" ^
    --hidden-import "services.excel_importer" ^
    --hidden-import "services.pdf_exporter" ^
    --hidden-import "services.versioning" ^
    --hidden-import "services.precarga_basica" ^
    --hidden-import "services.guia_pdf" ^
    --hidden-import "services.cloud_sync" ^
    --hidden-import "services.recommendations" ^
    --hidden-import "services.updater" ^
    --exclude-module "torch" ^
    --exclude-module "transformers" ^
    --exclude-module "scipy" ^
    --exclude-module "sklearn" ^
    --exclude-module "matplotlib" ^
    --exclude-module "streamlit" ^
    --exclude-module "langchain" ^
    --exclude-module "faiss" ^
    --exclude-module "pyarrow" ^
    --exclude-module "sympy" ^
    --exclude-module "tkinter" ^
    "%~dp0backend\desktop_launcher.py"

if !errorlevel! neq 0 (
    echo.
    echo [ERROR] Fallo la compilacion con PyInstaller.
    pause
    exit /b 1
)

:: 5. Copiar horarios.db junto al .exe y limpiar carpeta temporal build_exe
echo [4/4] Preparando paquete portable final...
if exist "backend\horarios.db" (
    copy /y "backend\horarios.db" "dist_exe\Horarios_ALafken\horarios.db" >nul
)
if exist "build_exe" rmdir /s /q "build_exe"

echo.
echo ===============================================================================
echo   ¡EJECUTABLE GENERADO CON EXITO!
echo ===============================================================================
echo Carpeta portable lista para copiar a cualquier PC (sin instalar Python ni Node):
echo    dist_exe\Horarios_ALafken\
echo.
echo Archivo para hacer doble clic:
echo    dist_exe\Horarios_ALafken\Horarios_ALafken.exe
echo.
echo Consejo: Puedes comprimir la carpeta "dist_exe\Horarios_ALafken" en un .zip
echo y enviarla por correo, Drive o Pendrive a cualquier PC con Windows.
echo ===============================================================================
pause
endlocal
