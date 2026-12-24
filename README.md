# YNAB Datagraph

Aplicación web personal con gráficos sobre tus datos de [YNAB](https://www.ynab.com). Funciona en tu propio servidor, se abre desde el PC o el móvil y **solo lee**: no puede modificar nada en YNAB.

> **Estado:** conectada con YNAB y en uso. Las cuatro primeras fases están terminadas.

## Qué muestra

- **Resumen:** ritmo del mes frente a lo habitual, ingresos, ahorro, patrimonio y lo que conviene revisar.
- **Gastos:** reparto, evolución, comparación de periodos, calendario y plan, por grupo, categoría o beneficiario.
- **Flujo:** ingresos frente a gastos, cuánto se ahorra y a dónde va cada euro.
- **Patrimonio:** suma de las cuentas, saldo de cada una y cómo crece el disponible de las categorías que elijas.

Al pulsar cualquier dato se abre a la derecha su detalle: cuánto es, si es más o menos de lo habitual, qué tiene dentro y sus movimientos.

## Dos modos de uso

Se elige con `APP_MODE` en el archivo `.env`:

| `APP_MODE` | Qué hace | Qué necesita |
|---|---|---|
| `demo` (por defecto) | Muestra datos ficticios. No se conecta a YNAB | Nada |
| `ynab` | Muestra tus datos | `ALLOWED_HOSTS` y las claves de YNAB |

Cada modo guarda sus datos en un archivo distinto, así que nunca se mezclan.

## Empezar

**En un servidor con Docker.** Descomprime la entrega y ejecuta su script. La primera vez crea el archivo `.env` y se detiene para que lo revises; al ejecutarlo de nuevo, arranca la app en el puerto 8080:

```bash
sh vX.Y/desplegar.sh
```

Los pasos completos, el firewall, las actualizaciones y cómo volver atrás están en [DESPLIEGUE.md](DESPLIEGUE.md).

**En un PC con Windows, sin Docker y con datos ficticios.** Abre `probar-en-pc.cmd` y entra en `http://localhost:8080`. Necesita Node 24 portable en `.tools\node`, que no se incluye en el proyecto.

## Configuración

Va en el archivo `.env`, fuera de la carpeta de cada versión. La plantilla es [.env.example](.env.example).

| Variable | Obligatoria | Para qué sirve |
|---|---|---|
| `APP_MODE` | No | `demo` o `ynab`. Por defecto, `demo` |
| `ALLOWED_HOSTS` | Con `ynab` | Direcciones con las que se abre la app, separadas por comas y sin `http://`. Ejemplo: `192.168.1.50:8080`. Vacía permite cualquiera, solo en modo `demo` |
| `APP_LANGUAGE` | No | Idioma: `en` (inglés, si falta) o `es` (español) |
| `APP_CURRENCY` | No | Moneda con la que se enseñan los importes, como `EUR` o `USD`. Si falta, la del plan de YNAB. Solo cambia el símbolo: no convierte los importes |
| `TZ` | Recomendada | Zona horaria, para saber qué día es hoy. Ejemplo: `Europe/Madrid` |
| `YNAB_CLIENT_ID` | Con `ynab` | Identificador de tu aplicación OAuth de YNAB |
| `YNAB_CLIENT_SECRET` | Con `ynab` | Clave secreta de esa aplicación |
| `YNAB_REDIRECT_URI` | Con `ynab` | Dirección a la que vuelve YNAB tras autorizar: `http://localhost:8081/oauth/callback`. Debe ser idéntica a la registrada en YNAB |
| `YNAB_PLAN_ID` | Si tienes varios planes | Qué plan usar. Si falta, la app muestra los disponibles |

Después de cambiar `.env` hay que recrear el contenedor, desde la carpeta de la versión:

```bash
docker compose up -d --force-recreate
```

## Conectar con YNAB

Antes, limita en el firewall quién puede abrir el puerto 8080.

1. En YNAB, entra en Account Settings → Developer Settings → OAuth Applications → **New Application**. En Redirect URI(s) deja solo `http://localhost:8081/oauth/callback`.
2. Escribe las claves en `.env`, rellena `ALLOWED_HOSTS` y cambia a `APP_MODE=ynab`.
3. Recrea el contenedor, abre la app y pulsa **Autorizar acceso de solo lectura**.
4. Tras aceptar en YNAB, el navegador mostrará que no puede abrir `localhost:8081`. Es lo esperado: en la barra de direcciones cambia solo `localhost:8081` por la dirección de tu servidor, por ejemplo `192.168.1.50:8080`, deja el resto igual y pulsa Intro. Hay 10 minutos para hacerlo.

El paso 4 solo hace falta al autorizar. YNAB indica `localhost` para uso local y no contempla direcciones de la red de casa. No compartas esa dirección: contiene un código de acceso temporal.

No uses un token personal (Personal Access Token): da acceso completo, y la app no lo admite.

## Cómo se actualizan los datos

- La primera vez descarga el plan completo. Después pide a YNAB solo los cambios.
- Lo hace al pulsar **Actualizar**, con un mínimo de 30 segundos entre veces. Arriba se lee cuánto hace de la última.
- Si hay movimientos emparejados con los del banco, o un saldo no cuadra, descarga todo otra vez para no contar nada dos veces. Mientras tanto sale un recuadro de carga.
- **Revisión semanal:** a los 7 días de la última descarga completa, el servidor hace otra él solo. Al entrar, un mensaje dice cuándo fue y qué cambió.
- Al terminar, un aviso dice cuántos movimientos y asignaciones han cambiado y enseña unos cuantos. El detalle queda en **Ajustes → Historial de cambios**.
- Los gráficos y filtros usan la copia local, sin llamar a YNAB.
- La copia se puede borrar: se vuelve a descargar. `ajustes.sqlite` no: tus ajustes y el historial solo están ahí.
- Si YNAB no responde, se siguen viendo los últimos datos guardados.

## Seguridad y privacidad

- **Solo lectura:** pide a YNAB un permiso `read-only` y lo descarta si YNAB no lo confirma. A los datos solo accede con peticiones GET. El único POST obtiene y renueva ese permiso.
- **Ajustes propios:** lo único que se puede guardar desde la página son los ajustes de la app (qué va aparte del gasto y el nombre de cada clase). Van en `data/ajustes.sqlite` y no llegan a YNAB. Como no hay contraseña, puede cambiarlos cualquiera que abra la página.
- **Sin contraseña:** quien pueda abrir la página ve todas tus finanzas. No la publiques en internet y limita el acceso con el firewall.
- **Sin cifrar:** los datos se guardan sin cifrar en la carpeta `data` del servidor y viajan por HTTP dentro de tu red.
- **Sin terceros:** el servidor solo se conecta con YNAB, y la página solo con tu servidor.
- **Claves:** nunca deben guardarse en Git. `.env` y `data` están excluidos.

## Para desarrollar

TypeScript sobre Node 24, React, ECharts y SQLite. El servidor no usa librerías externas.

| Carpeta o archivo | Contenido |
|---|---|
| `server/` | Servidor, sincronización y reglas de qué es ingreso o gasto |
| `client/` | Pantalla, en React, y las sumas de los gráficos |
| `web/` | Pantalla ya generada, que es la que se sirve |
| `tests/` | Pruebas automáticas |
| `construir-pantalla.cmd` | Regenera `web/app.js` tras cambiar `client/`. Necesita esbuild en `.tools\esbuild` |

Pruebas:

```bash
node --test "tests/*.test.ts"
```

