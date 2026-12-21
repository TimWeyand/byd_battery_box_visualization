# Changelog

## Unreleased
- **Fix**: Entities of the integration are found on new installations of byd_battery_box 0.2.0 and 0.3.0 (entity IDs like `sensor.byd_battery_box_battery_management_system_1_cells_average_voltage`, also in other languages) and after renaming entities: the card looks them up by their unique ID in the entity registry. Installations of 0.1.x keep working unchanged.
- **Fix**: The first update of Home Assistant shows its data: towers and modules are created right away (also for one tower or two modules) and kept when their number grows, instead of being built again a frame later without data. Changing the number of modules keeps the header (SoC, view, unit) and the data.
- **Performance**: A module writes only the cell styles that changed. Before, every render reset and animated all bars of the module (transition off, previous value, next frame new value), also when only the temperatures changed; the bars jumped back and animated again. Load test (2 towers × 5 modules × 32 cells, all cells changing twice a second): style and layout time −24 %.
- **Performance**: Product names come from the devices the frontend has loaded already (`hass.devices`, `hass.entities`); the device registry is fetched only where they are missing.
- **Performance**: The header writes only values that changed and renders only when its information changed; capacity, ETA and product name no longer replace their text on every update, and the width of the header is read only when the capacity changed. The card reads the BMU sensors once per render.
- **Fix**: The demo data (card preview, no entities found) are made once instead of on every update, so the preview no longer flickers.
- **Build**: The version is kept only in `package.json`; the build sets it for the UI version and the CSS URL.
- **Tests**: Automated tests of the entity discovery and the card (`npm test`), run in CI.

## 0.0.6 — Performance, CI/CD & Memory Management
- **Performance**: Major performance improvements for dashboards with many battery modules (8+)
  - Debounced rendering: Max 2 updates/second instead of immediate render on every data change
  - Dirty-flag system: Only renders when data actually changed
  - DOM caching: DOM is built once, then only values are patched (no more innerHTML rebuilds)
  - Value comparison in setters: Prevents unnecessary render cycles
- **Memory Management**: Comprehensive cleanup to prevent memory leaks
  - Added `disconnectedCallback()` to HA-Wrapper with full cleanup (visibility handler, intervals, cached data)
  - Added `disconnectedCallback()` to `battery-stand.js` with CSS-Ready handler cleanup
  - Improved CSS-Ready handler tracking in all components
- **Robustness**: WebSocket Registry validation improvements
  - Validates `hass.callWS` availability before calling
  - Validates API responses are arrays before using
  - Fallback to empty arrays on errors to prevent crashes
  - Improved error logging for debugging
- **Critical Fix**: Fixed race condition causing empty charts on initial page load
  - First render now executes immediately without debounce delay
  - Data arriving during pending initial render cancels and reschedules with new data
- **Visibility Optimization**: Background tabs no longer waste CPU cycles - rendering deferred until tab becomes visible
- **CI/CD**: New GitHub Actions workflow with:
  - HACS validation
  - Automatic version bumping (patch level)
  - Automatic Git tagging
  - GitHub Release creation with bundle artifact
- **Build**: Version is now read from package.json automatically
- **Docs**: Added comprehensive CLAUDE.md for AI assistants and developers
- **README**: Added badges for CI status, release version, HACS, license, and issues

## 0.0.5
- Fix: Header Information could not be toogled

## 0.0.4
- Changing cell optics
- Incremental update rendering: header no longer re-creates its DOM on every update; text, classes, SOC fill and values are patched in place for smoother updates.
- Header now shows per‑tower capacity (sensor.total_capacity divided by number of towers) and, when not idle, an ETA to full/empty based on a 5‑minute average of BMU power.
- HA wrapper computes a rolling 5‑minute power average and passes capacity/ETA to each tower header.
- Test page updated to simulate total capacity and to display per‑tower capacity and ETA based on BMU power.
- New module view "Minimal" - shows temperature value centered in the temperature bar; voltage bar displays a blue gradient when any cell is balancing (horizontal, right→left).
- New module view: "No Data" – renders only the module name at header-like height (for compact dashboards or placeholder state).
- Performance: CSS is now guaranteed to be loaded exactly once by the battery-system component. Child elements (header, tower, module, stand) do not fetch or re-create CSS; they adopt a shared Constructable StyleSheet instance exposed globally. The system dispatches a `byd-css-ready` event once CSS is prepared so children can adopt without polling.
- ETA now hides immediately when the system becomes idle (instantaneous power ≈ 0 W). We use the 5‑minute average only for rate smoothing when charging/discharging; idle detection uses the current power reading.

## 0.0.3 — Responsiveness and UX tweaks
- Header: hide version information automatically when the tower width is below 300px (saves space on narrow cards).
- Layout spacing: reduced vertical spacing by half between header ↔ modules, between modules, and modules ↔ stand.
- Small-width graph fix: when a module is narrower than 256px, cell bars no longer overflow; min-width and gaps shrink and the chart clips overflow.
- Narrow modules (<300px): start thinning bars earlier with a small gap preserved (1px) and reduced axis label size to 10px to prevent overflow around ~270px.
- Extra-narrow modules (<256px): bars no longer disappear due to overflow; cell min-width reduced to 0 and gaps to 0, and Y-axis label font-size reduced for space.
- Faster toggles: mV/°C and Versions now react on pointerdown for snappier interaction (less perceived lag on touch/HA).
- Smoother animations: removed per-update keyframe triggers; height/bottom transitions now animate seamlessly without restarting.

## 0.0.2 — Visualization
- Modern modular card with separate custom elements (components/*), shared CSS (styles/battery.css) and HA wrapper (ha/byd-battery-box-visualization.js).
- Added a standalone test page with mock data (test/index.html).
- Responsive layout for towers and modules.
- SOC bar with color thresholds and charge/discharge animation.
- Voltage/Temperature toggle at tower header.
- Voltage bars per cell with historic min/max shading and balancing highlight.
- Temperature bars per sensor.
- New: Built-in Lovelace GUI editor (no YAML required for common options).
- New: Option show_gray_caps to disable gray caps beyond each cell's historic min/max in voltage view.
- Change: In Temperature mode, cell balancing does not affect the bar color.
- Change: Bottom cap between chart min and cell min is now light green (top cap remains gray).
- Change: Voltage rendering updated: green from cell min to current value, light gray from current to cell max, and white from cell max to chart max (no dark top cap). When balancing, bottom cap turns light blue.
- Fix: GUI editor debounced; no full re-render on each keystroke so focus is preserved while typing.
- Y-axis grid lines now start directly next to the axis labels and do not extend underneath them.
- Build: Added GitHub Action and esbuild-based bundling to produce a single-file plugin at byd-battery-box-visualization.js with CSS inlined. Updated HACS filename and README resource URL accordingly.

## 0.0.1 — Original test release
- Initial release of an early prototype card for BYD Battery Box Visualization.
