// Mandarin mode in the orchestrator: fixed lines spoken in Chinese, Chinese local commands handled
// without the brain, and English behaviour unchanged. Plain Node, no Electron: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-unit-zh-'));
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
const C = require('../../src/main/config');
require('../../src/main/util').initPaths(ROOT);
const { Orchestrator } = require('../../src/main/orchestrator');

const ZH = { speechLocale: 'zh-CN', honorific: '艾丽', wakeWords: ['墩墩'] };

/** An orchestrator with just enough fakes for localIntent; did collects what happened, said what was spoken. */
function fake(cfg = {}) {
  const did = [], said = [];
  const o = Object.assign(Object.create(Orchestrator.prototype), {
    cfg: { ...C.DEFAULTS, ...cfg }, progress: new Map(), musicSource: 'radio', pendingApproval: null,
    finishedTurn() {}, interrupt: () => did.push('interrupt'), newConversation: () => did.push('new'), briefing: () => did.push('briefing'),
    briefingDue: () => false, requestSwitch: (id) => did.push(`switch ${id}`), answerApproval: (yes) => did.push(yes ? 'allow' : 'deny'),
    speaker: { speak: (s) => said.push(s), stop() {} }, wake: { setConversation() {} }, hud: { send() {}, toggleFullScreen: () => did.push('fullscreen') },
    audio: { chime() {} }, sendNowPlaying() {},
    music: { baseVolume: 0.5, play: () => did.push('play'), stop: () => did.push('stop'), next: () => did.push('station'), nextTrack: () => did.push('track'),
      setVolume: (v) => did.push(`volume ${v.toFixed(2)}`), playSearch: async (q) => q },
    youtube: { playing: false, playQuery: (q) => did.push(`youtube ${q}`), stop: () => did.push('youtube stop'), setVolume() {} },
  });
  return { o, did, said };
}
const run = async (o, text) => { const act = o.localIntent(text, { kind: 'voice' }); assert.ok(act, text); await act(); };

test('Mandarin mode: Chinese music, YouTube, screen and conversation commands are handled locally', async () => {
  const { o, did, said } = fake(ZH);
  const cases = [
    ['放音乐', 'play'], ['来点音乐吧', 'play'], ['墩墩，关掉音乐。', 'stop'], ['停止音乐', 'stop'], ['暂停音乐', 'stop'],
    ['下一首', 'track'], ['换一首', 'track'], ['换个电台', 'station'], ['音乐大声点', 'volume 0.65'], ['音乐小声点', 'volume 0.35'],
    ['在YouTube上放周杰伦', 'youtube 周杰伦'], ['用 YouTube 放 lofi', 'youtube lofi'], ['YouTube放晴天', 'youtube 晴天'], ['放稻香的YouTube', 'youtube 稻香'],
    ['全屏', 'fullscreen'], ['新对话', 'new'], ['重新开始吧', 'new'], ['忘掉刚才的', 'new'],
    ['停', 'interrupt'], ['别说了', 'interrupt'], ['安静', 'interrupt'], ['闭嘴！', 'interrupt'],
  ];
  for (const [zh, want] of cases) {
    did.length = 0;
    o.music.baseVolume = 0.5;
    await run(o, zh);
    assert.equal(did.at(-1), want, zh);
  }
  assert.ok(said.includes('在YouTube上给你放周杰伦，艾丽。'));
  // Not commands: they go to the brain.
  for (const text of ['停车场在哪', '我昨天听了一首歌', '你好']) assert.equal(o.localIntent(text, { kind: 'voice' }), null, text);
});

test('Mandarin mode: fixed lines are spoken in Chinese with the honorific', async () => {
  const { o, said } = fake(ZH);
  await run(o, '谢谢');
  await run(o, 'wake up');
  assert.deepEqual(said, ['不客气，艾丽。', '在呢，艾丽？']);
  assert.equal(o.line('Done.', '好了。'), '好了。');
});

test('Mandarin mode: approval, status and briefing asks in Chinese', async () => {
  const { o, did, said } = fake(ZH);
  o.pendingApproval = { target: 'x', at: Date.now() };
  await run(o, '好的');
  o.pendingApproval = { target: 'x', at: Date.now() };
  await run(o, '不行');
  assert.deepEqual(did, ['allow', 'deny']);
  o.pendingApproval = null;
  o.progress.set('j1', { description: '查邮件', started: Date.now() - 3 * 60000, status: '', step: '读今天的邮件。' });
  await run(o, '现在进展怎么样？');
  assert.equal(said.at(-1), '查邮件，已经3分钟了。现在在读今天的邮件。');
  await run(o, '今天的简报');
  assert.equal(did.at(-1), 'briefing');
});

test('Mandarin mode: "换成FRIDAY" switches assistant', async () => {
  const { o, did } = fake(ZH);
  await run(o, '换成friday');
  assert.equal(did.at(-1), 'switch friday');
});

test('Mandarin mode: a reminder gets a Chinese full stop, never a doubled one', () => {
  const said = [];
  const o = Object.assign(Object.create(Orchestrator.prototype), {
    cfg: { ...C.DEFAULTS, ...ZH }, muted: false, disabled: false, wake: { conversationMode: true },
    memory: { journal() {} }, hud: { send() {} }, speaker: { speak: (s) => said.push(s) }, emit() {},
  });
  o.fire({ kind: 'reminder', text: '买牛奶', due: new Date().toISOString() }, 0);
  o.fire({ kind: 'reminder', text: '给妈妈打电话！', due: new Date().toISOString() }, 0);
  assert.deepEqual(said, ['提醒一下，艾丽：买牛奶。', '提醒一下，艾丽：给妈妈打电话！']);
});

test('English mode is unchanged: English lines, English commands, and Chinese words only act when Chinese is said', async () => {
  const { o, did, said } = fake();
  await run(o, 'thanks');
  await run(o, 'wake up');
  assert.deepEqual(said, ['Always, sir.', 'Yes, sir?']);
  await run(o, 'play some music');
  assert.equal(did.at(-1), 'play');
  assert.equal(o.localIntent('what is the weather', { kind: 'voice' }), null);
  assert.equal(o.line('Done.', '好了。'), 'Done.');
});
