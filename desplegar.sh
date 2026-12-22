#!/bin/sh
# Se ejecuta en el servidor, después de descomprimir la entrega:  sh vX.Y/desplegar.sh
# Construye esta versión y sustituye a la anterior. No modifica .env ni borra datos.
set -eu
cd "$(dirname "$0")"
version=$(basename "$(pwd)")
base=$(cd .. && pwd)

if [ "$(id -u)" = 0 ]; then as_root=""; else as_root="sudo"; fi

if [ ! -f ../.env ]; then
  cp .env.example ../.env
  chmod 600 ../.env
  echo "He creado $base/.env con datos de ejemplo."
  echo "Pon en ALLOWED_HOSTS la dirección con la que abrirás la app y vuelve a ejecutar este script."
  exit 1
fi

# El contenedor funciona con el usuario 1000, sin privilegios, y necesita escribir en data.
mkdir -p ../data
if [ "$(stat -c %u ../data)" != 1000 ]; then
  echo "La carpeta $base/data no es del usuario 1000. La cambio (puede pedir tu contraseña)."
  $as_root chown -R 1000:1000 ../data
  $as_root chmod 700 ../data
fi

echo "Construyendo $version. Si falla una prueba, sigue funcionando la versión anterior."
docker compose build
docker compose up -d --force-recreate

echo "Esperando a que arranque..."
tries=0
while [ "$tries" -lt 30 ]; do
  status=$(docker inspect -f '{{.State.Health.Status}}' ynab-datagraph 2>/dev/null || echo desconocido)
  if [ "$status" = healthy ]; then
    echo "Listo: $version está funcionando en el puerto 8080."
    exit 0
  fi
  tries=$((tries + 1))
  sleep 2
done

echo "La app no ha arrancado bien (estado: $status). Últimas líneas del registro:"
docker compose logs --no-log-prefix --tail 40
echo "Para volver a la versión anterior, ejecuta el desplegar.sh de su carpeta."
exit 1
