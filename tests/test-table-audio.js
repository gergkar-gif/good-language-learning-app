// Test stepRenderers.table audio button rules, including bare-letter suppression (#241 / ROADMAP 166).
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const code = fs.readFileSync(path.join(__dirname, '..', 'engine', 'lessons.js'), 'utf8');

const ctx = vm.createContext({
    console,
    Set,
    Map,
    RegExp,
    Math,
    Date,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
    document: {
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {}
    },
    window: { addEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    esc: s => String(s),
    escMd: s => String(s),
    sayOrPlay: (text, audioUrl) => `<tts:${text}${audioUrl ? '|' + audioUrl : ''}>`,
    Speech: {
        audioButton: (url, text) => `<rec:${text}|${url}>`
    }
});

vm.runInContext(code + '\n;globalThis.__stepRenderers = stepRenderers;', ctx);
ctx.sayOrPlay = (text, audioUrl) =>
    (audioUrl && ctx.Speech) ? ctx.Speech.audioButton(audioUrl, text) : `<tts:${text}>`;
const table = ctx.__stepRenderers.table;

// 1. Spanish sound table: bothAudible=true, bare letters in col 0, no audioMap -> col 0 suppressed, col 1 audible
const esHtml = table({
    type: 'table',
    bothAudible: true,
    rows: [
        ['a', 'casa'],
        ['ñ', 'año'],
        ['ll', 'lluvia'],
        ['qu', 'queso'],
        ['rr', 'perro']
    ]
});
assert(!esHtml.includes('<tts:a>'), 'bare vowel "a" should not get TTS button');
assert(!esHtml.includes('<tts:ñ>'), 'bare letter "ñ" should not get TTS button');
assert(!esHtml.includes('<tts:ll>'), 'digraph "ll" should not get TTS button');
assert(!esHtml.includes('<tts:qu>'), 'digraph "qu" should not get TTS button');
assert(!esHtml.includes('<tts:rr>'), 'digraph "rr" should not get TTS button');
assert(esHtml.includes('<tts:casa>'), 'example word "casa" should keep TTS button');
assert(esHtml.includes('<tts:año>'), 'example word "año" should keep TTS button');
assert(esHtml.includes('<tts:perro>'), 'example word "perro" should keep TTS button');

// 2. Hungarian sound table: bothAudible=true, audioOnly=true, audioMap -> both columns keep recorded audio
const huHtml = table({
    type: 'table',
    bothAudible: true,
    audioOnly: true,
    audioMap: {
        a: 'content/hu/audio/sounds/vowel-a.mp3',
        á: 'content/hu/audio/sounds/vowel-a-long.mp3'
    },
    rows: [['a', 'á']]
});
assert(huHtml.includes('<rec:a|content/hu/audio/sounds/vowel-a.mp3>'), 'HU col 0 keeps recorded audio');
assert(huHtml.includes('<rec:á|content/hu/audio/sounds/vowel-a-long.mp3>'), 'HU col 1 keeps recorded audio');

// 3. Conjugation comparison table: bothAudible=true, multi-word col 0 -> both columns audible
const conjHtml = table({
    type: 'table',
    bothAudible: true,
    rows: [['yo me visto', 'yo me pongo']]
});
assert(conjHtml.includes('<tts:yo me visto>'), 'multi-word col 0 keeps TTS');
assert(conjHtml.includes('<tts:yo me pongo>'), 'multi-word col 1 keeps TTS');

// 4. Regular table: bothAudible unset, 2-letter word "sí" in col 0 -> col 0 keeps TTS
const regHtml = table({
    type: 'table',
    rows: [['sí', 'yes']]
});
assert(regHtml.includes('<tts:sí>'), 'regular table keeps TTS on 2-letter word "sí"');
assert(!regHtml.includes('<tts:yes>'), 'regular table does not add TTS to English col 1');

console.log('test-table-audio: all assertions passed');
