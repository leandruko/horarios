@echo off
chcp 65001 > nul
cd /d "%~dp0"
title Modo Desarrollo - Sistema de Horarios Escolares (Backend 8000 + Frontend 3000)

echo ===============================================================================
echo     MODO DESARROLLO (HOT RELOAD) - COLEGIO A-LAFKEN
echo ===============================================================================
echo Este modo es para editar codigo en tiempo real (requiere Python + Node.js).
echo Para uso normal de revision, utiliza EJECUTAR_HORARIOS.bat.
echo.

if not exist ".venv\Scripts\python.exe" (
    echo [AVISO] Creando entorno virtual e instalando dependencias de Python...
    python -m venv .venv
    ".venv\Scripts\python.exe" -m pip install --upgrade pip --quiet
    ".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
)

if not exist "frontend\node_modules" (
    echo [AVISO] Instalando paquetes de Node.js en frontend...
    pushd frontend
    call npm install
    popd
)

echo [1/2] Iniciando Backend FastAPI con recarga automatica (Puerto 8000)...
start "Backend Horarios (Dev)" /min cmd /c "cd /d "%~dp0backend" && "%~dp0.venv\Scripts\python.exe" -m uvicorn main:app --reload --host 127.0.0.1 --port 8000"

echo [2/2] Iniciando Frontend Next.js en modo desarrollo (Puerto 3000)...
start "Frontend Horarios (Dev)" /min cmd /c "cd /d "%~dp0frontend" && npm run dev"

timeout /t 4 /nobreak > nul
start http://localhost:3000

echo.
echo Servicios de desarrollo iniciados:
echo - Frontend: http://localhost:3000
echo - Backend:  http://127.0.0.1:8000/docs
echo.
echo Presiona una tecla para cerrar los servidores de desarrollo...
pause > nul

taskkill /fi "WINDOWTITLE eq Backend Horarios (Dev)*" /f > nul 2>&1
taskkill /fi "WINDOWTITLE eq Frontend Horarios (Dev)*" /f > nul 2>&1
