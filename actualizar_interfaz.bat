@echo off
chcp 65001 > nul
cd /d "%~dp0"
title Actualizar Interfaz Compilada (Frontend -> backend/static)

echo ===============================================================================
echo   COMPILANDO INTERFAZ WEB PARA DISTRIBUCION PORTABLE (ZIP / BAT / EXE)
echo ===============================================================================
echo.

node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js es necesario para recompilar el codigo fuente de frontend/.
    pause
    exit /b 1
)

if not exist "frontend\node_modules" (
    echo [1/3] Instalando dependencias de frontend...
    pushd frontend
    call npm install
    popd
)

echo [2/3] Ejecutando compilacion estatica de Next.js (npm run build)...
if exist "frontend\.next" rmdir /s /q "frontend\.next"
pushd frontend
call npm run build
if %errorlevel% neq 0 (
    popd
    echo [ERROR] Fallo la compilacion del frontend.
    pause
    exit /b 1
)
popd

echo [3/3] Sincronizando frontend\out hacia backend\static...
if exist "backend\static" rmdir /s /q "backend\static"
xcopy /e /i /y "frontend\out" "backend\static" >nul

echo.
echo [OK] Interfaz actualizada en backend\static.
echo Ahora puedes subir los cambios a GitHub (git add . ^&^& git commit ^&^& git push)
echo o generar el ejecutable con compilar_exe.bat.
echo.
pause
