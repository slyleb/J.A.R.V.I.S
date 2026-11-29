// YouTube in a small floating "JARVIS · YouTube" window. It is plain
// youtube.com, so YouTube's own player, ads and terms apply. The window can
// be hidden while audio keeps playing.
//
// events: 'change' (playing, title)
const EventEmitter = require('events');
const { BrowserWindow, screen } = require('electron');
const { log } = require('./util');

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

class YouTube extends EventEmitter {
  constructor(volume) {
    super();
    this.win = null;
    this.playing = false;
    this.title = '';
    this.volume = volume;
    this.ducked = false;
    this.autoplayFirst = false;
  }

  /** Cover of the video playing: the full-size one, and a smaller one every video has. */
  get art() { return this.videoId ? { photo: `https://i.ytimg.com/vi/${this.videoId}/maxresdefault.jpg`, fallback: `https://i.ytimg.com/vi/${this.videoId}/hqdefault.jpg` } : null; }

  static get presets() { return [...PRESETS, ...MIXES]; }

  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this.applyVolume(); }
  duck(on) { if (on === this.ducked) return; this.ducked = on; this.applyVolume(); }

  playPreset(id) {
    const p = YouTube.presets.find((x) => x.id === id);
    if (!p) return;
    this.autoplayFirst = p.url.includes('/results?');
    this.title = p.name;
    this.videoId = '';
    this.load(p.url);
  }

  playQuery(query) {
    this.autoplayFirst = true;
    this.videoId = '';
    this.title = query;
    this.load(q(query));
  }

  stop() {
    if (this.win && !this.win.isDestroyed()) { this.win.webContents.loadURL('about:blank'); this.win.hide(); }
    this.playing = false;
    this.videoId = '';
    this.emit('change', false, this.title);
  }
  stopIfPlaying() { if (this.playing) this.stop(); }

  toggleWindow() {
    this.ensure();
    this.win.isVisible() ? this.win.hide() : this.win.showInactive();
  }

  ensure() {
    if (this.win && !this.win.isDestroyed()) return;
    const area = screen.getPrimaryDisplay().workArea;
    this.win = new BrowserWindow({
      width: 520, height: 330, x: area.x + area.width - 540, y: area.y + area.height - 350,
      title: 'JARVIS · YouTube', alwaysOnTop: true, show: false, backgroundColor: '#000',
      webPreferences: { partition: 'persist:youtube', contextIsolation: true, sandbox: true, backgroundThrottling: false },
    });
    // Plain Chrome user agent (YouTube serves a reduced site to unknown browsers).
    this.win.webContents.setUserAgent(this.win.webContents.getUserAgent().replace(/ (Electron|JARVIS)\/\S+/g, ''));
    this.win.on('close', (e) => { e.preventDefault(); this.win.hide(); });
    this.win.webContents.setWindowOpenHandler(({ url }) => { this.win.loadURL(url); return { action: 'deny' }; });
    const onPage = () => {
      const wc = this.win.webContents;
      wc.executeJavaScript(KEEP_JS).catch(() => {});
      // The video playing (a mix, or the next one once the playlist moves on): its cover is the player backdrop.
      let v = null; try { v = new URL(wc.getURL()).searchParams.get('v'); } catch {}
      if (v && v !== this.videoId && this.playing) {
        this.videoId = v;
        const mix = MIXES.find((x) => x.id === 'mix-' + v);
        if (mix) this.title = mix.name;
        this.emit('change', true, this.title);
      }
      this.applyVolume();
      if (this.autoplayFirst && wc.getURL().includes('/results')) {
        this.autoplayFirst = false;
        wc.executeJavaScript(FIRST_RESULT_JS).catch(() => {});
      }
    };
    this.win.webContents.on('did-finish-load', onPage);
    this.win.webContents.on('did-navigate-in-page', onPage);
  }

  load(url) {
    this.ensure();
    this.win.loadURL(url);
    this.win.showInactive();
    this.playing = true;
    log(`youtube: ${url}`);
    this.emit('change', true, this.title);
  }

  applyVolume() {
    if (!this.win || this.win.isDestroyed()) return;
    const v = this.ducked ? this.volume * 0.2 : this.volume;
    this.win.webContents.executeJavaScript(`window.__jv=${v};document.querySelectorAll('video').forEach(e=>{e.volume=${v}})`).catch(() => {});
  }

  destroy() { if (this.win && !this.win.isDestroyed()) { this.win.removeAllListeners('close'); this.win.destroy(); } }
}

module.exports = YouTube;
