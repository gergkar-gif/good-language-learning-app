// Lang.guessLanguage(): the language-of-parts guess (WCAG 3.1.2) that tags
// driller options, quoted words and feedback answers. It must stay
// conservative: a wrong lang is worse than none, so bare words stay ''.
// Run: node tests/test-lang-guess.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'engine', 'lang.js'), 'utf8');
const store = {};
const ctx = {
    console,
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { search: '' },
    CustomEvent: function () {},
    URLSearchParams
};
vm.createContext(ctx);
vm.runInContext(src + '\nthis.Lang = Lang;', ctx);
const { Lang } = ctx;

const cases = {
    hu: [
        ['a régi házban', 'target'], ['házban', 'target'], ['Nem vagyok itt', 'target'], ['Hová mész?', 'target'],
        ['the old house', 'en'], ['Which means “in the old house”?', 'en'], ['in the house', 'en'],
        ['kutya', ''], ['dog', ''], ['is', '']
    ],
    'es-es': [
        ['Yo como pan', 'target'], ['¿Dónde está?', 'target'], ['la casa', 'target'], ['a la playa', 'target'],
        ['I eat bread', 'en'], ['the house', 'en'],
        ['como', ''], ['casa', ''], ['He comido', ''], ['No tengo', '']
    ]
};
let n = 0;
for (const [course, list] of Object.entries(cases)) {
    for (const [text, want] of list) {
        assert.strictEqual(Lang.guessLanguage(text, course), want, `${course}: guessLanguage(${JSON.stringify(text)})`);
        n++;
    }
}
console.log(`[PASS] guessLanguage: ${n} cases`);
