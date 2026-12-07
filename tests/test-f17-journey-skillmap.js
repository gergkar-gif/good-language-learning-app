#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SkillMap = require(path.join(ROOT, 'engine/skillMap.js'));
const Social = require(path.join(ROOT, 'engine/social.js'));
const CanDoPrompt = require(path.join(ROOT, 'engine/canDoPrompt.js'));

let passed = 0;
function check(name, fn) {
    fn();
    passed++;
}

// ------------------------------------------------------------------
// 1. SkillMap.buildModel() across all 3 courses (es-es, es-latam, hu)
// ------------------------------------------------------------------
const families = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills/families.json'), 'utf8'));

for (const course of ['es-es', 'es-latam', 'hu']) {
    const registry = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${course}/indexes/skill-registry.json`), 'utf8'));
    const grammarIndex = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${course}/indexes/grammar-index.json`), 'utf8'));
    const curriculum = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${course}/curriculum/curriculum.json`), 'utf8'));
    const decksData = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${course}/decks/decks.json`), 'utf8'));

    check(`SkillMap.buildModel loads canonical skills for ${course}`, () => {
        const model = SkillMap.buildModel({
            registry, grammarIndex, families, decksData, curriculum,
            recycleSchedule: {}, levelTestFlags: new Set(), distractorStore: {},
            srsDeck: [], knownWords: []
        });
        assert.ok(model.grammar.length >= 200, `${course}: expected >=200 grammar skills, got ${model.grammar.length}`);
        assert.ok(model.vocabulary.length >= 270, `${course}: expected >=270 vocab skills, got ${model.vocabulary.length}`);
        assert.ok(model.grammar.every(c => c.level && ['A1', 'A2', 'B1', 'B2', 'C1'].includes(c.level)), `${course}: every grammar cell has CEFR level`);
        assert.ok(model.vocabulary.every(c => c.level && ['A1', 'A2', 'B1', 'B2', 'C1'].includes(c.level)), `${course}: every vocab cell has CEFR level`);
        assert.deepStrictEqual(model.summary.grammar.levels, ['A1', 'A2', 'B1', 'B2', 'C1'], `${course}: all 5 CEFR levels present`);
        const mappedDecks = model.vocabulary.filter(c => c.deckId).length;
        assert.ok(mappedDecks > 200, `${course}: expected >200 vocab cells linked to unit decks, got ${mappedDecks}`);
    });
}

// ------------------------------------------------------------------
// 2. SkillMap states: strong, developing, weak, mislearned, prereqs, vocab
// ------------------------------------------------------------------
check('SkillMap computes grammar states, mislearned distractors, prereqs, and vocab states', () => {
    const esReg = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-es/indexes/skill-registry.json'), 'utf8'));
    const esIdx = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-es/indexes/grammar-index.json'), 'utf8'));
    const esCur = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-es/curriculum/curriculum.json'), 'utf8'));
    const esDecks = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-es/decks/decks.json'), 'utf8'));

    // Pick a grammar skill with exercises and a prerequisite
    const aPersonalRefs = esIdx.bySkill['a-personal'] || [];
    const presentRefs = esIdx.bySkill['present-tense'] || [];
    assert.ok(aPersonalRefs.length >= 2 && presentRefs.length >= 2);

    const schedule = {};
    presentRefs.slice(0, 2).forEach(r => { schedule[r.id] = { reps: 3, ease: 2.5 }; }); // strong
    aPersonalRefs.slice(0, 2).forEach(r => { schedule[r.id] = { reps: 2, ease: 1.5 }; }); // weak

    const unit1Deck = esDecks.decks.find(d => d.id === 'lesson:unit.a1.01');
    assert.ok(unit1Deck && unit1Deck.lemmas.length >= 5);
    const knownWords = unit1Deck.lemmas.slice(); // 100% mastered -> strong

    const model = SkillMap.buildModel({
        registry: esReg,
        grammarIndex: esIdx,
        families,
        decksData: esDecks,
        curriculum: esCur,
        recycleSchedule: schedule,
        levelTestFlags: new Set(['ser']),
        distractorStore: {
            'a-personal': { count: 3, distractors: { 'ser': 3 } }
        },
        srsDeck: [],
        knownWords
    });

    assert.strictEqual(model.byId['present-tense'].state, 'strong');
    assert.strictEqual(model.byId['a-personal'].state, 'weak');
    assert.ok(model.byId['a-personal'].mislearned, 'a-personal flagged as mislearned');
    assert.strictEqual(model.byId['a-personal'].mislearned.topDistractor, 'ser');
    assert.strictEqual(model.byId['ser'].state, 'weak', 'level-test flag turns unseen skill weak');

    // Prerequisites check on a-personal (requires present-tense)
    const req = model.byId['a-personal'].prereqStates.find(p => p.id === 'present-tense');
    assert.ok(req && req.met === true, 'strong prerequisite marked met');

    // Smart practice picks mislearned skill first
    assert.strictEqual(model.smartNext.grammar.id, 'a-personal');

    // Unit 1 vocab cell is strong
    const vocabUnit1 = model.vocabulary.find(v => v.deckId === 'lesson:unit.a1.01');
    assert.ok(vocabUnit1, 'found unit 1 vocab cell');
    assert.strictEqual(vocabUnit1.state, 'strong');
    assert.ok(model.summary.vocabulary.byLevel.A1.strong >= 1);
});

