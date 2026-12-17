// The waiting phrase said while an answer takes a moment: in the user's language, never the same
// one twice in a row, and the user's own list when there is one. Plain Node, no Electron: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JARVIS_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-unit-filler-'));
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
const C = require('../../src/main/config');
require('../../src/main/util').initPaths(ROOT);
const { Orchestrator } = require('../../src/main/orchestrator');

const FR = ['Un instant.', 'Une seconde.', 'Je regarde ça.', 'Deux secondes.'];

function fake(cfg = {}, heard = '') {
  return Object.assign(Object.create(Orchestrator.prototype), {
    cfg: C.sanitize({ ...C.DEFAULTS, honorific: 'Sly', ...cfg }), source: { kind: 'voice' }, wake: { lastText: heard }, currentCommand: heard,
  });
}
const lines = (o, n = 40) => Array.from({ length: n }, () => o.fillerLine());

test('French speech locale: French waiting phrases, all of them, never twice in a row', () => {
  const said = lines(fake({ speechLocale: 'fr-CA' }, 'quel temps fait-il demain'));
  for (const s of said) assert.ok(FR.includes(s), s);
  assert.deepEqual([...new Set(said)].sort(), [...FR].sort());
  for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1]);
});

test('English locale: English phrases, French only when the words heard were French', () => {
  for (const s of lines(fake({ speechLocale: 'en-US' }, "what's the weather tomorrow"))) assert.ok(!FR.includes(s), s);
  assert.ok(lines(fake({ speechLocale: 'en-US' }, 'je veux la météo de demain')).some((s) => FR.includes(s)));
});

test('Mandarin mode keeps its Chinese phrases', () => {
  for (const s of lines(fake({ speechLocale: 'zh-CN' }, '天气怎么样'))) assert.match(s, /[㐀-鿿]/);
});

test("The user's own phrases replace the built-in ones; junk is dropped", () => {
  const said = lines(fake({ speechLocale: 'fr-CA', fillerPhrases: ['  Minute, là. ', 'Ça s\'en vient.', '', 7] }));
  assert.deepEqual([...new Set(said)].sort(), ['Minute, là.', 'Ça s\'en vient.'].sort());
  assert.deepEqual(lines(fake({ fillerPhrases: ['Seul.'] }), 3), ['Seul.', 'Seul.', 'Seul.']);
  assert.deepEqual(fake({ fillerPhrases: 'pas une liste' }).cfg.fillerPhrases, []);
});
