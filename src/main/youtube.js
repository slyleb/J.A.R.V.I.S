// YouTube plays in sl's own Google Chrome, in a small window of its own, so his
// YouTube Premium sign-in applies (Google refuses sign-in inside JARVIS's
// built-in browser). JARVIS drives that one window through AppleScript; volume
// and search need Chrome's View > Developer > Allow JavaScript from Apple Events.
//
// events: 'change' (playing, title)
const EventEmitter = require('events');
const { screen } = require('electron');
const { execFile } = require('child_process');
const { log } = require('./util');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Remembers the window across JARVIS restarts, so a new mix reuses it instead of playing beside it.
const WIN_FILE = path.join(os.homedir(), '.jarvis', 'youtube-window.json');

const q = (s) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(s);
const PRESETS = [
  { id: 'lofigirl', name: 'Lofi Girl', note: '24/7 lofi hip-hop live', url: 'https://www.youtube.com/@LofiGirl/live' },
  { id: 'cafebgm', name: 'Cafe Music BGM', note: 'jazz & bossa café live', url: 'https://www.youtube.com/@CafeMusicBGMchannel/live' },
  { id: 'chillhop', name: 'Chillhop Radio', note: 'jazzy beats live', url: 'https://www.youtube.com/@ChillhopMusic/live' },
  { id: 'q-officejazz', name: 'Office jazz', note: 'search · instrumental', url: q('relaxing office jazz instrumental live') },
  { id: 'q-piano', name: 'Calm piano', note: 'search · instrumental', url: q('calm piano instrumental live') },
  { id: 'q-ambient', name: 'Coffee shop ambience', note: 'search · ambience', url: q('coffee shop ambience jazz live') },
];

// sl's private "music" playlist: the long noir-jazz / trip-hop mixes with 70s
// poster covers, plus two deep-house mixes sl kept. Each plays inside the playlist, so YouTube goes on to the next.
const LIST = 'PLOIKGlagEnGA';
const MIXES = [
  ['OVumTCIuGpo', 'Cigarette Weather', 'Artists Utopia'], ['pGuvWU_1j-o', 'Silver Static Blue', 'Jazz Haze'],
  ['TPPfSircQZU', 'Hollow Motel', 'Jazz Haze'], ['MfzVydaHYEU', 'Gold Dust Tempo', 'Enjoy Jazz'],
  ['R8kQ6J9o9KE', 'Midnight Rendezvous', 'Jazz Vinyl Club'], ['rGN77YOxAcU', 'Static Lullaby', 'Jazz Haze'],
  ['D_bQKBNu5fI', 'Bassline Confession', 'guna jazz'], ['DGVMFkQ5dvU', 'Bass Ritual', 'gguan musci'],
  ['UEffVJY5klI', 'Slow Motel Reverie', 'Jazz Haze'], ['0RpQrWtXPTk', 'Cobalt Dreams', 'Artists Utopia'],
  ['ghqbzUhjruw', 'Slow Glass Fever', 'Artists Utopia'], ['tGOl6cf2p0s', 'Toward Nothing in Particular', 'gguan musci'],
  ['pIrMttTy1-A', 'Smoke & Velvet', 'Jazz Dark Trip-Hop Cinematic'], ['2mC-ID5Cffo', 'Noir Siren', 'gguan musci'],
  ['bQkAKC_FkP0', 'Smoke & Vinyl', 'Dark City Jazz'], ['D_VXkxzk6lM', 'Morrow Vol 20', 'Morrow'],
  ['FcghOxkPIsA', 'Neon Nights', 'mayi jazz'], ['TQqgNJAUHdU', 'The Blue Note Sessions', 'BeatHouse'],
  ['McdUEmDZgNw', 'Neon Empress', 'guna jazz'], ['cumVH-9RVZk', 'City Nocturne', 'andrew sherman'],
  ['xqBmNTlHpWk', 'Deep Avenue', 'Nocturne Beat'], ['u-TsYLxeRLc', 'As the World Fades Out', 'gguan musci'],
  ['EpLAhiCApvM', 'Shadow Dream', 'gguan musci'], ['G-VGQ3g43mc', 'Deep Minimal 2026', 'VANTA VOID'],
  ['hJWkk1JwDyc', 'Amber Haze', 'Enjoy Jazz'],
  ['9DfUS5g6XO0', 'Toxic Frequency', 'gguan musci'], ['VWX-L5IAihY', 'Tremolo Afterglow', 'Enjoy Jazz'],
  ['EOtzIAv_o_M', 'Smoke & Jazz', 'VELVET STATIC'], ['o5LQCjLQOGA', 'After Dark · Hypnotic Deep House', 'DREAM SOUNDS'], ['F2zON9ZfuQg', 'Cruel Supremacy', 'gguan musci'],
  ['VUHVvSTo4Sk', 'Shadow Pulse', 'gguan musci'], ['fLrYUJCRaws', 'Lowlight Confession', 'Enjoy Jazz'],
].map(([v, name, note]) => ({
  id: 'mix-' + v, name, note, group: '70s noir mixes',
  url: `https://www.youtube.com/watch?v=${v}&list=${LIST}`, thumb: `https://i.ytimg.com/vi/${v}/mqdefault.jpg`,
}));

