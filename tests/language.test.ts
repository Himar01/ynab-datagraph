// La app en inglés, que es como sale si no se dice nada (IDI-1 a IDI-4).

import './english.ts';

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { compareSlots, inMoney } from '../client/compare.ts';
import { DOWNLOAD_REASONS, agoText, changesText, inPeriodText, longDate, moneyFormat, ofPeriod, percent, periodText, shortMonth, slotLong } from '../client/format.ts';
import { monthSlots, wholeMonths } from '../client/period.ts';
import { chipsOf, flatList } from '../client/pick.ts';
import { loadConfig } from '../server/config.ts';
import { openReader, openWriter } from '../server/db.ts';
import { DemoSource, buildDemoPlan } from '../server/demo.ts';
import { HistoryStore } from '../server/history.ts';
import { createApp } from '../server/http.ts';
import { LANGUAGE, languageOf } from '../server/language.ts';
import { SettingsStore } from '../server/settings.ts';
import { SyncService } from '../server/sync.ts';
import { temporaryFolder } from './helpers.ts';

const currency = (iso_code: string) =>
  ({ iso_code, decimal_digits: 2, decimal_separator: ',', group_separator: '.', currency_symbol: '€', symbol_first: false, display_symbol: true });

test('IDI-1: sin decir nada sale en inglés, y solo valen en y es', () => {
  assert.equal(LANGUAGE, 'en');
  assert.deepEqual([undefined, '', 'en', 'es', ' ES '].map(languageOf), ['en', 'en', 'en', 'es', 'es']);
  assert.equal(languageOf('fr'), null);
  assert.throws(() => loadConfig({ APP_LANGUAGE: 'fr' }), /APP_LANGUAGE must be "en" or "es"/);
  assert.doesNotThrow(() => loadConfig({ APP_LANGUAGE: 'es' }));
});

test('IDI-4: la moneda se puede cambiar, y si falta es la del plan', () => {
  assert.equal(loadConfig({}).currency, null);
  assert.equal(loadConfig({ APP_CURRENCY: '' }).currency, null);
  assert.equal(loadConfig({ APP_CURRENCY: 'usd' }).currency, 'USD');
  for (const bad of ['$', 'dólar', 'XXQ']) assert.throws(() => loadConfig({ APP_CURRENCY: bad }), /APP_CURRENCY must be a currency code/);
});

test('IDI-3: importes en inglés, con el símbolo corto', () => {
  const euros = moneyFormat(currency('EUR'), false);
  assert.deepEqual([euros.short(1_234_000), euros.full(-1_234_560), euros.signed(50_000)], ['€1,234', '-€1,234.56', '+€50']);
  assert.equal(moneyFormat(currency('USD'), false).short(1_234_000), '$1,234');
  assert.equal(percent(0.08), '8%');
});

test('IDI-3: fechas y periodos en inglés', () => {
  assert.equal(longDate('2026-12-24'), '24 December 2026');
  assert.equal(shortMonth('2026-12'), 'Dec 26');
  const [month, year, across] = [wholeMonths('2026-12'), wholeMonths('2026-01', '2026-12'), wholeMonths('2025-11', '2026-02')];
  assert.deepEqual([month, year, across].map(periodText), ['December 2026', 'Jan to Dec 2026', 'Nov 2025 to Feb 2026']);
  assert.deepEqual([month, year].map(ofPeriod), ['in December 2026', 'from Jan to Dec 2026']);
  assert.deepEqual([month, year].map(inPeriodText), ['in December 2026', 'from Jan to Dec 2026']);
  const days = { from: '2026-08-03', to: '2026-08-17' };
  assert.deepEqual([periodText(days), ofPeriod(days), ofPeriod({ from: days.to, to: days.to })], ['3 to 17 August 2026', 'from 3 to 17 August 2026', 'on 17 August 2026']);
  assert.equal(slotLong(monthSlots(days)[0]!), 'August 2026 (days 3 to 17 of 31)');
});

test('IDI-2: frases en inglés', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.deepEqual(['2026-12-24T11:59:50Z', '2026-12-24T11:55:00Z'].map((then) => agoText(then, now)), ['just now', '5 minutes ago']);
  const none = { added: 0, edited: 0, removed: 0, assigned: 0, downloaded: 0 };
  assert.equal(changesText({ ...none, added: 3, edited: 1, assigned: 2 }), '3 new transactions, 1 edited and 2 assignments');
  assert.equal(changesText({ ...none, removed: 1 }), '1 deleted transaction');
  assert.equal(changesText({ ...none, downloaded: 1_200 }), 'Full download: 1,200 transactions');
  assert.match(DOWNLOAD_REASONS.weekly, /weekly review/);
  const parts = flatList(['Bank', 'Card', 'Cash'].map((name) => ({ id: name, name })));
  assert.deepEqual(chipsOf(parts, ['Cash'], 'accounts').map((chip) => chip.text), ['Without Cash']);

  const slots = monthSlots(wholeMonths('2026-10', '2026-12'));
  const compare = compareSlots(slots, [100_000, 120_000, 90_000], inMoney(moneyFormat(currency('EUR'), false), -1), { today: '2026-12-24', grows: true });
  assert.deepEqual([compare.read(0, 1).main, compare.read(0, 1).below, compare.read(0, 2).below], ['▲ €20 · 20%', 'from Oct to Nov 2026', 'from Oct to Dec 2026 · Dec not finished']);
});

test('IDI-2: los datos ficticios son los mismos en los dos idiomas, con otros nombres', () => {
  const read = (language: string) => {
    const code = "const { buildDemoPlan } = await import('./server/demo.ts'); console.log(JSON.stringify(buildDemoPlan(new Date('2026-12-15T12:00:00Z'))))";
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', maxBuffer: 50_000_000, env: { ...process.env, APP_LANGUAGE: language } }));
  };
  const [english, spanish] = [buildDemoPlan(new Date('2026-12-15T12:00:00Z')), read('es')];
  assert.deepEqual(english.transactions, spanish.transactions);
  assert.deepEqual(english.months!.map((month) => month.activity), spanish.months.map((month: { activity: number }) => month.activity));
  assert.deepEqual([english.accounts![0]!.name, spanish.accounts[0].name], ['Checking account', 'Cuenta corriente']);
  assert.equal(english.payees!.length, spanish.payees.length);
});

test('IDI-1, IDI-4: la página dice su idioma y los datos llevan la moneda elegida', async () => {
  const folder = temporaryFolder();
  const [writer, own] = [openWriter(folder.path('demo.sqlite')), folder.path('own.sqlite')];
  const reader = openReader(folder.path('demo.sqlite'));
  const [settings, history] = [new SettingsStore(own), new HistoryStore(own)];
  const sync = new SyncService(writer, new DemoSource(), (changes, at) => history.add(changes, at));
  await sync.sync();
  const app = createApp({ reader, sync, auth: null, settings, history, allowedHosts: [], currency: 'USD', webDir: 'web', version: 'v0.1' });
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const home = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  try {
    assert.match(await (await fetch(home)).text(), /<html lang="en">/);
    assert.equal(((await (await fetch(`${home}/api/overview`)).json()) as { currency: { iso_code: string } }).currency.iso_code, 'USD');
    assert.equal(await (await fetch(`${home}/api/data`, { method: 'POST' })).text(), 'This app is read-only.');
  } finally {
    await new Promise((resolve) => app.close(resolve));
    for (const store of [settings, history, reader, writer]) store.close();
    folder.remove();
  }
});
