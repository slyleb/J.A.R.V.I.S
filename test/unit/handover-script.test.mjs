// scripts/handover.py: one request on JARVIS's socket, asking to switch after the current answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

test('handover.py sends the name, the note and after=true, and prints the answer', async () => {
  // Short path: a Unix socket path must stay under ~104 bytes on macOS.
  const dir = fs.mkdtempSync(path.join('/tmp', 'jh-'));
  let got = null;
  const server = net.createServer((c) => c.on('data', (d) => {
    got = JSON.parse(String(d).split('\n')[0]);
    c.end(JSON.stringify({ ok: true, text: 'EDITH takes over as soon as you finish this answer.' }) + '\n');
  }));
  await new Promise((r) => server.listen(path.join(dir, 'jarvis.sock'), r));
  const out = await new Promise((resolve, reject) => execFile('python3', [path.join(ROOT, 'scripts/handover.py'), 'EDITH', 'Sly wants the invoice 2041 sent.'],
    { env: { ...process.env, JARVIS_STATE_DIR: dir } }, (e, so) => (e ? reject(e) : resolve(so))));
  server.close();
  assert.deepEqual(got, { op: 'agent', name: 'EDITH', note: 'Sly wants the invoice 2041 sent.', after: true });
  assert.match(out, /EDITH takes over/);
});

test('handover.py says so when JARVIS is not running', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-'));
  const r = await new Promise((resolve) => execFile('python3', [path.join(ROOT, 'scripts/handover.py'), 'EDITH', 'x'],
    { env: { ...process.env, JARVIS_STATE_DIR: dir } }, (e, so) => resolve({ code: e ? e.code : 0, so })));
  assert.equal(r.code, 1);
  assert.match(r.so, /not running/);
});
