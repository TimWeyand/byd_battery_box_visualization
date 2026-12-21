// Tests of the bundled card (byd-battery-box-visualization.js) in Chromium with
// the entity registry and states of real installations (test/fixtures).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startBrowser } from './helpers/browser.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const SERIAL = 'P030XXXXXXXXXXXXXXX';
const byKey = (fx, key) => fx.entities.find((e) => e.unique_id.replace(`bydb_${SERIAL}_`, 'bydb_') === `bydb_${key}`)?.entity_id;

let browser;
before(async () => { browser = await startBrowser(); });
after(async () => { await browser?.close(); });

// Mount the card with the states (and registry, unless withRegistry is false)
// of a fixture; returns the page with window.card
async function mount(fx, { withRegistry = true } = {}) {
  const page = await browser.page();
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
  // registry loaded and rendered (one update of Home Assistant only)
  await page.waitForFunction(() => window.wsCalls.length >= 1, null, { timeout: 10000 });
  await page.waitForTimeout(1200);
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

test('card shows the data of the first update of Home Assistant', async () => {
  // no registry call (as in the card preview): nothing renders again on its own
  const fx = load('new_hvs_1x5_en');
  const page = await browser.page();
  await page.evaluate((fx) => {
    const card = document.createElement('byd-battery-box-visualization');
    card.setConfig(card.constructor.getStubConfig());
    document.body.appendChild(card);
    card.hass = { states: fx.states };
    window.card = card;
  }, fx);
  await page.waitForTimeout(1500);
  const s = await shown(page);
  assert.deepEqual(s.towers, [{ ...expectedTower(fx, 1), product: '' }]);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('card takes the product names from hass.devices without fetching the device registry', async () => {
  const fx = load('new_simulated_hvm_2x4_de');
  const page = await browser.page();
  await page.evaluate((fx) => {
    const card = document.createElement('byd-battery-box-visualization');
    card.setConfig(card.constructor.getStubConfig());
    document.body.appendChild(card);
    window.wsCalls = [];
    // as the frontend has them: display entries of entities and devices
    const entities = Object.fromEntries(fx.entities.map((e) => [e.entity_id, { entity_id: e.entity_id, device_id: e.device_id, platform: e.platform }]));
    const devices = Object.fromEntries(fx.devices.map((d) => [d.id, d]));
    card.hass = {
      states: fx.states, entities, devices,
      callWS: async (msg) => {
        window.wsCalls.push(msg.type);
        if (msg.type === 'config/entity_registry/list') return fx.entities;
        throw new Error(`unexpected ${msg.type}`);
      },
    };
    window.card = card;
  }, fx);
  await page.waitForTimeout(1500);
  const s = await shown(page);
  assert.deepEqual(s.towers, [1, 2].map((n) => expectedTower(fx, n)));
  assert.deepEqual(await page.evaluate(() => window.wsCalls), ['config/entity_registry/list']);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('card: an update without changes of the shown values changes nothing in the headers', async () => {
  const fx = load('new_simulated_hvm_2x4_de');
  const page = await mount(fx);
  const result = await page.evaluate(async () => {
    const card = window.card;
    let bmuCalls = 0;
    const orig = card._discoverBMU.bind(card);
    card._discoverBMU = () => { bmuCalls++; return orig(); };
    const system = card.shadowRoot.querySelector('byd-battery-system');
    const headers = [1, 2].map((i) => system.getTower(i)._header.shadowRoot);
    const muts = [];
    const obs = new MutationObserver((l) => muts.push(...l.map((m) => `${m.type}:${m.target.id || m.target.className || m.target.nodeName}`)));
    for (const h of headers) obs.observe(h, { subtree: true, childList: true, attributes: true, characterData: true });
    let rects = 0;
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { rects++; return rect.call(this); };
    // an entity of the box is updated with the same values (new last_updated)
    const soc = Object.keys(window.states).find((k) => k.endsWith('_1_ladezustand'));
    const renders = [];
    const r = card._render.bind(card);
    card._render = () => { renders.push(1); r(); };
    for (let i = 0; i < 6; i++) card.hass = window.makeHass({ ...window.states, [soc]: { ...window.states[soc], last_updated: `u${i}` } });
    await new Promise((res) => setTimeout(res, 1500));
    obs.disconnect();
    Element.prototype.getBoundingClientRect = rect;
    return { muts, rects, renders: renders.length, bmuCalls };
  });
  assert.ok(result.renders >= 6, `card rendered ${result.renders} times`);
  assert.deepEqual(result.muts, []);
  assert.equal(result.rects, 0);
  assert.equal(result.bmuCalls, result.renders);
  await page.close();
});

test('card: the demo data stay the same on further updates', async () => {
  const page = await mount({ entities: [], devices: [], states: { 'sensor.other': { state: '1', attributes: {} } } });
  const result = await page.evaluate(async () => {
    const card = window.card;
    const first = JSON.stringify(card._discoverTowers());
    for (let i = 0; i < 6; i++) card.hass = window.makeHass({ 'sensor.other': { state: String(i), attributes: {}, last_updated: String(i) } });
    await new Promise((r) => setTimeout(r, 700));
    const cells = () => [...card.shadowRoot.querySelector('byd-battery-system').getTower(1)._moduleEls].map((m) => m._voltage.join());
    const shown = cells();
    card.hass = window.makeHass({ 'sensor.other': { state: 'x', attributes: {}, last_updated: 'x' } });
    await new Promise((r) => setTimeout(r, 700));
    return { same: first === JSON.stringify(card._discoverTowers()), shownSame: JSON.stringify(shown) === JSON.stringify(cells()), demo: card._discoverTowers()[0].bmsVersion };
  });
  assert.deepEqual(result, { same: true, shownSame: true, demo: 'demo' });
  await page.close();
});

test('card shows the version of package.json', async () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  const page = await mount(load('new_hvs_1x5_en'));
  const ui = await page.evaluate(() => window.card.shadowRoot.querySelector('byd-battery-system').getTower(1)._header._uiMeta);
  assert.ok(ui.startsWith(`UI ${version}<br>`), ui);
  await page.close();
});
