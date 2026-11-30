// Mandarin mode: a custom assistant with a Chinese name (墩墩) works end to end, and the brain answers
// in simplified Chinese, while English prompts stay exactly as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-zh-'));
process.env.JARVIS_STATE_DIR = STATE;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
const C = require('../../src/main/config');
const util = require('../../src/main/util');
util.initPaths(ROOT);
const A = require('../../src/main/assistants');
const { SentenceSplitter, systemPrompt, workerPrompt } = require('../../src/main/brain/common');

const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'dundun-config.example.json'), 'utf8'));
const WAKE = ['墩墩', '蹲蹲', '吨吨', '顿顿', '盾盾', '敦敦'];

test('the example config loads as 墩墩, with her Chinese wake words and honorific', () => {
  fs.writeFileSync(C.CONFIG_FILE, JSON.stringify(example));
  const cfg = C.load();
  assert.equal(cfg.assistant, 'dundun');
  assert.equal(A.assistantOf(cfg.assistant, cfg).name, '墩墩');
  assert.deepEqual(cfg.wakeWords, WAKE);
  assert.equal(cfg.honorific, '艾丽');
  assert.equal(cfg.userName, '艾丽');
  assert.equal(cfg.speechLocale, 'zh-CN');
  assert.equal(cfg.ttsEngine, 'elevenlabs');
  assert.ok(util.isChinese(cfg));
  for (const k of Object.keys(example)) assert.ok(!C.SECRET_KEYS.has(k), `no secret ${k} in the example`);
});

test('sanitize keeps Chinese wake words', () => {
  const cfg = C.sanitize({ ...C.DEFAULTS, wakeWords: [...WAKE, ' ', 42] });
  assert.deepEqual(cfg.wakeWords, WAKE);
});

test('findByName and newId handle Chinese names', () => {
  const cfg = { customAssistants: example.customAssistants };
  assert.equal(A.findByName('墩墩', cfg), 'dundun');
  assert.equal(A.findByName('吨吨。', cfg), 'dundun');
  assert.equal(A.findByName('Friday', cfg), 'friday');
  assert.equal(A.findByName('', cfg), '');
  assert.equal(A.findByName('？？', cfg), '');
  const id = A.newId('墩墩', {});
  assert.match(id, /^[a-z0-9-]+$/);
  assert.notEqual(id, 'assistant');
  assert.notEqual(A.newId('墩墩', { customAssistants: { [id]: { name: '墩墩', settings: {} } } }), id);
  assert.equal(A.newId('Coach', {}), 'coach');
});

test('Mandarin mode: the prompt asks for simplified Chinese and uses her names', () => {
  fs.writeFileSync(C.CONFIG_FILE, JSON.stringify(example));
  const cfg = C.load();
  const sys = systemPrompt(cfg);
  assert.match(sys, /simplified Chinese/);
  assert.match(sys, /You are 墩墩/);
  assert.match(sys, /艾丽/);
  assert.doesNotMatch(sys, /Tony Stark/);
  assert.doesNotMatch(sys, /\{\{/);
  assert.match(workerPrompt(cfg), /simplified Chinese/);
});

test('English mode: no Chinese instruction', () => {
  fs.writeFileSync(C.CONFIG_FILE, JSON.stringify({ assistant: 'jarvis' }));
  const cfg = C.load();
  assert.ok(!util.isChinese(cfg));
  assert.doesNotMatch(systemPrompt(cfg), /simplified Chinese|LANGUAGE \(/);
  assert.doesNotMatch(workerPrompt(cfg), /simplified Chinese/);
});

test('SentenceSplitter splits Chinese sentences, which have no space after 。！？', () => {
  const out = [];
  const s = new SentenceSplitter((x) => out.push(x));
  s.push('好的，艾丽。我马上打开');
  s.push(' Lightroom！导出完成了吗？');
  s.flush(true);
  assert.deepEqual(out, ['好的，艾丽。', '我马上打开 Lightroom！', '导出完成了吗？']);
  const en = [];
  const e = new SentenceSplitter((x) => en.push(x));
  e.push('Version 2.5 is out. Shall I update? ');
  e.flush(true);
  assert.deepEqual(en, ['Version 2.5 is out.', 'Shall I update?']);
});