// Keeps the chosen volume applied to any <video> YouTube creates later.
const KEEP_JS = "if(!window.__jvTimer){window.__jvTimer=setInterval(()=>{document.querySelectorAll('video').forEach(e=>{if(window.__jv!==undefined&&Math.abs(e.volume-window.__jv)>0.01)e.volume=window.__jv;})},1000)}";
// Search page: open the first real video result.
const FIRST_RESULT_JS = "(function(){let n=0;const t=setInterval(()=>{const a=[...document.querySelectorAll('a#video-title, a#video-title-link, ytd-video-renderer a#thumbnail')].find(x=>x.href&&x.href.includes('/watch'));if(a){clearInterval(t);location.href=a.href;}if(++n>40)clearInterval(t);},250);})();";

/** Runs AppleScript with arguments; resolves the output, or null on error (the message goes to `err`). */
function osa(src, args = [], err) {
  return new Promise((resolve) => {
    execFile('osascript', ['-e', src, ...args.map(String)], { timeout: 15000 }, (e, out) => {
      if (e) { const m = String(e.message).split('\n').filter(Boolean).pop() || ''; if (err) err(m); resolve(null); return; }
      resolve(String(out).trim());
    });
  });
}
const OPEN = `on run argv
  tell application "Google Chrome"
    set w to make new window
    set bounds of w to {(item 2 of argv) as integer, (item 3 of argv) as integer, (item 4 of argv) as integer, (item 5 of argv) as integer}
    set URL of active tab of w to item 1 of argv
    set index of w to 1
    activate
    return ((id of w) as text) & " " & ((id of active tab of w) as text)
  end tell
end run`;
const GO = `on run argv
  tell application "Google Chrome"
    set w to window id ((item 2 of argv) as integer)
    set URL of tab id ((item 3 of argv) as integer) of w to item 1 of argv
    set minimized of w to false
    set index of w to 1
    activate
  end tell
end run`;
const URL_OF = `on run argv
  tell application "Google Chrome" to return URL of tab id ((item 2 of argv) as integer) of window id ((item 1 of argv) as integer)
end run`;
const TITLE_OF = `on run argv
  tell application "Google Chrome" to return title of tab id ((item 2 of argv) as integer) of window id ((item 1 of argv) as integer)
end run`;
const RUN_JS = `on run argv
  tell application "Google Chrome" to return execute tab id ((item 3 of argv) as integer) of window id ((item 2 of argv) as integer) javascript (item 1 of argv)
end run`;
const CLOSE = `on run argv
  tell application "Google Chrome" to if exists window id ((item 1 of argv) as integer) then close window id ((item 1 of argv) as integer)
end run`;
const MINI = `on run argv
  tell application "Google Chrome"
    set w to window id ((item 1 of argv) as integer)
    set minimized of w to not (minimized of w)
  end tell
end run`;

class YouTube extends EventEmitter {
  constructor(volume) {
    super();
    this.win = null;   // { w, t }: the Chrome window and tab JARVIS plays in
    try { this.win = JSON.parse(fs.readFileSync(WIN_FILE, 'utf8')); } catch {}
    this.playing = false;
    this.title = '';
    this.volume = volume;
    this.ducked = 0;   // 0..1, see Music
    this.videoId = '';
    this.timer = null;
    this.jsWarned = false;
  }

  /** Cover of the video playing: the full-size one, and a smaller one every video has. */
  get art() { return this.videoId ? { photo: `https://i.ytimg.com/vi/${this.videoId}/maxresdefault.jpg`, fallback: `https://i.ytimg.com/vi/${this.videoId}/hqdefault.jpg` } : null; }

