// Apple Music: the Music app plays, JARVIS drives it through osascript and shows what plays.
// Only the user's library and playlists (Apple's catalogue needs a paid developer account).
// Album covers come from the Music app itself (cached in ~/.jarvis/art); band photos from TheAudioDB,
// covers for songs on the radio from Deezer's public search (neither needs an account).
//
// events: 'change' (now playing changed), 'library' (artist view changed)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const EventEmitter = require('events');
const C = require('./config');
const { log } = require('./util');

const QUEUE = 'JARVIS';   // the Music playlist JARVIS fills to play an album, an artist or a song in order
const ART_DIR = path.join(C.STATE_DIR, 'art');

function osa(lang, src, args = []) {
  return new Promise((resolve) => {
    execFile('osascript', [...(lang === 'js' ? ['-l', 'JavaScript'] : []), '-e', src, ...args], { timeout: 30000, maxBuffer: 32e6 }, (e, out) => {
      if (e) { log(`applemusic: ${String(e.message).split('\n').slice(-2).join(' ').slice(0, 200)}`); resolve(null); return; }
      resolve(String(out).trim());
    });
  });
}
const jxa = async (src, args) => { const o = await osa('js', src, args); try { return o ? JSON.parse(o) : null; } catch { return null; } };

const NOW_JS = `function run(){const M=Application("Music");if(!M.running())return JSON.stringify({running:false});
let t=null;try{const c=M.currentTrack;t={name:c.name(),artist:c.artist(),albumArtist:c.albumArtist(),album:c.album(),year:c.year(),dur:c.duration(),id:c.persistentID()}}catch(e){}
return JSON.stringify({running:true,state:M.playerState(),pos:M.playerPosition()||0,vol:M.soundVolume(),t})}`;

const INDEX_JS = `function run(){const M=Application("Music");const t=M.libraryPlaylists[0].tracks;
return JSON.stringify({n:t.name(),ar:t.artist(),aa:t.albumArtist(),al:t.album(),y:t.year(),tn:t.trackNumber(),dn:t.discNumber(),d:t.duration(),id:t.persistentID(),pl:M.userPlaylists.name()})}`;

// Fill the JARVIS playlist with these tracks and play it from the first: next/previous then stay inside it.
const QUEUE_AS = `on run argv
  set ids to paragraphs of (item 1 of argv)
  tell application "Music"
    if not (exists user playlist "${QUEUE}") then make new user playlist with properties {name:"${QUEUE}"}
    set p to user playlist "${QUEUE}"
    delete every track of p
    set shuffle enabled to false
    set n to 0
    repeat with i in ids
      try
        duplicate (first track of library playlist 1 whose persistent ID is (contents of i)) to p
        set n to n + 1
        if n = 1 then play track 1 of p
      end try
    end repeat
  end tell
end run`;

const ART_AS = `on run argv
  tell application "Music"
    if (item 1 of argv) is "current" then
      set t to current track
    else
      set t to first track of library playlist 1 whose persistent ID is (item 1 of argv)
    end if
    if (count of artworks of t) = 0 then return ""
    set d to raw data of artwork 1 of t
  end tell
  set fh to open for access POSIX file (item 2 of argv) with write permission
  set eof fh to 0
  write d to fh
  close access fh
  return "ok"
end run`;

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

class AppleMusic extends EventEmitter {
  constructor() {
    super();
    this.tracks = [];          // the library: {id, name, artist, albumArtist, album, year, tn, dn, dur}
    this.playlists = [];
    this.now = { running: false };
    this.artCache = new Map();  // album key → file URL, or '' when the album has no cover
    this.view = null;           // { artist, albumKey, albums } shown in the player
    this.baseVol = null;        // Music's own volume before JARVIS ducked it
    try { fs.mkdirSync(ART_DIR, { recursive: true }); } catch {}
  }

  get playing() { return this.now.running && this.now.state === 'playing'; }
  get track() { return this.now.t; }

  start() {
    this.loadIndex();
    setInterval(() => this.loadIndex(), 30 * 60000).unref();
    const tick = async () => { await this.poll(); this.pollTimer = setTimeout(tick, this.now.running ? 2000 : 6000); };
    tick();
  }

  async loadIndex() {
    if (this.indexing) return;
    this.indexing = true;
    try { await this.readIndex(); } finally { this.indexing = false; }
  }

