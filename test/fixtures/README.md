# Test fixtures

Entity registry (`config/entity_registry/list`, the fields the card uses),
device registry and sensor states of real installations, created by the test
suite of the [byd_battery_box](https://github.com/TimWeyand/byd_battery_box)
integration (release 0.3.0) from its recorded battery data. Serial numbers are
redacted (`P030XXXXXXXXXXXXXXX`); IDs of entries and devices are random.

| File | Installation |
|---|---|
| `migrated_0_1_hvm_2x4.json` | entry of 0.1.34 (entity IDs `sensor.bms_1_…`), migrated by 0.3.0 (simulated HVM, 2 towers × 4 modules) |
| `new_hvs_1x5_en.json` | new entry of 0.2.0/0.3.0, English (HVS 1 × 5, real battery) |
| `new_hvm_1x8_en.json` | new entry of 0.2.0/0.3.0, English (HVM 1 × 8, real battery) |
| `new_hvs_1x5_de.json` | new entry of 0.2.0/0.3.0, German entity IDs (HVS 1 × 5, real battery) |
| `new_simulated_hvm_2x4_de.json` | new entry of 0.2.0/0.3.0, German entity IDs (simulated HVM, 2 towers × 4 modules) |

To create them again, copy `export_fixtures.py` into the `tests/` folder of
the integration as `test_zz_export_fixtures.py`, set `OUT` and run it with
pytest; then delete the copy.