// ------------------------------------------------------------------
// 3. Social: Android inviteUrlFor + offline fast-fail
// ------------------------------------------------------------------
check('Social.inviteUrlFor uses parlour.me.uk on localhost / Capacitor Android', () => {
    const prevWin = global.window;
    const prevCap = global.Capacitor;
    try {
        global.window = { location: { origin: 'https://localhost', hostname: 'localhost' } };
        global.Capacitor = { isNativePlatform: () => true };
        assert.strictEqual(Social.inviteUrlFor('PRL-7K4M2'), 'https://parlour.me.uk/?friend=PRL-7K4M2');

        global.Capacitor = { isNativePlatform: () => false };
        global.window = { location: { origin: 'https://parlour.me.uk', hostname: 'parlour.me.uk' } };
        assert.strictEqual(Social.inviteUrlFor('PRL-7K4M2'), 'https://parlour.me.uk/?friend=PRL-7K4M2');
    } finally {
        global.window = prevWin;
        global.Capacitor = prevCap;
    }
});

check('CanDoPrompt Spanish restaurant cue uses segundo and written fallback avoids duplicate language', () => {
    const res = CanDoPrompt.formatPrompt('I can order food at a restaurant', { langCode: 'es-es', language: 'Spanish', modality: 'oral' });
    assert.ok(!res.cues.join(' ').includes('second'), 'no mixed English "second" in Spanish cue');
    assert.ok(res.cues.join(' ').includes('segundo'), 'Spanish cue says segundo');

    const written = CanDoPrompt.formatPrompt('I can describe my weekend in Spanish', { langCode: 'es-es', language: 'Spanish', modality: 'written' });
    assert.ok(!/in Spanish.*in Spanish/i.test(written.prompt), 'written fallback strips duplicate "in Spanish"');
});

// ------------------------------------------------------------------
// 4. Static & Contract Checks (Journey, XP, CSS, SW, Mobile Build)
// ------------------------------------------------------------------
const journeySrc = fs.readFileSync(path.join(ROOT, 'engine/journey.js'), 'utf8');
const xpSrc = fs.readFileSync(path.join(ROOT, 'engine/xp.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(ROOT, 'styles/components.css'), 'utf8');
const indexSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const buildSrc = fs.readFileSync(path.join(ROOT, 'scripts/build-mobile.js'), 'utf8');

check('Journey wires Skill Map, writing destination, dynamic Can-Do levels, language-changed, and offline Social retry', () => {
    assert.ok(journeySrc.includes('data-jr-view="skillmap"'));
    assert.ok(journeySrc.includes('SkillMap.render('));
    assert.ok(journeySrc.includes("writing: { drill: 'writing' }"));
    assert.ok(journeySrc.includes("document.addEventListener('language-changed'"));
    assert.ok(journeySrc.includes('data-soc-retry="1"'));
    assert.ok(journeySrc.includes('const presentLevels = order.filter'));
    assert.ok(!journeySrc.includes('colspan="2"'), 'invalid colspan on span removed');
    assert.ok(journeySrc.includes('role="button" tabindex="0"'), 'clickable rows are keyboard accessible');
    assert.ok(journeySrc.includes('aria-labelledby="cando-passport-title"'));
    assert.ok(journeySrc.includes('aria-labelledby="streak-import-title"'));
    const inlineStyles = (journeySrc.match(/style="/g) || []).length;
    assert.strictEqual(inlineStyles, 2, 'only dynamic progress-bar width:% inline styles remain in journey.js');
});

check('XP escapes toast reason and sets ARIA status attributes', () => {
    assert.ok(xpSrc.includes('function _escXP('));
    assert.ok(xpSrc.includes("notif.setAttribute('role', 'status')"));
    assert.ok(xpSrc.includes("notif.setAttribute('aria-live', 'polite')"));
});

check('CSS fixes dark-mode social avatars, Composed Room XP toasts, and Skill Map styles', () => {
    assert.ok(!cssSrc.includes('var(--sand, #E9DFC9)'), 'undefined --sand removed from .soc-avatar');
    assert.ok(cssSrc.includes('.soc-avatar.is-self {\n  background: var(--primary);\n  color: var(--bg);') ||
        cssSrc.includes('.soc-avatar.is-self {\r\n  background: var(--primary);\r\n  color: var(--bg);'));
    assert.ok(!cssSrc.includes('border-radius: 24px;'), 'pill rankup toast removed');
    assert.ok(cssSrc.includes('.sm-cells {'), 'Skill Map grid CSS present');
    assert.ok(cssSrc.includes('.xp-toast,\n  .xp-toast.xp-toast-rankup') || cssSrc.includes('.xp-toast,\r\n  .xp-toast.xp-toast-rankup'));
});

check('index.html, sw.js, and build-mobile.js include skillMap.js and skills/families.json', () => {
    assert.ok(indexSrc.includes('engine/skillMap.js?v=2026-12-07f17'));
    assert.ok(swSrc.includes("'engine/skillMap.js'"));
    assert.ok(swSrc.includes("'skills/families.json'"));
    assert.ok(buildSrc.includes("'skills/families.json'"));
});

console.log(`[PASS] F17 Journey, XP, Social & Skill Map suite passed (${passed} checks).`);
