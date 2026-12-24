# Desplegar en el servidor

Sustituye `192.168.1.50` por la IP de tu máquina de dockers.

## Desplegar o actualizar

Los pasos son los mismos la primera vez y en cada entrega.

1. Sube por SFTP el paquete `ynab-datagraph-vX.Y.tar.gz` a `~/ynab-datagraph`.
2. En el servidor:

   ```bash
   cd ~/ynab-datagraph
   sha256sum ynab-datagraph-vX.Y.tar.gz
   tar -xzf ynab-datagraph-vX.Y.tar.gz
   sh vX.Y/desplegar.sh
   ```

   La huella debe ser la que se indicó con el paquete. Si no coincide, no lo descomprimas y vuelve a subirlo.

`desplegar.sh` hace lo siguiente:

- La primera vez crea `.env` y se detiene para que pongas tu dirección. Después no lo modifica nunca.
- Si la carpeta `data` no es del usuario 1000, la cambia con `sudo`. No borra su contenido.
- Construye la imagen, que ejecuta las pruebas, sustituye el contenedor y espera a que funcione.
- Si algo falla, muestra las últimas líneas del registro.

## Configuración (`.env`)

- `ALLOWED_HOSTS`: las direcciones con las que abres la app, separadas por comas, sin `http://` y con el puerto si aparece en el navegador. Ejemplo: `192.168.1.50:8080,ynab.midominio.com`.
- `APP_LANGUAGE`: `es` para verla en español. Sin esta línea sale en inglés.
- Vacío permite cualquiera, pero solo con `APP_MODE=demo`. Con `ynab` la app no arranca sin ella.
- Tras cambiar `.env` hay que recrear el contenedor, desde la carpeta de la versión: `docker compose up -d --force-recreate`.

## Firewall, antes de conectar YNAB

La app no tiene contraseña. En Proxmox, en la máquina virtual → Firewall, añade estas reglas en este orden:

| Orden | Dirección | Acción | Origen | Protocolo | Puerto de destino |
|---|---|---|---|---|---|
| 1 | in | ACCEPT | IP de tu PC | tcp | 8080 |
| 2 | in | ACCEPT | IP de tu móvil | tcp | 8080 |
| 3 | in | DROP | (vacío) | tcp | 8080 |

- Antes de activar el firewall en la máquina, pon su política de entrada (Input Policy) en `ACCEPT`. Así solo se restringe el 8080 y no se cortan tus otros contenedores ni el SSH.
- El firewall debe estar activo también en el centro de datos y en la tarjeta de red de la máquina. **Al activarlo en el centro de datos se aplica su propia política a los nodos: revisa antes que no pierdes el acceso a Proxmox.**
- Reserva en el router las IP del PC y del móvil, y desactiva la MAC aleatoria del móvil para esa wifi.
- Comprueba con otro dispositivo de la wifi que la página **no** abre.

## Volver a la versión anterior

Ejecuta el `desplegar.sh` de la carpeta de esa versión. La v0.1 no lo tiene: en su carpeta, `docker compose up -d --build`.

## Si algo falla

```bash
docker compose logs --tail 50
```

El registro no contiene credenciales. Aun así, revísalo antes de compartirlo.

## Quitar todo

```bash
docker compose down --rmi local
```

Después puedes borrar la carpeta `ynab-datagraph`.
