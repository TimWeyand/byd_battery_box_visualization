// Tests of the bundled card (byd-battery-box-visualization.js) in Chromium with
// the entity registry and states of real installations (test/fixtures).
// Needs Playwright: npm install --no-save playwright && npx playwright install chromium
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';

const { chromium } = createRequire(import.meta.url)('playwright');
const BUNDLE = readFileSync(new URL('../byd-battery-box-visualization.js', import.meta.url), 'utf8');
const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const SERIAL = 'P030XXXXXXXXXXXXXXX';
const byKey = (fx, key) => fx.entities.find((e) => e.unique_id.replace(`bydb_${SERIAL}_`, 'bydb_') === `bydb_${key}`)?.entity_id;

// The bundle uses import.meta.url: serve it over HTTP
let browser, server, origin;
before(async () => {
  server = createServer((req, res) => {
    if (req.url === '/card.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(BUNDLE);
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!DOCTYPE html><html><body></body></html>');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

// Mount the card with the states (and registry, unless withRegistry is false)
// of a fixture; returns the page with window.card
async function mount(fx, { withRegistry = true } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${origin}/`);
  await page.addScriptTag({ type: 'module', url: '/card.js' });
  await page.waitForFunction(() => customElements.get('byd-battery-box-visualization'), null, { timeout: 10000 });
  await page.evaluate(({ fx, withRegistry }) => {
    const card = document.createElement('byd-battery-box-visualization');
    card.setConfig(card.constructor.getStubConfig());
    window.wsCalls = [];
    window.makeHass = (states) => ({
      states,
      callWS: async (msg) => {
        window.wsCalls.push(msg.type);
        if (!withRegistry) throw new Error('Unauthorized');
        if (msg.type === 'config/entity_registry/list') return fx.entities;
        if (msg.type === 'config/device_registry/list') return fx.devices;
        throw new Error(`unknown ${msg.type}`);
      },
    });
    window.states = Object.fromEntries(Object.entries(fx.states).map(([id, s]) => [id, { entity_id: id, ...s, last_updated: 't0' }]));
    document.body.appendChild(card);
    card.hass = window.makeHass(window.states);
    window.card = card;
  }, { fx, withRegistry });
  await page.waitForFunction(() => window.wsCalls.length >= 1, null, { timeout: 10000 });
  // Home Assistant sends further updates: the towers of byd-battery-system
  // exist only from the next frame on, the first update fills nothing
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(600);
    await page.evaluate(() => { window.card.hass = window.makeHass(window.states); });
  }
  await page.waitForTimeout(700);
  page.errors = errors;
  return page;
}

// What the card shows: towers with header values and modules
const shown = (page) => page.evaluate(() => {
  const card = window.card;
  const towers = card._discoverTowers();
  const system = card.shadowRoot.querySelector('byd-battery-system');
  return {
    towers: towers.map((t, i) => {
      const el = system.getTower(i + 1);
      return {
        id: t.id, modules: t.modules, demo: t.bmsVersion === 'demo',
        soc: el._header._soc, soh: el._header._soh, bmsVersion: el._header._bmsVersion,
        product: el._header._productName, moduleEls: el._moduleEls.length,
        cells: t.voltage.map((m) => m.length),
      };
    }),
    power: card._discoverBMU().power,
  };
});

function expectedTower(fx, n) {
  const cells = fx.states[byKey(fx, `bms${n}_avg_c_v`)].attributes.cell_voltages;
  const bmsDevice = fx.entities.find((e) => e.entity_id === byKey(fx, `bms${n}_avg_c_v`)).device_id;
  return {
    id: n, modules: cells.length, demo: false,
    soc: Number(fx.states[byKey(fx, `bms${n}_soc`)].state),
    soh: Number(fx.states[byKey(fx, `bms${n}_soh`)].state),
    bmsVersion: fx.states[byKey(fx, 'bms_v')].state,
    product: fx.devices.find((d) => d.id === bmsDevice).model || '',
    moduleEls: cells.length,
    cells: cells.map((m) => m.v.length),
  };
}

const SCENARIOS = [
  ['0.1.x migrated by 0.3.0', 'migrated_0_1_hvm_2x4', [1, 2]],
  ['0.2.0/0.3.0, English, HVS 1x5', 'new_hvs_1x5_en', [1]],
  ['0.2.0/0.3.0, English, HVM 1x8', 'new_hvm_1x8_en', [1]],
  ['0.2.0/0.3.0, German, HVS 1x5', 'new_hvs_1x5_de', [1]],
  ['0.2.0/0.3.0, German, HVM 2x4', 'new_simulated_hvm_2x4_de', [1, 2]],
];

for (const [name, file, towers] of SCENARIOS) {
  test(`card shows the box: ${name}`, async () => {
    const fx = load(file);
    const page = await mount(fx);
    const s = await shown(page);
    assert.deepEqual(s.towers, towers.map((n) => expectedTower(fx, n)));
    assert.equal(s.power, Number(fx.states[byKey(fx, 'power')].state));
    assert.deepEqual(page.errors, []);
    await page.close();
  });
}

test('card without access to the registry: English entity IDs are found', async () => {
  const fx = load('new_hvs_1x5_en');
  const page = await mount(fx, { withRegistry: false });
  const s = await shown(page);
  assert.deepEqual(s.towers, [expectedTower(fx, 1)].map((t) => ({ ...t, product: '' })));
  await page.close();
});

test('card without byd_battery_box entities shows demo data', async () => {
  const page = await mount({ entities: [], devices: [], states: { 'sensor.other': { state: '1', attributes: {} } } });
  const s = await shown(page);
  assert.equal(s.towers.length, 1);
  assert.equal(s.towers[0].demo, true);
  await page.close();
});

test('card renders again only when one of its entities changes', async () => {
  const fx = load('new_hvs_1x5_de');
  const page = await mount(fx);
  const counts = await page.evaluate(async () => {
    const card = window.card;
    let renders = 0;
    const orig = card._render.bind(card);
    card._render = () => { renders++; orig(); };
    // more than the first five updates, which always render
    for (let i = 0; i < 6; i++) card.hass = window.makeHass({ ...window.states });
    const before = renders;
    // other entities change
    for (let i = 0; i < 20; i++) card.hass = window.makeHass({ ...window.states, 'sensor.other': { state: String(i), last_updated: String(i) } });
    const afterOther = renders;
    // an entity of the box changes (German entity ID)
    const soc = Object.keys(window.states).find((k) => k.endsWith('_1_ladezustand'));
    card.hass = window.makeHass({ ...window.states, [soc]: { ...window.states[soc], state: '12', last_updated: 't1' } });
    return { before, afterOther, afterSoc: renders, wsCalls: window.wsCalls.length };
  });
  assert.equal(counts.afterOther, counts.before);
  assert.equal(counts.afterSoc, counts.before + 1);
  assert.equal(counts.wsCalls, 2); // entity and device registry, fetched once
  const s = await shown(page);
  assert.equal(s.towers[0].soc, 12);
  await page.close();
});

test('card finds a renamed entity after fetching the registry again', async () => {
  const fx = load('new_hvs_1x5_de');
  const page = await mount(fx);
  const soc = await page.evaluate(async ({ fx }) => {
    const card = window.card;
    const old = Object.keys(window.states).find((k) => k.endsWith('_1_ladezustand'));
    const entities = fx.entities.map((e) => (e.entity_id === old ? { ...e, entity_id: 'sensor.tower_soc' } : e));
    const states = { ...window.states, 'sensor.tower_soc': { ...window.states[old], state: '42', last_updated: 't2' } };
    delete states[old];
    card._registryFetched = 0; // as if the last fetch was long ago
    card.hass = {
      states,
      callWS: async (msg) => (msg.type === 'config/entity_registry/list' ? entities : fx.devices),
    };
    for (let i = 0; i < 6; i++) card.hass = { ...card._hass, states: { ...states } };
    await new Promise((r) => setTimeout(r, 700));
    return card._discoverTowers()[0].soc;
  }, { fx });
  assert.equal(soc, 42);
  await page.close();
});
