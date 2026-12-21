// Tests of ha/entity-resolver.js with the entity registry and states of real
// installations of the byd_battery_box integration (test/fixtures, created by
// the integration's own test suite: see test/fixtures/README.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BMS_KEYS, BMU_KEYS, entityIds, parseUniqueId, resolveEntities, resolveFromRegistry, resolveFromStates, towerIds,
} from '../ha/entity-resolver.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const SERIAL = 'P030XXXXXXXXXXXXXXX';

// The entity ID of a unique_id key, e.g. key('bms1_avg_c_v')
const byKey = (fx, key) => fx.entities.find((e) => e.unique_id.replace(`bydb_${SERIAL}_`, 'bydb_') === `bydb_${key}`)?.entity_id;

// Expected mapping: every field of BMU and towers that exists in the states
function expected(fx, towers) {
  const bmu = {};
  for (const [field, key] of Object.entries(BMU_KEYS)) {
    const id = byKey(fx, key);
    if (id && id in fx.states) bmu[field] = id;
  }
  const t = {};
  for (const n of towers) {
    t[n] = {};
    for (const [field, key] of Object.entries(BMS_KEYS)) {
      const id = byKey(fx, `bms${n}_${key}`);
      if (id && id in fx.states) t[n][field] = id;
    }
  }
  return { bmu, towers: t };
}
const actual = (box) => ({ bmu: box.bmu, towers: Object.fromEntries([...box.towers].map(([n, t]) => [n, t])) });

// 0.1.x before the migration of 0.3.0: unique_ids without the serial number
const unmigrated = (fx) => ({
  ...fx,
  entities: fx.entities.map((e) => ({ ...e, unique_id: e.unique_id.replace(`bydb_${SERIAL}_`, 'bydb_') })),
});

const SCENARIOS = [
  // name, fixture, towers, found by English entity IDs without the registry
  ['0.1.x migrated by 0.3.0 (legacy entity IDs)', 'migrated_0_1_hvm_2x4', [1, 2], true],
  ['0.2.0/0.3.0 new entry, English, HVS 1x5', 'new_hvs_1x5_en', [1], true],
  ['0.2.0/0.3.0 new entry, English, HVM 1x8', 'new_hvm_1x8_en', [1], true],
  ['0.2.0/0.3.0 new entry, German, HVS 1x5', 'new_hvs_1x5_de', [1], false],
  ['0.2.0/0.3.0 new entry, German, HVM 2x4', 'new_simulated_hvm_2x4_de', [1, 2], false],
];

for (const [name, file, towers, byStates] of SCENARIOS) {
  test(`registry: ${name}`, () => {
    const fx = load(file);
    const box = resolveEntities(fx.entities, fx.states);
    assert.equal(box.source, 'registry');
    assert.deepEqual(towerIds(box), towers);
    assert.deepEqual(actual(box), expected(fx, towers));
    // every field the card uses is found (versionA is disabled by default on new entries)
    for (const f of Object.keys(BMU_KEYS)) if (f !== 'versionA') assert.ok(box.bmu[f], f);
    for (const n of towers) assert.deepEqual(Object.keys(box.towers.get(n)).sort(), Object.keys(BMS_KEYS).sort());
    for (const id of entityIds(box)) assert.ok(id in fx.states, id);
  });

  test(`no registry: ${name}`, () => {
    const fx = load(file);
    for (const entities of [null, []]) {
      const box = resolveEntities(entities, fx.states);
      if (!byStates) {
        assert.equal(box, null); // translated entity IDs: only the registry finds them
        continue;
      }
      assert.equal(box.source, 'states');
      assert.deepEqual(towerIds(box), towers);
      assert.deepEqual(actual(box), expected(fx, towers));
    }
  });
}

test('registry: 0.1.x before the migration (unique_ids without serial number)', () => {
  const fx = unmigrated(load('migrated_0_1_hvm_2x4'));
  const box = resolveFromRegistry(fx.entities, fx.states);
  assert.deepEqual(towerIds(box), [1, 2]);
  assert.equal(box.bmu.power, 'sensor.bmu_power');
  assert.equal(box.bmu.bmsVersion, 'sensor.bms_version');
  assert.equal(box.towers.get(2).voltage, 'sensor.bms_2_cells_average_voltage');
  assert.equal(box.towers.get(2).balancing, 'sensor.bms_2_cells_balancing');
  assert.deepEqual(actual(box), expected(fx, [1, 2]));
});