  async readIndex() {
    // Never launch Music just to read the library.
    if (!(await jxa('function run(){return JSON.stringify(Application("Music").running())}'))) return;
    const o = await jxa(INDEX_JS);
    if (!o) return;
    this.tracks = o.n.map((name, i) => ({ id: o.id[i], name, artist: o.ar[i], albumArtist: o.aa[i] || o.ar[i], album: o.al[i], year: o.y[i], tn: o.tn[i], dn: o.dn[i], dur: o.d[i] }));
    this.playlists = (o.pl || []).filter((p) => p && p !== QUEUE);
    log(`applemusic: library ${this.tracks.length} tracks, ${this.playlists.length} playlists`);
    // A song may have started before the library was read: rebuild its albums and tracks.
    if (this.track) { this.view = null; this.showArtistOf(this.track); }
  }

  async poll() {
    const n = await jxa(NOW_JS);
    if (!n) return;
    const prev = this.now;
    this.now = n;
    // The library could not be read at start (Music closed, or macOS still asking permission): retry now.
    if (n.running && !this.tracks.length) this.loadIndex();
    const id = n.t && n.t.id, was = prev.t && prev.t.id;
    if (n.state !== prev.state || id !== was) this.emit('change');
    else if (this.playing) this.emit('tick');
    if (id && id !== was) this.showArtistOf(n.t);
  }

  // ---------- what the player shows ----------

  albumKey(t) { return `${fold(t.albumArtist || t.artist)}|${fold(t.album)}`; }

  /** Albums of the artist now playing, from the library, newest first, each with its tracks in order. */
  async showArtistOf(t) {
    const artist = t.albumArtist || t.artist;
    const key = this.albumKey(t);
    if (this.view && this.view.artist === artist) {
      if (this.view.albumKey !== key) { this.view.albumKey = key; this.emit('library'); }
      return;
    }
    const mine = this.tracks.filter((x) => fold(x.albumArtist) === fold(artist));
    const byAlbum = new Map();
    for (const x of mine) { const k = this.albumKey(x); if (!byAlbum.has(k)) byAlbum.set(k, []); byAlbum.get(k).push(x); }
    if (!byAlbum.has(key)) byAlbum.set(key, [{ ...t, albumArtist: artist }]);
    const albums = [...byAlbum.entries()].map(([k, list]) => {
      list.sort((a, b) => (a.dn - b.dn) || (a.tn - b.tn));
      return { key: k, album: list[0].album, year: Math.max(...list.map((x) => x.year || 0)) || '', first: list[0].id,
        tracks: list.map((x) => ({ id: x.id, name: x.name, artist: x.artist, dur: x.dur })) };
    }).sort((a, b) => (b.year || 0) - (a.year || 0));
    this.view = { artist, albumKey: key, albums, photo: '' };
    this.emit('library');
    // Covers one by one (each a quick export from Music), then the artist photo.
    for (const a of albums) { a.art = await this.cover(a.key, a.first, artist, a.album); this.emit('library'); }
    const photo = await artistPhoto(artist);
    if (this.view && this.view.artist === artist) { this.view.photo = photo; this.emit('library'); }
  }

  async cover(key, trackId, artist, album) {
    if (this.artCache.has(key)) return this.artCache.get(key);
    const file = path.join(ART_DIR, crypto.createHash('sha1').update(key).digest('hex').slice(0, 16) + '.jpg');
    let url = '';
    if (fs.existsSync(file) && fs.statSync(file).size > 0) url = 'file://' + file;
    else if ((await osa('as', ART_AS, [trackId, file])) === 'ok') url = 'file://' + file;
    // Streamed from Apple Music but not in the library: the playing track's own cover, else Deezer's.
    else if (this.track && this.albumKey(this.track) === key && (await osa('as', ART_AS, ['current', file])) === 'ok') url = 'file://' + file;
    else {
      const d = await deezer(`/search/album?limit=3&q=${encodeURIComponent(`${artist} ${album}`)}`);
      const hit = d.find((a) => fold(a.title) === fold(album)) || d[0];
      url = (hit && hit.cover_xl) || '';
    }
    this.artCache.set(key, url);
    return url;
  }

  // ---------- playing ----------