  static get presets() { return [...PRESETS, ...MIXES]; }

  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this.applyVolume(); }
  duck(f) { f = Number(f); if (f === this.ducked) return; this.ducked = f; this.applyVolume(); }

  playPreset(id) {
    const p = YouTube.presets.find((x) => x.id === id);
    if (!p) return;
    this.title = p.name;
    this.load(p.url, p.url.includes('/results?'));
  }

  playQuery(query) {
    this.title = query;
    this.load(q(query), true);
  }

  async load(url, firstResult) {
    this.videoId = '';
    this.playing = true;
    log(`youtube: ${url} (in Chrome)`);
    this.emit('change', true, this.title);
    const ok = this.win && await osa(GO, [url, this.win.w, this.win.t]) !== null;
    if (!ok) {
      const a = screen.getPrimaryDisplay().workArea;
      const r = await osa(OPEN, [url, a.x + a.width - 560, a.y + a.height - 360, a.x + a.width - 20, a.y + a.height - 20], (m) => log(`youtube: chrome failed: ${m}`));
      if (!r) { this.playing = false; this.emit('change', false, this.title); return; }
      const [w, t] = r.split(' ');
      this.win = { w, t };
      try { fs.writeFileSync(WIN_FILE, JSON.stringify(this.win)); } catch {}
    }
    // The page needs a moment before scripts can reach its <video>.
    setTimeout(() => { if (firstResult) this.js(FIRST_RESULT_JS); this.applyVolume(); }, 2500);
    this.watch();
  }

  /** After a JARVIS restart: if the remembered window still holds a YouTube video, take it back
   *  (player, poster, volume, fade) instead of forgetting it. */
  async resume() {
    if (!this.win || this.playing) return;
    const url = await osa(URL_OF, [this.win.w, this.win.t]);
    if (url === null) { this.win = null; return; }
    let v = null; try { const u = new URL(url); if (/youtube\.com$/.test(u.hostname)) v = u.searchParams.get('v'); } catch {}
    if (!v) return;
    // A video left paused stays forgotten (null = Chrome blocks scripts: assume it plays).
    const paused = await osa(RUN_JS, ["(()=>{const e=document.querySelector('video');return e?String(e.paused):'none'})()", this.win.w, this.win.t]);
    if (paused === 'true' || paused === 'none') return;
    const mix = MIXES.find((x) => x.id === 'mix-' + v);
    const t = mix ? null : await osa(TITLE_OF, [this.win.w, this.win.t]);
    this.title = mix ? mix.name : String(t || 'YouTube').replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '');
    this.videoId = v;
    this.playing = true;
    log(`youtube: resumed ${this.title} (window kept from before the restart)`);
    this.emit('change', true, this.title);
    this.applyVolume();
    this.watch();
  }

  /** Follows the tab: the next video in a playlist, or the window closed by hand. */
  watch() {
    clearInterval(this.timer);
    this.timer = setInterval(async () => {
      if (!this.playing || !this.win) return;
      const url = await osa(URL_OF, [this.win.w, this.win.t]);
      if (url === null) { this.win = null; this.stopped(); return; }
      let v = null; try { v = new URL(url).searchParams.get('v'); } catch {}
      if (v && v !== this.videoId) {
        this.videoId = v;
        const mix = MIXES.find((x) => x.id === 'mix-' + v);
        if (mix) this.title = mix.name;
        this.applyVolume();
        this.emit('change', true, this.title);
      }
    }, 3000);
  }

  stopped() {
    clearInterval(this.timer);
    this.playing = false;
    this.videoId = '';
    this.emit('change', false, this.title);
  }

  stop() {
    if (this.win) osa(CLOSE, [this.win.w]);
    this.win = null;
    this.stopped();
  }
  stopIfPlaying() { if (this.playing) this.stop(); }

  toggleWindow() { if (this.win) osa(MINI, [this.win.w]); }

  js(code) {
    if (!this.win) return;
    osa(RUN_JS, [code, this.win.w, this.win.t], (m) => {
      if (/javascript/i.test(m) && !this.jsWarned) { this.jsWarned = true; log('youtube: Chrome blocks JavaScript from Apple Events; turn on View > Developer > Allow JavaScript from Apple Events'); }
    });
  }

  applyVolume() {
    if (!this.playing) return;
    const v = this.volume * (1 - 0.8 * this.ducked);
    this.js(`window.__jv=${v};document.querySelectorAll('video').forEach(e=>{e.volume=${v}});${KEEP_JS}`);
  }

  destroy() { clearInterval(this.timer); }
}

module.exports = YouTube;
