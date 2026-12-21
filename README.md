# BYD Battery Box Visualization for Home Assistant (Lovelace Card)

[![CI](https://github.com/TimWeyand/byd_battery_box_visualization/actions/workflows/ci.yml/badge.svg)](https://github.com/TimWeyand/byd_battery_box_visualization/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/TimWeyand/byd_battery_box_visualization)](https://github.com/TimWeyand/byd_battery_box_visualization/releases/latest)
[![HACS](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://hacs.xyz/)
[![License](https://img.shields.io/github/license/TimWeyand/byd_battery_box_visualization)](https://github.com/TimWeyand/byd_battery_box_visualization/blob/main/LICENSE)
[![GitHub Issues](https://img.shields.io/github/issues/TimWeyand/byd_battery_box_visualization)](https://github.com/TimWeyand/byd_battery_box_visualization/issues)

BYD HVS & BYD HVM Visualization for HACS [byd_battery_box](https://github.com/TimWeyand/byd_battery_box) (Home Assistant)

Visualize BYD Battery Box modules and cells with current, min/max voltages and temperatures in Home Assistant.

![Preview](./images/preview.png?raw=true&v=0.0.6 "BYD Battery Box Visualization")

## Installation (HACS)

[![Open your Home Assistant instance and open this repository in HACS (Frontend/Lovelace).](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=TimWeyand&repository=byd_battery_box_visualization&category=frontend)

1. In Home Assistant → HACS → Frontend → Three-dots → Custom repositories → Add:
   - Repository: TimWeyand/byd_battery_box_visualization
   - Category: Frontend
2. Install "BYD Battery Box Visualization" from HACS.
3. Add the resource (Settings → Dashboards → Resources):
   - URL: /hacsfiles/byd_battery_box_visualization/byd-battery-box-visualization.js (type: module)

## Add the card (GUI)
Use the Lovelace UI to add the card `custom:byd-battery-box-visualization`. A built-in editor is provided (no YAML needed) to set chart ranges, unit, Y-axis visibility, and whether to show gray caps beyond each cell's historic min/max.

## Example (YAML)
- type: custom:byd-battery-box-visualization
  voltage_min: 3100
  voltage_max: 3500
  temp_min: 10
  temp_max: 45
  show_y_axis: true  # set to false to hide the Y-axis guide and labels
  show_gray_caps: true  # set to false to disable gray caps beyond per-cell historic min/max

Notes:
- The card auto-discovers entities from the `byd_battery_box` integration. There is 1 BMU and up to 3 BMS (towers).
  - Entities are found by their unique ID in the entity registry, so the card works with all releases of the integration (0.1.x, 0.2.0, 0.3.0), whatever language their entity IDs were created in (e.g. `sensor.bms_1_cells_average_voltage` or `sensor.byd_battery_box_battery_management_system_1_cells_average_voltage`), and with renamed entities.
  - Without access to the registry, the English entity IDs are used. With several boxes, the first one is shown. Without any entities of the integration, the card shows demo data.
- Each tower renders a header (SOC bar with charge/discharge animation), modules (2–10) and a stand.
- Header shows per‑tower capacity (from sensor.total_capacity divided by number of towers) and, when not idle, an ETA to full/empty using a 5‑minute moving average of BMU power.
- Voltage view: per-cell bars showing current (green), optional dark gray caps to indicate chart range beyond each cell's historic min/max (disable via show_gray_caps). Balancing cells turn blue.
- Temperature view: shows per-sensor bars; balancing does not change bar color. Toggle between mV/°C in the header.
- Hover or click on any bar to show its value as a tooltip.
- All custom elements are updated incrementally without full DOM re-creation to minimize flicker.
- All custom components are fully responsive and can be tested without Home Assistant (see below).

## Tests
```bash
npm run build
npm install --no-save playwright && npx playwright install chromium
npm test
```
- `test/entity-resolver.test.js`: entity discovery (`ha/entity-resolver.js`) with the registries and states of real installations.
- `test/card.test.js`: the bundled card in Chromium with the same data.
- `test/fixtures/*.json`: entity registry, device registry and states as created by the integration (see `test/fixtures/README.md`).

## Test page / Development
Open `test/index.html` in a browser to see the standalone demo filled with mock data (no Home Assistant required).

Controls on the test page:
- Show Y-axis checkbox: toggles axis labels and full-width guide lines on modules.
- Randomize button: regenerates SOC, SOH, per-cell voltages, historic min/max, balancing, temperatures, and BMU power.

Included mock data (test/mock-data.js):
- 3 towers, each with 5 modules by default
- Per-cell voltages (32 per module), historic min/max derived from the current values
- Per-cell balancing flags
- Per-sensor temperatures (half the number of cells)
- BMU power and versions
- Simulated total capacity (12.8 kWh) with per‑tower capacity display and ETA to full/empty shown in the header