  /** "coeur de pirate", "l'album nightmare daydream", "ma playlist walk", "motel 27 des velveteers" → what to play, or null. */
  match(query) {
    let q = fold(query).replace(/ (?:on|sur|dans|from|de) apple music$/, '').replace(/ (?:please|svp|stp)$/, '');
    let kind = '';
    const k = /^(?:(?:the|my|ma|mon|mes|la|le|l|du|de la|des|un peu de|de) )?(album|playlist|liste de lecture|song|track|chanson|toune|artist|artiste|groupe)s? (?:de |d |du |des )?/.exec(q);
    if (k) { kind = { album: 'album', playlist: 'playlist', 'liste de lecture': 'playlist', artist: 'artist', artiste: 'artist', groupe: 'artist' }[k[1]] || 'song'; q = q.slice(k[0].length); }
    q = q.replace(/^(?:du |de la |de l |des |de |d |the |le |la |les |l |some |un peu de |a little )/, '').trim();
    if (!q || /^(?:something|anything|music|songs?|tracks?|a song|some songs|whatever|musique|tounes?|chansons?|radio|pause|quelque chose|n importe quoi)$/.test(q)) return null;
    if (/^(?:my |mes )?(?:favou?rites?|favoris|favourite songs|chansons? favorites?|tounes? preferees?)$/.test(q)) {
      const fav = this.playlists.find((p) => /favou?rite/i.test(p));
      if (fav) return { type: 'playlist', name: fav, label: fav };
    }
    const eq = (s) => fold(s) === q;
    // Close enough: every word of the request is in the name, and the request is most of the name.
    const near = (s) => { const f = fold(s); return f.length && q.split(' ').every((w) => f.split(' ').includes(w)) && q.length >= f.length * 0.6; };
    const byExact = (test) => {
      if (!kind || kind === 'playlist') { const p = this.playlists.find(test); if (p) return { type: 'playlist', name: p, label: p }; }
      if (!kind || kind === 'artist') { const t = this.tracks.find((x) => test(x.albumArtist) || test(x.artist)); if (t) { const a = test(t.albumArtist) ? t.albumArtist : t.artist; return { type: 'artist', name: a, label: a }; } }
      if (!kind || kind === 'album') { const t = this.tracks.find((x) => test(x.album)); if (t) return { type: 'album', key: this.albumKey(t), label: `${t.album}, ${t.albumArtist}` }; }
      if (!kind || kind === 'song') { const t = this.tracks.find((x) => test(x.name)); if (t) return { type: 'song', id: t.id, label: `${t.name}, ${t.artist}` }; }
      return null;
    };
    const hit = byExact(eq) || byExact(near);
    if (hit) return hit;
    // "motel 27 des velveteers", "dark horse by the velveteers"
    const by = /^(.+?) (?:by|de|des|du|d) (.+)$/.exec(q);
    if (by) {
      const [, name, who] = by, w = fold(who).replace(/^(?:the|les|le|la) /, '');
      const byWho = (x) => fold(x.albumArtist || x.artist).replace(/^(?:the|les|le|la) /, '').includes(w) || fold(x.artist).replace(/^(?:the|les|le|la) /, '').includes(w);
      // "l'album X de Y" is the album, even when it has a song of the same name.
      const al = kind !== 'song' && this.tracks.find((x) => fold(x.album) === name && byWho(x));
      if (al && (kind === 'album' || !this.tracks.some((x) => fold(x.name) === name && byWho(x)))) return { type: 'album', key: this.albumKey(al), label: `${al.album}, ${al.albumArtist}` };
      const t = kind !== 'album' && this.tracks.find((x) => fold(x.name) === name && byWho(x));
      if (t) return { type: 'song', id: t.id, label: `${t.name}, ${t.artist}` };
    }
    return null;
  }

  async play(hit) {
    log(`applemusic: play ${hit.type} ${hit.label}`);
    if (hit.type === 'playlist') {
      await osa('as', `tell application "Music"\nset shuffle enabled to false\nplay user playlist ${JSON.stringify(hit.name)}\nend tell`);
    } else {
      let ids = [];
      if (hit.type === 'album') ids = this.albumTracks(hit.key).map((t) => t.id);
      else if (hit.type === 'artist') ids = shuffle(this.tracks.filter((t) => fold(t.albumArtist) === fold(hit.name) || fold(t.artist) === fold(hit.name))).slice(0, 80).map((t) => t.id);
      else if (hit.type === 'song') {
        // The song, then the rest of its album.
        const t = this.tracks.find((x) => x.id === hit.id);
        const album = t ? this.albumTracks(this.albumKey(t)) : [];
        const i = album.findIndex((x) => x.id === hit.id);
        ids = i >= 0 ? album.slice(i).map((x) => x.id) : [hit.id];
      }
      if (!ids.length) return false;
      await osa('as', QUEUE_AS, [ids.join('\n')]);
    }
    this.poll();
    return true;
  }

