// Finds the sensors of the byd_battery_box integration used by the card.
//
// Entity IDs differ between releases and languages of the integration:
//   0.1.x (and entries migrated from it): sensor.bms_1_cells_average_voltage
//   0.2.0+ new entries: sensor.byd_battery_box_battery_management_system_1_cells_average_voltage
//                       (built from the device and entity name, translated to the
//                       system language, plus the title of the entry)
// The unique_id of the entity registry is stable across all of them:
//   0.1.x: bydb_<key>, 0.2.0+: bydb_<serial>_<key>, tower keys bms<n>_<key>.
// So entities are found by platform and unique_id first; without the registry
// (card preview, no access) by the known English entity IDs.

const PLATFORM = 'byd_battery_box';

// card field -> key in the unique_id (BMU)
export const BMU_KEYS = {
  power: 'power',
  version: 'bmu_v',
  versionA: 'bmu_v_A',
  capacity: 'capacity',
  cellMaxV: 'max_cell_v',
  bmsVersion: 'bms_v',
};

// card field -> key in the unique_id (tower n: bms<n>_<key>)
export const BMS_KEYS = {
  voltage: 'avg_c_v',
  histMax: 'max_history_cell_voltage',
  histMin: 'min_history_cell_voltage',
  balancing: 'balancing_qty',
  temps: 'avg_c_t',
  soc: 'soc',
  soh: 'soh',
  charge: 'charge_lfte',
  discharge: 'discharge_lfte',
  efficiency: 'efficiency',
};

// English entity names (object id parts) for the fallback without registry
const BMU_LEGACY_IDS = {
  power: 'bmu_power',
  version: 'bmu_version',
  versionA: 'bmu_version_a',
  capacity: 'total_capacity',
  cellMaxV: 'bmu_cell_voltage_max',
  bmsVersion: 'bms_version',
};
const BMU_NAMES = {
  power: 'power',
  version: 'bmu_version',
  versionA: 'bmu_version_a',
  capacity: 'total_capacity',
  cellMaxV: 'cell_voltage_max',
  bmsVersion: 'bms_version',
};
const BMS_NAMES = {
  voltage: 'cells_average_voltage',
  histMax: 'max_history_cell_voltage',
  histMin: 'min_history_cell_voltage',
  balancing: 'cells_balancing',
  temps: 'cells_average_temperature',
  soc: 'state_of_charge',
  soh: 'state_of_health',
  charge: 'charge_total_energy',
  discharge: 'discharge_total_energy',
  efficiency: 'efficiency',
};

export const MAX_TOWERS = 3;

const BMU_BY_KEY = new Map(Object.entries(BMU_KEYS).map(([field, key]) => [key, field]));
const BMS_BY_KEY = new Map(Object.entries(BMS_KEYS).map(([field, key]) => [key, field]));
const BMS_KEY_RE = /^bms(\d+)_(.+)$/;
const SERIAL_PREFIX_RE = /^[A-Z0-9]{6,}_/;

/**
 * Parse the unique_id of a byd_battery_box entity into its card field.
 * Returns {field, tower} (tower 0 = BMU) or null for entities the card does not use.
 */
export function parseUniqueId(uniqueId) {
  if (typeof uniqueId !== 'string' || !uniqueId.startsWith('bydb_')) return null;
  const rest = uniqueId.slice(5);
  // 0.2.0+: bydb_<serial>_<key>, the serial in capitals and digits;
  // 0.1.x: bydb_<key>, keys in lower case
  const serial = SERIAL_PREFIX_RE.exec(rest);
  const key = serial ? rest.slice(serial[0].length) : rest;
  const bms = BMS_KEY_RE.exec(key);
  if (bms) {
    const field = BMS_BY_KEY.get(bms[2]);
    return field ? { field, tower: Number(bms[1]) } : null;
  }
  const field = BMU_BY_KEY.get(key);
  return field ? { field, tower: 0 } : null;
}

function emptyBox(source, entryId) {
  return { source, entryId, bmu: {}, towers: new Map() };
}

