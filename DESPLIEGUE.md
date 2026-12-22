# Desplegar en el servidor

Sustituye `192.168.1.50` por la IP de tu máquina de dockers.

## Primera vez

1. En el servidor, crea las carpetas. El contenedor funciona con el usuario 1000, sin privilegios, y necesita poder escribir en `data`:

   ```bash
   mkdir -p ~/ynab-datagraph/data
   sudo chown 1000:1000 ~/ynab-datagraph/data
   sudo chmod 700 ~/ynab-datagraph/data
   ```

2. Sube por SFTP el paquete `ynab-datagraph-vX.Y.tar.gz` a `~/ynab-datagraph` y descomprímelo. Crea su propia carpeta, `vX.Y`:

   ```bash
   cd ~/ynab-datagraph
   sha256sum ynab-datagraph-vX.Y.tar.gz
   tar -xzf ynab-datagraph-vX.Y.tar.gz
   ```

   La huella debe ser la misma que se indicó al entregar el paquete.

3. Crea la configuración y pon tu IP en `ALLOWED_HOSTS`:

   ```bash
   cp vX.Y/.env.example .env
   chmod 600 .env
   nano .env
   ```

4. Comprueba que el puerto 8080 está libre. Si no muestra nada, lo está:

   ```bash
   sudo ss -ltnp 'sport = :8080'
   ```

5. Construye y arranca. Aquí se descarga la imagen de Node y se ejecutan las pruebas:

   ```bash
   cd vX.Y
   docker compose up -d --build
   docker compose ps
   ```

   Tras unos segundos debe aparecer `healthy`. Abre `http://192.168.1.50:8080`.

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

## Actualizar

Sube el paquete nuevo, descomprímelo y, desde su carpeta, ejecuta `docker compose up -d --build`. Sustituye al contenedor anterior; `.env` y `data` no se tocan.

## Volver a la versión anterior

Ejecuta `docker compose up -d --build` en la carpeta de esa versión.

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