  albumTracks(key) { return this.tracks.filter((t) => this.albumKey(t) === key).sort((a, b) => (a.dn - b.dn) || (a.tn - b.tn)); }

  /** From the player: an album cover or a track in the side columns. */
  playAlbum(key, fromId) {
    const list = this.albumTracks(key);
    const i = fromId ? Math.max(0, list.findIndex((t) => t.id === fromId)) : 0;
    if (!list.length) return;
    osa('as', QUEUE_AS, [list.slice(i).map((t) => t.id).join('\n')]).then(() => this.poll());
  }

  async cmd(verb) {
    if (!this.now.running) return;
    await osa('as', `tell application "Music" to ${verb}`);
    this.poll();
  }
  pause() { if (this.playing) return this.cmd('pause'); }
  resume() { return this.cmd('play'); }
  next() { return this.cmd('next track'); }
  previous() { return this.cmd('previous track'); }

  get volume() { return this.baseVol ?? this.now.vol ?? 50; }
  setVolume(v) { this.baseVol = null; this.now.vol = Math.round(v); osa('as', `tell application "Music" to set sound volume to ${Math.round(v)}`); }
  /** Softer while JARVIS listens or speaks, as the radio does. */
  duck(f) {   // 0..1: 1 = down to a quarter, 0 = back to Music's own volume
    f = Number(f);
    if (!this.playing && this.baseVol == null) return;
    if (f > 0 && this.baseVol == null) this.baseVol = this.now.vol;
    if (this.baseVol == null) return;
    const v = Math.round(this.baseVol * (1 - 0.75 * f));
    if (f === 0) this.baseVol = null;
    osa('as', `tell application "Music" to set sound volume to ${v}`);
  }
}

function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

async function deezer(pathAndQuery) {
  try {
    const r = await fetch('https://api.deezer.com' + pathAndQuery, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    return j.data || [];
  } catch (e) { log(`applemusic: deezer ${e.message}`); return []; }
}

/** A wide band photo made for backgrounds (TheAudioDB "fanart"); Apple and Deezer often give a logo instead
 *  (Pink Floyd's pig). None found: '' and the player falls back to the album cover. */
const photoCache = new Map();
async function artistPhoto(name) {
  if (photoCache.has(name)) return photoCache.get(name);
  let url = '';
  try {
    const r = await fetch(`https://www.theaudiodb.com/api/v1/json/123/search.php?s=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(8000) });
    const a = ((await r.json()) || {}).artists;
    const hit = a && (a.find((x) => fold(x.strArtist) === fold(name)) || a[0]);
    if (hit) url = hit.strArtistFanart || hit.strArtistFanart2 || hit.strArtistWideThumb || hit.strArtistThumb || '';
  } catch (e) { log(`applemusic: audiodb ${e.message}`); }
  photoCache.set(name, url);
  return url;
}

/** A radio song "Artist - Title" → { artist, album, cover, photo } from Deezer, or null. */
const radioCache = new Map();
async function radioArt(streamTitle) {
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(String(streamTitle || ''));
  if (!m) return null;
  if (radioCache.has(streamTitle)) return radioCache.get(streamTitle);
  const [, artist, title] = m;
  const d = await deezer(`/search?limit=1&q=${encodeURIComponent(`${artist} ${title.replace(/\(.*?\)/g, '')}`)}`);
  const t = d[0];
  const out = t && fold(t.artist.name).split(' ').some((w) => fold(artist).includes(w))
    ? { artist: t.artist.name, album: t.album.title, cover: t.album.cover_xl || '', photo: await artistPhoto(t.artist.name) } : null;
  radioCache.set(streamTitle, out);
  if (radioCache.size > 200) radioCache.delete(radioCache.keys().next().value);
  return out;
}

module.exports = { AppleMusic, radioArt, fold };
