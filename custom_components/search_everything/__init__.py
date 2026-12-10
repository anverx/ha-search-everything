"""Search Everything for HA.

Serves one frontend module that adds a search box to the top bar of every page, a hidden /search
page and a keyboard shortcut. All searching happens in the browser, through each user's own
logged-in connection: this integration only serves code and two settings.
"""

from __future__ import annotations

from pathlib import Path

import voluptuous as vol

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import DEFAULTS, DOMAIN, PANEL_URL, SCRIPT, STATIC_URL

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the static files and the settings websocket command (once)."""
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "frontend"), cache_headers=False)]
    )
    websocket_api.async_register_command(hass, ws_config)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Load the module on every page and register the hidden /search page."""
    version = (await async_get_integration(hass, DOMAIN)).version
    url = f"{STATIC_URL}/{SCRIPT}?v={version}"
    hass.data[DOMAIN] = url
    frontend.add_extra_js_url(hass, url)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL,
        webcomponent_name="search-everything-panel",
        module_url=url,
        sidebar_title=None,  # not in the sidebar: reached via the top-bar box and the shortcut
        require_admin=False,
    )
    entry.async_on_unload(entry.add_update_listener(_reload))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the page and the module."""
    frontend.async_remove_panel(hass, PANEL_URL)
    if url := hass.data.pop(DOMAIN, None):
        frontend.remove_extra_js_url(hass, url)
    return True


async def _reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


@websocket_api.websocket_command({vol.Required("type"): "search_everything/config"})
@callback
def ws_config(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The options the frontend needs (top-bar box on/off, shortcut key)."""
    entries = hass.config_entries.async_entries(DOMAIN)
    options = {**DEFAULTS, **(entries[0].options if entries else {})}
    connection.send_result(msg["id"], options)
