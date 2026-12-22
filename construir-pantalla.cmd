@echo off
rem Genera web\app.js a partir de la carpeta client. Hay que ejecutarlo al cambiar la pantalla.
cd /d "%~dp0"
".tools\esbuild\esbuild.exe" client/main.tsx --bundle --minify --format=esm --target=es2022 --jsx=automatic "--define:process.env.NODE_ENV='production'" --alias:react=./client/vendor/react --alias:react-dom=./client/vendor/react-dom --alias:scheduler=./client/vendor/scheduler "--external:/vendor/*" --legal-comments=eof --outfile=web/app.js
