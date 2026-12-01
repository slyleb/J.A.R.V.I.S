// Mandarin mode in the wake-word logic: Chinese names (墩墩) and phrases, which have no spaces around them.
// English and French cases are checked alongside, to show they behave as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-unit-'));   // logs stay out of ~/.jarvis
const require = createRequire(import.meta.url);
const { Wake, matches, isCommand, WAKE_PHRASES, SLEEP_PHRASES, STANDBY_PHRASES, CONTROL_WORDS } = require('../../src/main/wake');

const ZH_NAMES = ['墩墩', '蹲蹲', '吨吨', '顿顿', '盾盾', '敦敦'];
const cfg = (wakeWords, more = {}) => ({ wakeWords, endWords: ['over', 'over and out'], commandSilenceSeconds: 0.5, pauseGraceSeconds: 6, requireEndWord: false, ...more });
function make(wakeWords, more) {
  const ears = Object.assign(new EventEmitter(), { setAwake() {}, armed() {}, reset() {}, mute() {} });
  const w = new Wake(cfg(wakeWords, more), ears);
  const got = [];
  w.on('command', (c) => got.push(c));
  return { w, ears, got };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('asleep, the Chinese name wakes it with no space around it', () => {
  for (const said of ['墩墩醒醒', '墩墩，醒醒', '嘿墩墩，醒醒吧', '顿顿醒来']) {
    const { w, ears, got } = make(ZH_NAMES);
    ears.emit('text', said, false, false);
    assert.deepEqual(got, ['wake up'], said);
    clearTimeout(w.timer);
  }
  const { w } = make(ZH_NAMES);
  assert.ok(w.lastWake('墩墩，放音乐'));
  assert.ok(w.lastWake('嘿墩墩'));
  assert.equal(w.lastWake('今天天气很好'), null);
});

test('asleep, "醒醒墩墩" (name last) wakes it', () => {
  for (const said of ['醒醒墩墩', '醒醒吧墩墩', '醒醒吧，墩墩', '起床吧墩墩']) {
    const { w, ears, got } = make(ZH_NAMES);
    ears.emit('text', said, false, false);
    assert.deepEqual(got, ['wake up'], said);
    clearTimeout(w.timer);
  }
  const { w } = make(ZH_NAMES);
  assert.ok(!w.nameLastRe.test('墩墩放音乐'));
  assert.ok(!w.nameLastRe.test('醒醒'));
});

test('awake, the Chinese name counts at the start or after 嘿, not mid-sentence', () => {
  const { w } = make(ZH_NAMES);
  assert.ok(w.addressed('墩墩放音乐'));
  assert.ok(w.addressed('墩墩，放音乐'));
  assert.ok(w.addressed('嘿墩墩'));
  assert.ok(w.addressed('嘿，墩墩，几点了'));
  assert.ok(w.addressed('好墩墩'));
  assert.equal(w.addressed('醒醒墩墩'), null);
  assert.equal(w.addressed('我跟墩墩说了'), null);
  assert.equal(w.addressed('墩墩放音乐').end, 2);
});

test('awake, "墩墩，放音乐" sends 放音乐 after the silence', async () => {
  const { w, ears, got } = make(ZH_NAMES);
  w.setConversation(true);
  ears.emit('text', '墩墩，放音乐', false, false);
  await wait(700);
  assert.deepEqual(got, ['放音乐']);
  ears.emit('text', '停', false, false);             // one character is a whole command in Chinese
  await wait(700);
  assert.deepEqual(got, ['放音乐', '停']);
  clearTimeout(w.timer);
});

test('a Chinese sentence ending in 然后 or 那个 waits for the rest', async () => {
  const { w, ears, got } = make(ZH_NAMES);
  w.setConversation(true);
  ears.emit('text', '先开灯然后', false, false);
  await wait(700);
  assert.deepEqual(got, []);
  ears.emit('text', '先开灯然后放音乐', false, false);
  await wait(700);
  assert.deepEqual(got, ['先开灯然后放音乐']);
  clearTimeout(w.timer);
});

test('Chinese wake, sleep and standby phrases', () => {
  assert.ok(matches('醒醒', WAKE_PHRASES));
  assert.ok(matches('醒醒吧墩墩', WAKE_PHRASES));
  assert.ok(matches('墩墩你在吗？', WAKE_PHRASES));
  assert.ok(!matches('今天天气怎么样', WAKE_PHRASES));
  assert.ok(isCommand('睡吧', SLEEP_PHRASES));
  assert.ok(isCommand('睡觉', SLEEP_PHRASES));
  assert.ok(isCommand('墩墩，去睡吧。', SLEEP_PHRASES));
  assert.ok(isCommand('好的，睡吧', SLEEP_PHRASES));
  assert.ok(isCommand('今天就到这里，去睡吧', SLEEP_PHRASES));
  assert.ok(isCommand('就这样吧', SLEEP_PHRASES));
  assert.ok(isCommand('你可以休息了', SLEEP_PHRASES));
  assert.ok(isCommand('Sly，你可以休息了。', SLEEP_PHRASES));
  assert.ok(isCommand('谢谢，先这样子吧，你去休息吧', SLEEP_PHRASES));
  assert.ok(isCommand('待机', STANDBY_PHRASES));
  assert.ok(isCommand('静音吧', STANDBY_PHRASES));
  assert.ok(CONTROL_WORDS.has('别说了'));
});

test('a Chinese sleep word inside a sentence does not put it to sleep', () => {
  assert.ok(!isCommand('我昨晚睡觉很晚', SLEEP_PHRASES));
  assert.ok(!isCommand('我想睡觉', SLEEP_PHRASES));
  assert.ok(!isCommand('他在休息', SLEEP_PHRASES));
  assert.ok(!isCommand('把音乐静音一下', STANDBY_PHRASES));
});

test('English and French behave as before', () => {
  const { w, ears, got } = make(['friday']);
  assert.ok(w.addressed('friday what is next'));
  assert.ok(w.addressed('hey friday, what is next'));
  assert.equal(w.addressed('the meeting on friday at nine'), null);
  assert.equal(w.addressed('book it for friday'), null);
  assert.ok(w.lastWake('blah blah friday stop'));
  assert.equal(w.lastWake('fridays are long'), null);
  ears.emit('text', 'wake up, friday', false, false);
  assert.deepEqual(got, ['wake up']);
  clearTimeout(w.timer);
  assert.ok(matches('jarvis wake up', WAKE_PHRASES));
  assert.ok(!matches('in its wake', ['wake up']));
  assert.ok(isCommand('Jarvis, go to sleep now.', SLEEP_PHRASES));
  assert.ok(!isCommand("i couldn't sleep", SLEEP_PHRASES));
  assert.ok(isCommand('Arrête d’écouter, merci', SLEEP_PHRASES));
  assert.ok(!isCommand("je n'ai pas bien dormi", SLEEP_PHRASES));
});

test('an English sentence left hanging still waits, and a short one is still dropped', async () => {
  const { w, ears, got } = make(['jarvis']);
  w.setConversation(true);
  ears.emit('text', 'turn on the lights and', false, false);
  await wait(700);
  assert.deepEqual(got, []);
  w.restart();
  ears.emit('text', 'ok', false, false);
  await wait(700);
  assert.deepEqual(got, []);
  clearTimeout(w.timer);
});
