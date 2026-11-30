// Mandarin mode (speechLocale zh-*) in the voice: ElevenLabs language pinning, Scribe's language code,
// and Scribe segments joined without spaces. English and French stay as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { elevenLabsBody } = require('../../src/main/speaker.js');
const { Ears, scribeLanguageCode } = require('../../src/main/ears.js');

test('ElevenLabs speech is pinned to Chinese in Mandarin mode, on the models that accept it', () => {
  const zh = { speechLocale: 'zh-CN', elevenLabsModel: 'eleven_flash_v2_5' };
  assert.deepEqual(elevenLabsBody(zh, '你好。'), { text: '你好。', model_id: 'eleven_flash_v2_5', language_code: 'zh' });
  assert.equal(elevenLabsBody({ ...zh, elevenLabsModel: 'eleven_turbo_v2_5' }, '你好').language_code, 'zh');
  assert.equal('language_code' in elevenLabsBody({ ...zh, elevenLabsModel: 'eleven_multilingual_v2' }, '你好'), false, 'a model that refuses language_code');
  for (const speechLocale of ['en-US', 'fr-FR', 'en-GB']) {
    assert.deepEqual(elevenLabsBody({ speechLocale, elevenLabsModel: 'eleven_flash_v2_5' }, 'Hi.'), { text: 'Hi.', model_id: 'eleven_flash_v2_5' });
  }
});

test("Scribe's language code: the locale's language, and zho for Mandarin", () => {
  assert.equal(scribeLanguageCode({ speechLocale: 'en-US' }), 'en');
  assert.equal(scribeLanguageCode({ speechLocale: 'fr-CA' }), 'fr');
  assert.equal(scribeLanguageCode({ speechLocale: 'zh-CN' }), 'zho');
});

test('Scribe segments join with a space in English and with nothing in Chinese', () => {
  const heard = (speechLocale, msgs) => {
    const e = new Ears({ speechLocale }, '/nonexistent', []);
    const out = [];
    e.on('text', (t, final) => out.push([t, final]));
    for (const m of msgs) e.onCloud(JSON.stringify(m));
    return out.at(-1);
  };
  const seq = (a, b, c) => [{ message_type: 'committed_transcript', text: a }, { message_type: 'committed_transcript', text: b }, { message_type: 'partial_transcript', text: c }];
  assert.deepEqual(heard('en-US', seq('play some', 'music', 'please')), ['play some music please', false]);
  assert.deepEqual(heard('zh-CN', seq('播放', '一些音乐', '谢谢')), ['播放一些音乐谢谢', false]);
});
