const TYPES = {
  checking: 'Corriente',
  savings: 'Ahorro',
  cash: 'Efectivo',
  creditCard: 'Tarjeta de crédito',
  lineOfCredit: 'Línea de crédito',
  otherAsset: 'Activo',
  otherLiability: 'Deuda',
  mortgage: 'Hipoteca',
  autoLoan: 'Préstamo de coche',
  studentLoan: 'Préstamo de estudios',
  personalLoan: 'Préstamo personal',
  medicalDebt: 'Deuda médica',
  otherDebt: 'Otra deuda',
};

const byId = (id) => document.getElementById(id);

function show(id, visible) {
  byId(id).hidden = !visible;
}

function showError(message) {
  byId('error').textContent = message ?? '';
  show('error', Boolean(message));
}

// Los importes llegan en milésimas.
function moneyFormat(currency) {
  const options = currency ? { style: 'currency', currency: currency.iso_code } : { minimumFractionDigits: 2 };
  const format = new Intl.NumberFormat('es-ES', { ...options, useGrouping: 'always' });
  return (amount) => format.format(amount / 1000);
}

const longDate = (date) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

function accountItem(account, money) {
  const item = document.createElement('li');
  const label = document.createElement('div');
  const name = document.createElement('div');
  name.textContent = account.name;
  const type = document.createElement('div');
  type.className = 'muted';
  type.textContent = (TYPES[account.type] ?? account.type) + (account.onBudget ? '' : ', fuera del presupuesto');
  label.append(name, type);
  const amount = document.createElement('span');
  amount.className = account.balance < 0 ? 'amount negative' : 'amount';
  amount.textContent = money(account.balance);
  item.append(label, amount);
  return item;
}

function render(data) {
  const money = moneyFormat(data.currency);
  byId('plan').textContent = data.planName ?? 'YNAB Datagraph';
  byId('synced').textContent = data.sync.syncedAt
    ? `Actualizado: ${new Date(data.sync.syncedAt).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}`
    : 'Todavía no se ha sincronizado';
  show('demo', data.mode === 'demo');
  show('connect', !data.connected);
  showError(data.sync.error);

  show('content', data.sync.syncedAt !== null);
  byId('net-worth').textContent = money(data.accounts.reduce((sum, account) => sum + account.balance, 0));
  byId('accounts').replaceChildren(
    ...data.accounts.filter((account) => !account.closed).map((account) => accountItem(account, money)),
  );

  const wrong = data.accounts.filter((account) => account.balance !== account.computedBalance);
  const problems = wrong.map(
    (account) => `${account.name} no cuadra: faltan o sobran ${money(Math.abs(account.balance - account.computedBalance))}.`,
  );
  if (data.brokenSplits > 0) problems.push(`Transacciones divididas que no suman su total: ${data.brokenSplits}.`);
  byId('check').textContent = problems.length > 0 ? problems.join(' ') : 'Los saldos coinciden con la suma de las transacciones.';
  byId('check').className = problems.length > 0 ? 'error' : '';
  byId('range').textContent = data.firstDate
    ? `${data.transactions.toLocaleString('es-ES')} transacciones, del ${longDate(data.firstDate)} al ${longDate(data.lastDate)}.`
    : 'No hay transacciones.';
}

async function getJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

async function load() {
  const data = await getJson('/api/overview');
  render(data);
  return data.sync;
}

let syncedAt = null;

async function run(work) {
  const button = byId('refresh');
  button.disabled = true;
  try {
    await work();
  } catch {
    showError('No se ha podido conectar con la app. Comprueba que sigue en marcha.');
  } finally {
    button.disabled = false;
  }
}

byId('refresh').addEventListener('click', () =>
  run(async () => {
    byId('synced').textContent = 'Actualizando…';
    await getJson('/api/sync');
    const sync = await load();
    // El servidor deja pasar 30 segundos entre sincronizaciones.
    if (sync.syncedAt === syncedAt && !sync.error) {
      byId('synced').textContent = 'Los datos ya son recientes. Espera 30 segundos para volver a actualizar.';
    }
    syncedAt = sync.syncedAt;
  }),
);

run(async () => {
  syncedAt = (await load()).syncedAt;
});
