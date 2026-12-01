// The HUD forecast: Open-Meteo's answer shaped for the left column, days named in French.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { sky, shape, url } = require('../../src/main/weather');
const C = require('../../src/main/config');

test('weather codes map to the HUD icons, with night variants', () => {
  assert.equal(sky(0), 'sun'); assert.equal(sky(0, false), 'moon');
  assert.equal(sky(2, false), 'partly-night'); assert.equal(sky(3), 'cloud'); assert.equal(sky(45), 'fog');
  assert.equal(sky(61), 'rain'); assert.equal(sky(81), 'rain'); assert.equal(sky(73), 'snow'); assert.equal(sky(86), 'snow'); assert.equal(sky(95), 'storm');
});

test('Montréal by default, every field the widget needs', () => {
  const u = new URL(url(C.DEFAULTS));
  assert.equal(u.searchParams.get('latitude'), '45.5088');
  assert.equal(u.searchParams.get('longitude'), '-73.5878');
  assert.equal(u.searchParams.get('timezone'), 'auto');
  assert.match(u.searchParams.get('daily'), /weather_code.*temperature_2m_max.*temperature_2m_min.*precipitation_probability_max/);
});

test('now, the chance of rain this hour, and five days named in French', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  const w = shape({
    current: { time: '2026-12-01T18:45', temperature_2m: -3.6, weather_code: 73, is_day: 0 },
    hourly: { time: ['2026-12-01T17:00', '2026-12-01T18:00'], precipitation_probability: [40, 65] },
    daily: { time: days, weather_code: [73, 0, 3, 61, 2, 71], temperature_2m_max: [-1, 2.4, 0, 3, -2, -4], temperature_2m_min: [-8, -5, -6.5, -1, -9, -12], precipitation_probability_max: [80, 5, 20, 70, 10, 60] },
  }, { place: 'Montréal', locale: 'fr-CA' });
  assert.equal(w.temp, -4); assert.equal(w.icon, 'snow'); assert.equal(w.chance, 65); assert.equal(w.snow, true);
  assert.deepEqual(w.days.map((d) => d.day), ['mer.', 'jeu.', 'ven.', 'sam.', 'dim.']);
  assert.deepEqual(w.days[0], { day: 'mer.', icon: 'sun', hi: 2, lo: -5, chance: 5 });
  assert.equal(w.days.length, 5);
});
