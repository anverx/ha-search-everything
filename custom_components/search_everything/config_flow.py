"""Config flow for Search Everything for HA: one instance, two options."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback

from .const import CONF_SHORTCUT, CONF_TOP_BAR, DEFAULTS, DOMAIN


class SearchEverythingConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add the integration (nothing to configure up front)."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if user_input is not None:
            return self.async_create_entry(title="Search Everything", data={})
        return self.async_show_form(step_id="user")

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return SearchEverythingOptionsFlow()


class SearchEverythingOptionsFlow(OptionsFlow):
    """Top-bar box on/off and the shortcut key."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        current = {**DEFAULTS, **self.config_entry.options}
        schema = vol.Schema(
            {
                vol.Required(CONF_TOP_BAR, default=current[CONF_TOP_BAR]): bool,
                vol.Optional(CONF_SHORTCUT, default=current[CONF_SHORTCUT]): vol.All(str, vol.Length(max=1)),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