test('registry: renamed entity IDs are found by their unique_id', () => {
  const fx = load('new_hvs_1x5_de');
  const id = byKey(fx, 'bms1_avg_c_v');
  const entities = fx.entities.map((e) => (e.entity_id === id ? { ...e, entity_id: 'sensor.my_tower' } : e));
  const states = { ...fx.states, 'sensor.my_tower': fx.states[id] };
  delete states[id];
  assert.equal(resolveFromRegistry(entities, states).towers.get(1).voltage, 'sensor.my_tower');
});

test('registry: disabled entities and other integrations are ignored', () => {
  const fx = load('new_hvs_1x5_en');
  const power = byKey(fx, 'power');
  const entities = [
    { platform: 'other', entity_id: 'sensor.aaa_power', unique_id: `bydb_${SERIAL}_power`, config_entry_id: 'x' },
    ...fx.entities.map((e) => (e.entity_id === power ? { ...e, disabled_by: 'user' } : e)),
  ];
  const box = resolveFromRegistry(entities, fx.states);
  assert.equal(box.bmu.power, undefined);
  assert.equal(box.bmu.version, byKey(fx, 'bmu_v'));
});

test('registry: several boxes, the first one with towers in the states is used', () => {
  const a = load('new_hvs_1x5_en');
  const b = load('migrated_0_1_hvm_2x4');
  const entities = [...b.entities, ...a.entities];
  const states = { ...a.states, ...b.states };
  assert.equal(resolveFromRegistry(entities, states).towers.get(1).voltage, 'sensor.bms_1_cells_average_voltage');
  // the first box is not loaded (no states): the second one is shown
  const onlyA = { ...a.states };
  assert.deepEqual(towerIds(resolveFromRegistry(entities, onlyA)), [1]);
  assert.equal(resolveFromRegistry(entities, onlyA).towers.get(1).voltage, byKey(a, 'bms1_avg_c_v'));
});

test('registry: entities without states yet (startup) are not a box', () => {
  const fx = load('new_hvs_1x5_de');
  assert.equal(resolveFromRegistry(fx.entities, {}), null);
  assert.equal(resolveEntities(fx.entities, {}), null);
});

test('states: other entities with similar names are no box', () => {
  const states = {
    'sensor.bms_power': { state: '1' },
    'sensor.house_bmu_power': { state: '1' },
    'sensor.bms_1_cells_average_voltage_2': { state: '1' },
    'binary_sensor.bms_1_cells_average_voltage': { state: '1' },
  };
  assert.equal(resolveFromStates(states), null);
  assert.equal(resolveFromStates(undefined), null);
});

test('states: towers are limited to three and sorted', () => {
  const states = Object.fromEntries([4, 2, 1, 3].map((n) => [`sensor.bms_${n}_cells_average_voltage`, { state: '3300' }]));
  assert.deepEqual(towerIds(resolveFromStates(states)), [1, 2, 3]);
});

test('parseUniqueId', () => {
  const cases = [
    ['bydb_power', { field: 'power', tower: 0 }],
    [`bydb_${SERIAL}_power`, { field: 'power', tower: 0 }],
    ['bydb_bmu_v_A', { field: 'versionA', tower: 0 }],
    [`bydb_${SERIAL}_bmu_v_A`, { field: 'versionA', tower: 0 }],
    ['bydb_bms_v', { field: 'bmsVersion', tower: 0 }],
    ['bydb_bms12_avg_c_v', { field: 'voltage', tower: 12 }],
    [`bydb_E0P3ABC123_bms3_soc`, { field: 'soc', tower: 3 }],
    // keys of the integration the card does not use, also when their end looks like one
    ['bydb_soc', null],
    ['bydb_bms1_max_c_v', null],
    ['bydb_param_t_v', null],
    ['bydb_min_cell_v', null],
    ['bydb_bat_power', null],
    [`bydb_${SERIAL}_bms1_delta_c_v`, null],
    ['other_power', null],
    [undefined, null],
  ];
  for (const [id, want] of cases) assert.deepEqual(parseUniqueId(id), want, String(id));
});