function setField(box, tower, field, entityId) {
  if (tower === 0) {
    if (!box.bmu[field]) box.bmu[field] = entityId;
    return;
  }
  if (!box.towers.has(tower)) box.towers.set(tower, {});
  const t = box.towers.get(tower);
  if (!t[field]) t[field] = entityId;
}

// A box is shown when at least one tower has its cell voltages in the states
function hasTowers(box, states) {
  for (const t of box.towers.values()) if (t.voltage && (!states || t.voltage in states)) return true;
  return false;
}

/**
 * Find the entities of one box (config entry) in the entity registry.
 * With several boxes the first one with tower data is used.
 */
export function resolveFromRegistry(entities, states) {
  if (!Array.isArray(entities)) return null;
  const boxes = new Map();
  for (const e of entities) {
    if (!e || e.platform !== PLATFORM || !e.entity_id?.startsWith('sensor.')) continue;
    if (e.disabled_by) continue;
    const parsed = parseUniqueId(e.unique_id);
    if (!parsed) continue;
    const id = e.config_entry_id || '';
    if (!boxes.has(id)) boxes.set(id, emptyBox('registry', id));
    setField(boxes.get(id), parsed.tower, parsed.field, e.entity_id);
  }
  for (const box of boxes.values()) if (hasTowers(box, states)) return box;
  return null;
}

/**
 * Find the entities by their English entity IDs (0.1.x, and 0.2.0+ with an
 * English system language), for use without the entity registry.
 */
export function resolveFromStates(states) {
  if (!states) return null;
  const box = emptyBox('states', '');
  const ids = Object.keys(states).filter((id) => id.startsWith('sensor.')).sort();
  for (const [field, legacy] of Object.entries(BMU_LEGACY_IDS)) {
    if (`sensor.${legacy}` in states) setField(box, 0, field, `sensor.${legacy}`);
  }
  // new scheme: <entry title>_battery_management_unit_<name>, shortest id first
  for (const [field, name] of Object.entries(BMU_NAMES)) {
    if (box.bmu[field]) continue;
    const suffix = `battery_management_unit_${name}`;
    const id = ids.filter((k) => k === `sensor.${suffix}` || k.endsWith(`_${suffix}`)).sort((a, b) => a.length - b.length)[0];
    if (id) setField(box, 0, field, id);
  }
  const towerRe = /^sensor\.(?:bms_(\d+)|(?:.*_)?battery_management_system_(\d+))_cells_average_voltage$/;
  const towerIds = new Set();
  for (const id of ids) {
    const m = towerRe.exec(id);
    if (m) towerIds.add(Number(m[1] || m[2]));
  }
  for (const n of towerIds) {
    for (const [field, name] of Object.entries(BMS_NAMES)) {
      const legacy = `sensor.bms_${n}_${name}`;
      if (legacy in states) {
        setField(box, n, field, legacy);
        continue;
      }
      const suffix = `battery_management_system_${n}_${name}`;
      const id = ids.filter((k) => k === `sensor.${suffix}` || k.endsWith(`_${suffix}`)).sort((a, b) => a.length - b.length)[0];
      if (id) setField(box, n, field, id);
    }
  }
  return hasTowers(box, states) ? box : null;
}

/** Registry first, then entity IDs; null when no box is found. */
export function resolveEntities(entities, states) {
  return resolveFromRegistry(entities, states) || resolveFromStates(states);
}

/** Tower numbers with data, ascending, at most MAX_TOWERS. */
export function towerIds(box) {
  if (!box) return [];
  return [...box.towers.entries()]
    .filter(([, t]) => t.voltage)
    .map(([n]) => n)
    .sort((a, b) => a - b)
    .slice(0, MAX_TOWERS);
}

/** All entity IDs of a box, to detect relevant state changes. */
export function entityIds(box) {
  if (!box) return [];
  const ids = Object.values(box.bmu);
  for (const t of box.towers.values()) ids.push(...Object.values(t));
  return ids;
}
