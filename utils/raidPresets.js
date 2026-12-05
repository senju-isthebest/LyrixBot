'use strict';
const PRESETS = Object.freeze({
  relaxed:  Object.freeze({ joinThreshold: 20, windowSeconds: 20, minAccountAgeHours: 0,   action: 'verification_required' }),
  standard: Object.freeze({ joinThreshold: 10, windowSeconds: 10, minAccountAgeHours: 24,  action: 'lockdown' }),
  strict:   Object.freeze({ joinThreshold: 6,  windowSeconds: 10, minAccountAgeHours: 72,  action: 'kick_new' }),
  panic:    Object.freeze({ joinThreshold: 3,  windowSeconds: 15, minAccountAgeHours: 168, action: 'kick_new' }),
});
function getRaidPreset(key) {
  return Object.prototype.hasOwnProperty.call(PRESETS, key) ? PRESETS[key] : null;
}
module.exports = { PRESETS, getRaidPreset };
