# Setting up 墩墩 (Dūndūn), the Mandarin assistant

墩墩 is a custom assistant for a Mandarin-speaking user (艾丽, Àilì). Mandarin mode switches on when `speechLocale` starts with `zh`: the brain then always answers in short, spoken simplified Chinese and calls her 艾丽. English and French setups are not affected.

`dundun-config.example.json` (next to this file) holds every value her config needs. It has no secrets.

## Apply it on her Mac

1. Install JARVIS and open it once, so `~/.jarvis/config.json` exists. Finish onboarding, then quit JARVIS.
2. Back up her config: `cp ~/.jarvis/config.json ~/.jarvis/config.before-dundun.json`.
3. Merge the example into it. Keys in the example replace hers; everything else (keys, devices, memory) stays:
   ```
   cd /path/to/jarvis
   node -e 'const f=require("os").homedir()+"/.jarvis/config.json",fs=require("fs");const c=JSON.parse(fs.readFileSync(f,"utf8"));const e=require("./docs/dundun-config.example.json");c.customAssistants={...(c.customAssistants||{}),...e.customAssistants};delete e.customAssistants;fs.writeFileSync(f,JSON.stringify({...c,...e},null,2))'
   ```
4. Start JARVIS. In Settings, paste her ElevenLabs API key (it is stored encrypted, never put it in the JSON by hand).
5. Pick her voice: in the Agents tab, open 墩墩 and set the ElevenLabs voice to a Mandarin voice from her ElevenLabs library. Until then the voice id is `PICK_LATER`, which ElevenLabs will reject. `eleven_flash_v2_5` speaks Mandarin.
6. Say "墩墩" to wake it. The wake-word list also carries the words speech recognition often hears instead: 蹲蹲, 吨吨, 顿顿, 盾盾, 敦敦.

## What each value does

- `userName`, `honorific`: 艾丽, how 墩墩 addresses her.
- `speechLocale: zh-CN`: Mandarin recognition, and Mandarin mode in the brain.
- `scribeLanguage: locale`: if she switches to ElevenLabs Scribe for listening, it follows `speechLocale`.
- `ttsEngine: elevenlabs`, `elevenLabsModel: eleven_flash_v2_5`: the multilingual voice.
- `assistant: dundun` and `customAssistants.dundun`: the assistant itself. Its id is the ASCII `dundun` because ids name folders under `~/.jarvis/assistants/`; its name is 墩墩.
- `customAssistants.dundun.settings.wakeWords`: her wake words. They live in the assistant's settings, so they apply whenever 墩墩 is the assistant in use.
- `role: custom` with `roleText`: 墩墩's speciality, photo and video editing (Lightroom Classic, Photoshop, Premiere Pro, DaVinci Resolve, CapCut, iMovie, ffmpeg).
- `edgeVoice`, `nativeVoice`, `kokoroVoice`: Chinese fallbacks if she changes the voice engine. Kokoro's Chinese voices may need extra language data; ElevenLabs or Edge are the safe choices.

## Known gaps

- Editing the wake words in the Agents tab currently drops Chinese characters (the editor keeps only Latin letters). Edit them in `config.json` until that is fixed.
- Some fixed lines that JARVIS speaks itself, outside the brain, may still be in English.
