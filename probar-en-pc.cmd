@echo off
rem Abre la app en este PC con datos ficticios: http://localhost:8080
rem Solo es accesible desde este equipo. Para detenerla, cierra esta ventana.
cd /d "%~dp0"
set "APP_MODE=demo"
set "HOST=127.0.0.1"
set "PORT=8080"
set "DATA_DIR=./data"
set "WEB_DIR=./web"
set "ALLOWED_HOSTS=localhost:8080,127.0.0.1:8080"
rem La pantalla indica la ultima entrega y que es una prueba.
set "ULTIMA_ENTREGA="
for /f "delims=" %%T in ('git tag --list "entrega/v*" --sort^=v:refname 2^>nul') do set "ULTIMA_ENTREGA=%%T"
".tools\node\node.exe" --permission "--allow-fs-read=%CD%\*" "--allow-fs-write=%CD%\data" "--allow-fs-write=%CD%\data\*" server/main.ts
pause
