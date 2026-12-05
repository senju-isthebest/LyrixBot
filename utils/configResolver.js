const staticConfig = require('./config');
const { getConfigOverride, setConfigOverride, clearConfigOverride, getAllConfigOverrides } = require('./database');

function getConfig(guildId, key) {
  const override = getConfigOverride(guildId, key);
  if (override !== undefined) return override;
  return staticConfig[key];
}

function setConfig(guildId, key, value) {
  const isEmpty = value === '' || value === null || value === undefined || (Array.isArray(value) && value.length === 0);
  if (isEmpty) return clearConfigOverride(guildId, key);
  return setConfigOverride(guildId, key, value);
}

function getEffectiveConfig(guildId, keys) {
  const overrides = getAllConfigOverrides(guildId);
  const result = {};
  for (const key of keys) {
    const isOverridden = overrides[key] !== undefined;
    result[key] = {
      value: isOverridden ? overrides[key] : staticConfig[key],
      isOverridden,
      default: staticConfig[key],
    };
  }
  return result;
}

module.exports = { getConfig, setConfig, getEffectiveConfig };
