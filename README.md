# YNAB Datagraph

Clearer, more interactive charts for your [YNAB](https://www.ynab.com) budget, on your own server. Open it from your computer or your phone. It is **strictly read-only**: it cannot change anything in YNAB.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview.png" alt="Overview: this month's spending compared with a usual month, plus income, savings and net worth">
</picture>

> The interface is available in English and Spanish. Every screenshot uses the built-in demo data, not a real budget.

**Contents:** [Try it in a minute](#try-it-in-a-minute) · [What it shows](#what-it-shows) · [How it works](#how-it-works) · [Install it on a server](#install-it-on-a-server) · [Connect YNAB](#connect-ynab) · [Configuration](#configuration) · [Security and privacy](#security-and-privacy) · [Development](#development)

## Try it in a minute

You need [Node.js 24](https://nodejs.org). There is nothing else to install: no `npm install`, no build step and no YNAB account.

```bash
git clone https://github.com/Himar01/ynab-datagraph.git
cd ynab-datagraph
node server/main.ts
```

Open <http://localhost:8080>. The app starts in demo mode, with two years of made-up data.

To see it in Spanish or with another currency symbol, set the variables before starting it. For example, in a Linux or macOS shell: `APP_LANGUAGE=es APP_CURRENCY=USD node server/main.ts`.

## What it shows

### Click any amount to see what is behind it

Every chart leads somewhere. Open a group to see its categories, then click a category for its monthly history, payees and transactions.

![Opening a group in the mosaic, then a category, whose details slide in from the right](docs/images/drill.gif)

### Drag across a chart to compare two dates

Drag from one month to another to see the difference in money and as a percentage. On a phone, press and hold first, then drag.

![Dragging across the net worth chart to see how much it grew between two months](docs/images/compare.gif)

### Where the money goes

View spending by group, category, payee or class, as bars, a donut or a mosaic.

| Mosaic | Donut |
|---|---|
| ![Spending as a mosaic, with categories framed by group](docs/images/mosaic.png) | ![Spending as a donut, with the total in the middle](docs/images/donut.png) |
| **Month by month** | **Day by day** |
| ![Monthly spending as stacked columns](docs/images/trend.png) | ![Calendar where darker days mean more spending](docs/images/calendar.png) |

### How income is used, and how savings grow

| From income to each group | Available balance per category |
|---|---|
| ![Flow diagram from income to classes, groups and what is left](docs/images/flow.png) | ![Step chart of how much each category gained or lost each month](docs/images/savings.png) |

### Filters

Pick the accounts and categories you want, with search and checkboxes. The charts only change when you press **Done**.

![Category filter with a search box and one list of checkboxes](docs/images/filters.png)

### On the phone

| Overview | Spending | Details |
|---|---|---|
| ![Overview on a phone](docs/images/phone-1.png) | ![Mosaic on a phone](docs/images/phone-2.png) | ![Category details in a bottom sheet](docs/images/phone-3.png) |

## How it works

```mermaid
flowchart LR
  Y[YNAB API] -- "read-only, GET" --> S[Server<br>Node.js]
  S --> D[(Local copy<br>SQLite)]
  D --> S
  S -- "your network only" --> B[Browser<br>React + ECharts]
```

1. The first time, the server downloads your whole plan and keeps a local copy in SQLite.
2. When you press **Refresh**, it asks YNAB only for what changed since the last time, then lists the changes.
3. The browser loads the data from that copy and does the sums itself, so changing dates or filters never calls YNAB.

If YNAB has matched your transactions with imported ones, or an account balance does not add up, the server downloads everything again so nothing is counted twice:

![Pressing Refresh: a loading box explains why everything is being downloaded, then a notice lists the changes](docs/images/update.gif)

After most refreshes you just get a short notice. The full list stays in **Settings → Change history**.

![Notice with new, edited and reassigned amounts after a refresh](docs/images/changes.png)

The server also does a full check by itself once 7 days have passed since the last full download, and tells you the result the next time you open the app. If YNAB is unavailable, you keep seeing the last saved data.

**What counts as spending**

- Moving money between budget accounts is neither income nor spending. Neither is paying off a credit card.
- Money sent to an account outside the budget counts as spending if it has a category.
- Refunds reduce the spending of their category.
- Starting balances and balance adjustments only affect net worth.

**Classes** group your YNAB category groups. They come from an initial at the start of the group name: `A - Fixed costs` belongs to class A. This is optional, and you can name each class in the settings.

## Install it on a server

You need a Linux server with Docker and Docker Compose.

```bash
mkdir ynab-datagraph && cd ynab-datagraph
git clone https://github.com/Himar01/ynab-datagraph.git app
sh app/desplegar.sh
```

The first run creates `.env` and stops so you can review it. Set `ALLOWED_HOSTS` to the address you will use, such as `192.168.1.50:8080`, and run the script again:

```bash
sh app/desplegar.sh
```

It builds the image, runs the tests, starts the container on port 8080 and waits until it is healthy. If a test fails, the previous version keeps running.

Your settings and data live outside the code, so updating never touches them:

```text
ynab-datagraph/
├── app/     the code
├── .env     your configuration
└── data/    the local copy and the app's own settings
```

| To do this | Run |
|---|---|
| Update | `git -C app pull && sh app/desplegar.sh` |
| See the logs | `docker logs --tail 50 ynab-datagraph` |
| Remove the app but keep your data | `docker rm -f ynab-datagraph` |

If the `data` folder does not belong to user 1000, which the container runs as, the script changes its owner with `sudo`.

## Connect YNAB

**Before you start, use your firewall to limit who can reach port 8080.** The app has no password, so anyone who can open the page can see your finances.

1. In YNAB, go to **Account Settings → Developer Settings → OAuth Applications → New Application**. Set the redirect URI to exactly `http://localhost:8081/oauth/callback`.
2. Edit `.env`:

   ```ini
   APP_MODE=ynab
   ALLOWED_HOSTS=192.168.1.50:8080
   YNAB_CLIENT_ID=your-client-id
   YNAB_CLIENT_SECRET=your-client-secret
   YNAB_REDIRECT_URI=http://localhost:8081/oauth/callback
   ```

3. Run `sh app/desplegar.sh`, open the app and press **Authorize read-only access**.
4. After you accept in YNAB, the browser says it cannot open `localhost:8081`. This is expected. In the address bar, replace only `localhost:8081` with your server's address, such as `192.168.1.50:8080`, and press Enter. You have 10 minutes.

You only do step 4 when you authorize the app. Do not share that address: it contains a temporary access code.

Personal access tokens are not supported on purpose, because they give full access to your account.

## Configuration

Everything goes in `.env`. After changing it, run `sh app/desplegar.sh` again.

| Variable | Required | What it does |
|---|---|---|
| `APP_MODE` | No | `demo` (default) or `ynab`. Each mode keeps its data in separate files |
| `ALLOWED_HOSTS` | With `ynab` | Addresses you open the app with, separated by commas and without `http://` |
| `APP_LANGUAGE` | No | `en` (default) or `es` for Spanish. It also sets how dates and amounts are written |
| `APP_CURRENCY` | No | Currency to show amounts in, such as `USD` or `EUR`. By default, the one in your YNAB plan. It only changes the symbol: amounts are not converted |
| `TZ` | Recommended | Time zone, used to know what day it is. Example: `Europe/Madrid` |
| `YNAB_CLIENT_ID` | With `ynab` | From your YNAB OAuth application |
| `YNAB_CLIENT_SECRET` | With `ynab` | From your YNAB OAuth application |
| `YNAB_REDIRECT_URI` | With `ynab` | Must be identical to the one registered in YNAB |
| `YNAB_PLAN_ID` | If you have several plans | Which plan to use. If it is missing, the app lists the available ones |

## Security and privacy

- **Read-only.** The app asks YNAB for the `read-only` scope and rejects the authorization if YNAB does not confirm it. It only reads your data with GET requests; the only POST gets and renews that permission.
- **No third parties.** The server only talks to YNAB, and the page only talks to your server.
- **No password.** Limit access with your firewall and never expose the app to the internet.
- **No encryption.** Data is stored unencrypted in `data/` and travels over plain HTTP inside your network.
- **Locked-down container.** It runs without root, with a read-only file system, and Node.js can only write to `data/`.
- **Back up `data/ajustes.sqlite`.** It holds your app settings and change history. The rest of the copy can be downloaded again from YNAB.

## Development

The server is TypeScript that runs directly on Node.js, with no external libraries. The interface uses React and ECharts, both included in the repository.

| Folder | Contents |
|---|---|
| `server/` | Server, YNAB sync, and the rules for income and spending |
| `client/` | Interface source, in React |
| `web/` | Built interface, which is what the server delivers |
| `tests/` | Automated tests |

Run the tests:

```bash
node --test "tests/*.test.ts"
```

After changing `client/`, rebuild `web/app.js` with [esbuild](https://esbuild.github.io) 0.28.2. In a Linux or macOS shell:

```bash
npx esbuild@0.28.2 client/main.tsx --bundle --minify --format=esm --target=es2022 \
  --jsx=automatic --define:process.env.NODE_ENV='"production"' \
  --alias:react=./client/vendor/react --alias:react-dom=./client/vendor/react-dom \
  --alias:scheduler=./client/vendor/scheduler --external:'/vendor/*' \
  --legal-comments=eof --outfile=web/app.js
```

---

Released under the [MIT License](LICENSE). React and ECharts keep their own licenses, included next to their files.

Not affiliated with or endorsed by YNAB.
