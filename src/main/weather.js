// The forecast for the HUD: now, and the next five days, from Open-Meteo (free, no key).
// Fetched every 15 minutes; a failed fetch keeps the last forecast on screen.
const { EventEmitter } = require('events');
const { log } = require('./util');

const EVERY = 15 * 60 * 1000;

/** WMO weather code → one of the HUD's icons. */
function sky(code, day = true) {
  if (code === 0 || code === 1) return day ? 'sun' : 'moon';
  if (code === 2) return day ? 'partly' : 'partly-night';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  return 'cloud';
}

function url(cfg) {
  const q = new URLSearchParams({
    latitude: cfg.weatherLat, longitude: cfg.weatherLon, timezone: 'auto', forecast_days: '6',
    current: 'temperature_2m,weather_code,is_day',
    hourly: 'precipitation_probability',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** Open-Meteo's answer → what the HUD shows. Days are named in the locale ('fr-CA': lun., mar.). */
function shape(j, { place = '', locale = 'fr-CA' } = {}) {
  const c = j.current || {}, d = j.daily || {}, h = j.hourly || {};
  // The chance of rain or snow now: the hourly value for the current hour, else today's maximum.
  const hour = String(c.time || '').slice(0, 13);
  const i = (h.time || []).findIndex((t) => String(t).slice(0, 13) === hour);
  const chance = i >= 0 ? h.precipitation_probability[i] : (d.precipitation_probability_max || [])[0];
  const name = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { weekday: 'short' });
  const days = (d.time || []).slice(1, 6).map((t, k) => ({
    day: name(t), icon: sky(d.weather_code[k + 1]),
    hi: Math.round(d.temperature_2m_max[k + 1]), lo: Math.round(d.temperature_2m_min[k + 1]),
    chance: d.precipitation_probability_max?.[k + 1] ?? null,
  }));
  return {
    place, temp: Math.round(c.temperature_2m), icon: sky(c.weather_code, c.is_day !== 0),
    chance: chance ?? null, snow: sky(c.weather_code) === 'snow', days, at: Date.now(),
  };
}

class Weather extends EventEmitter {
  constructor(cfg, locale) { super(); this.cfg = cfg; this.locale = locale; this.last = null; this.timer = null; }

  start() {
    if (!this.cfg.weather) return;
    this.fetch();
    this.timer = setInterval(() => this.fetch(), EVERY);
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  async fetch() {
    try {
      const r = await fetch(url(this.cfg), { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.last = shape(await r.json(), { place: this.cfg.weatherPlace, locale: this.locale });
      this.emit('update', this.last);
    } catch (e) {
      log(`weather: ${e.message}`);
    }
  }
}

module.exports = { Weather, sky, shape, url };
