"""Export registry and states for the card tests (run inside the tests of byd_battery_box)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

from . import fake_byd
from .test_compat import FIXTURE, LEGACY_ENTRY_DATA, _setup_and_poll
from .test_devices import FIXTURES, _setup_dump

OUT = Path("../byd_battery_box_visualization/test/fixtures")
SERIAL_RE = re.compile(r"P030[A-Z0-9]{15}")
REDACTED = "P030XXXXXXXXXXXXXXX"


def _export(hass: HomeAssistant, entry: MockConfigEntry, name: str, note: str) -> None:
    entities = []
    states: dict[str, Any] = {}
    for e in sorted(er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id), key=lambda e: e.entity_id):
        entities.append(
            {
                "config_entry_id": e.config_entry_id,
                "device_id": e.device_id,
                "disabled_by": e.disabled_by,
                "entity_id": e.entity_id,
                "has_entity_name": e.has_entity_name,
                "platform": e.platform,
                "translation_key": e.translation_key,
                "unique_id": e.unique_id,
            }
        )
        state = hass.states.get(e.entity_id)
        if state is not None and e.entity_id.startswith("sensor."):
            states[e.entity_id] = {"state": state.state, "attributes": dict(state.attributes)}
    devices = [{"id": d.id, "name": d.name, "model": d.model} for d in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id)]
    text = json.dumps({"note": note, "entities": entities, "devices": devices, "states": states}, indent=1, default=str)
    text = SERIAL_RE.sub(REDACTED, text).replace(fake_byd.SERIAL, REDACTED)
    (OUT / f"{name}.json").write_text(text + "\n")


@pytest.mark.parametrize(("dump", "language"), [("hvs_1x5", "en"), ("hvs_1x5", "de"), ("hvm_1x8", "en"), ("simulated_hvm_2x4", "de")])
async def test_new_entry(hass: HomeAssistant, dump: str, language: str) -> None:
    await hass.config.async_update(language=language)
    entry, _ = await _setup_dump(hass, json.loads((FIXTURES / f"{dump}.json").read_text()))
    _export(hass, entry, f"new_{dump}_{language}", f"New entry of 0.2.0/0.3.0 ({dump}), language {language}")


async def test_migrated_0_1(hass: HomeAssistant) -> None:
    expected = json.loads(FIXTURE.read_text())
    entry = MockConfigEntry(domain="byd_battery_box", data=LEGACY_ENTRY_DATA, version=1)
    entry.add_to_hass(hass)
    ent_reg = er.async_get(hass)
    dev_reg = dr.async_get(hass)
    for unique_id, entity_id in expected["entities"].items():
        domain, object_id = entity_id.split(".")
        ent_reg.async_get_or_create(domain, "byd_battery_box", unique_id, suggested_object_id=object_id, config_entry=entry)
    for device in expected["devices"]:
        identifier = device.split("|")[1]
        name = "Battery Management Unit" if identifier.endswith("_bmu") else f"Battery Management System {identifier[-1]}"
        dev_reg.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("byd_battery_box", identifier)}, name=name)
    await _setup_and_poll(hass, entry)
    _export(hass, entry, "migrated_0_1_hvm_2x4", "Entry of 0.1.34 migrated by 0.3.0 (simulated HVM 2x4)")
