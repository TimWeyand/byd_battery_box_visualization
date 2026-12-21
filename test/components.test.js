// Tests of the web components in Chromium: data set right after creating or
// resizing towers and modules must not be lost by a later (debounced) render.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './helpers/browser.js';

let browser;
before(async () => { browser = await startBrowser(); });
after(async () => { await browser?.close(); });

const cells = (n, base) => Array.from({ length: n }, (_, i) => base + i);

// Runs fn(document) in the page, waits for all debounced renders, returns check()
async function run(fn, check) {
  const page = await browser.page();
  await page.evaluate(fn);
  await page.waitForTimeout(1500);
  const result = await page.evaluate(check);
  assert.deepEqual(page.errors, []);
  await page.close();
  return result;
}

// what a tower shows: header values and the voltages of its modules
const TOWER_STATE = `(t) => ({
  soc: t._header?._soc, product: t._header?._productName ?? null,
  modules: t._moduleEls.length,
  voltages: t._moduleEls.map((m) => m._voltage?.length ?? 0),
  inDom: t.shadowRoot.contains(t._header) && t._moduleEls.every((m) => t.shadowRoot.contains(m)),
})`;

test('system: towers exist right after the first setTowers, also for one tower', async () => {
  for (const count of [1, 2]) {
    const result = await run(`(() => {
      const s = document.createElement('byd-battery-system');
      document.body.appendChild(s);
      s.setTowers(${count});
      window.created = [1, 2].map((i) => s.getTower(i) || null);
      for (const t of window.created) if (t) { t.setModules(3); t.setStateOfCharge(55); t.setVoltage(${JSON.stringify([cells(32, 3300), cells(32, 3300), cells(32, 3300)])}); }
      window.s = s;
    })()`, `(() => {
      const state = ${TOWER_STATE};
      return { same: window.created.slice(0, ${count}).every((t, i) => t === window.s.getTower(i + 1)), towers: [1, 2].map((i) => window.s.getTower(i)).filter(Boolean).map(state) };
    })()`);
    assert.equal(result.same, true, `${count} tower(s) created again`);
    assert.equal(result.towers.length, count);
    for (const t of result.towers) assert.deepEqual(t, { soc: 55, product: '', modules: 3, voltages: [32, 32, 32], inDom: true });
  }
});

test('system: more towers keep the existing ones and their data', async () => {
  const result = await run(`(() => {
    const s = document.createElement('byd-battery-system');
    document.body.appendChild(s);
    s.setTowers(1);
    const t1 = s.getTower(1);
    t1.setModules(3); t1.setStateOfCharge(61); t1.setVoltage(${JSON.stringify([cells(16, 3300), cells(16, 3300), cells(16, 3300)])});
    s.setTowers(2);
    window.t1 = t1; window.s = s;
    s.getTower(2).setModules(4);
  })()`, `(() => ({ same: window.s.getTower(1) === window.t1, t1: (${TOWER_STATE})(window.s.getTower(1)), t2modules: window.s.getTower(2)._moduleEls.length }))()`);
  assert.equal(result.same, true);
  assert.deepEqual(result.t1, { soc: 61, product: '', modules: 3, voltages: [16, 16, 16], inDom: true });
  assert.equal(result.t2modules, 4);
});

test('tower: data of the first update is kept, also with the default of two modules', async () => {
  for (const modules of [2, 5]) {
    const result = await run(`(() => {
      const t = document.createElement('byd-battery-tower');
      document.body.appendChild(t);
      t.setModules(${modules});
      t.setStateOfCharge(42);
      t.setProductName('HVS');
      t.setVoltage(${JSON.stringify(Array.from({ length: modules }, () => cells(32, 3300)))});
      window.t = t;
    })()`, `(${TOWER_STATE})(window.t)`);
    assert.deepEqual(result, { soc: 42, product: 'HVS', modules, voltages: Array(modules).fill(32), inDom: true });
  }
});

test('tower: more modules keep the header and the data of the existing modules', async () => {
  const result = await run(`(() => {
    const t = document.createElement('byd-battery-tower');
    document.body.appendChild(t);
    t.setModules(3);
    t.setStateOfCharge(77);
    t.setVoltage(${JSON.stringify([cells(32, 3300), cells(32, 3300), cells(32, 3300)])});
    window.t = t;
    setTimeout(() => t.setModules(4), 50);
  })()`, `(${TOWER_STATE})(window.t)`);
  assert.deepEqual(result, { soc: 77, product: '', modules: 4, voltages: [32, 32, 32, 0], inDom: true });
});

// Style changes in the cells of a module while fn runs (attributes style and class)
const CELL_MUTATIONS = (fn) => `(async () => {
  const m = window.m;
  const muts = [];
  const obs = new MutationObserver((list) => { for (const r of list) muts.push(r.target); });
  obs.observe(m.shadowRoot.querySelector('.cells'), { subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  (${fn})(m);
  await new Promise((r) => setTimeout(r, 1500));
  obs.disconnect();
  const cellsEls = [...m.shadowRoot.querySelectorAll('.cell')];
  return [...new Set(muts.map((t) => cellsEls.findIndex((c) => c === t || c.contains(t))))].sort((a, b) => a - b);
})()`;

async function moduleWithData(page) {
  await page.evaluate(`(() => {
    const m = document.createElement('byd-battery-module');
    document.body.appendChild(m);
    m.setChartMinVoltage(3200); m.setChartMaxVoltage(3500);
    m.setHistoryMinVoltage(${JSON.stringify(cells(32, 3250))});
    m.setHistoryMaxVoltage(${JSON.stringify(cells(32, 3350))});
    m.setVoltage(${JSON.stringify(cells(32, 3300))});
    m.setCellBallancing(${JSON.stringify(Array(32).fill(0))});
    window.m = m;
  })()`);
  await page.waitForTimeout(1500);
}

test('module: a render without changed cell values writes no cell styles', async () => {
  const page = await browser.page();
  await moduleWithData(page);
  // the temperatures change: the module renders, the voltage bars stay
  const changed = await page.evaluate(CELL_MUTATIONS(`(m) => m.setTemperature(${JSON.stringify(Array(12).fill(25))})`));
  assert.deepEqual(changed, []);
  await page.close();
});

test('module: only the cells whose values changed are written', async () => {
  const page = await browser.page();
  await moduleWithData(page);
  const v = cells(32, 3300);
  v[3] += 20;
  const b = Array(32).fill(0);
  b[7] = 1;
  const changed = await page.evaluate(CELL_MUTATIONS(`(m) => { m.setVoltage(${JSON.stringify(v)}); m.setCellBallancing(${JSON.stringify(b)}); }`));
  assert.deepEqual(changed, [3, 7]);
  const state = await page.evaluate(() => {
    const c = [...window.m.shadowRoot.querySelectorAll('.cell')];
    return { bal: c.map((x) => x.classList.contains('balancing')).indexOf(true), cap: c[7].querySelector('.bluecap') !== null, h3: c[3].querySelector('.bar.cur').style.height, h4: c[4].querySelector('.bar.cur').style.height };
  });
  assert.equal(state.bal, 7);
  assert.equal(state.cap, true);
  assert.notEqual(state.h3, state.h4);
  await page.close();
});
