// ========================================
// REVIEW DIRECTION TOGGLE, SINGLE SCHEDULE & TROUBLE WORDS (docs/srs-spec.md)
// ========================================
// Each word has one FSRS-6 schedule. Learners choose direction with the
// 2-way Target <-> English toggle (default 'en-es'); Type mode works in
// both directions. Legacy Dec 5–15 cards carrying card.prod fold their
// fresher schedule/lapses back onto the single card in normalizeCard().
const assert = require('assert');

global.localStorage = {
    _data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._data, k) ? this._data[k] : null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; }
};
global.Lang = { key: k => 'es:' + k, name: () => 'Spanish', htmlLang: () => 'es', targetLemma: c => c.spanish };

const domElements = {};
const stubEl = (id) => {
    if (id && domElements[id]) return domElements[id];
    const el = {
        id: id || '',
        style: {}, dataset: {}, textContent: '', innerHTML: '', value: '', title: '',
        attrs: {},
        classes: new Set(),
        classList: {
            add(c) { el.classes.add(c); },
            remove(c) { el.classes.delete(c); },
            contains(c) { return el.classes.has(c); },
            toggle(c, force) {
                if (typeof force === 'boolean') { if (force) el.classes.add(c); else el.classes.delete(c); }
                else if (el.classes.has(c)) el.classes.delete(c); else el.classes.add(c);
            }
        },
        querySelectorAll: () => [], querySelector: () => null, appendChild() {},
        setAttribute(k, v) { el.attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(el.attrs, k) ? el.attrs[k] : null; },
        addEventListener() {}, focus() {}, scrollIntoView() {}
    };
    if (id) domElements[id] = el;
    return el;
};
global.document = {
    hidden: false,
    addEventListener: () => {},
    getElementById: stubEl,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => stubEl()
};
global.Lexicon = { define: () => null, shortGloss: s => s, withArticle: s => s, isLoaded: () => true };
global.esc = s => s || '';
global.UI = { escape: s => s || '', toast: () => {}, diacriticsBarHtml: () => '<button>á</button>' };
global.updateReaderWordColors = () => {};
global.updateSRSCounter = () => {};
global.awardXP = () => {};
global.ReviewLog = require('../../engine/reviewLog.js');
const SRS = require('../../engine/srs.js');

const DAY = 86400000;
const iso = t => new Date(t).toISOString();

console.log('--- Test 1: single FSRS schedule per word (no card.prod created) ---');
{
    const now = new Date();
    const fresh = { spanish: 'sol', english: 'sun', reviews: 0, ease: 2.5, interval: 0, lastReviewed: null, nextReview: iso(now) };
    const easy = SRS.scheduleCard(fresh, 'easy', now);
    assert.ok(easy.stability >= 3 && easy.prod === undefined, 'Easy grows single schedule without creating card.prod');
    console.log('[PASS] single schedule');
}

console.log('\n--- Test 2: normalizeCard folds legacy Dec 5–15 card.prod back onto the card ---');
{
    const now = Date.now();
    const withNewerProd = SRS.normalizeCard({
        spanish: 'perro', english: 'dog', reviews: 2, ease: 2.5, interval: 4, stability: 4, difficulty: 5, lapses: 1,
        lastReviewed: iso(now - 5 * DAY), nextReview: iso(now - DAY),
        prod: { reviews: 4, interval: 12, stability: 12, difficulty: 4.5, lapses: 3,
            lastReviewed: iso(now - DAY), nextReview: iso(now + 11 * DAY) }
    });
    assert.strictEqual(withNewerProd.prod, undefined, 'card.prod removed');
    assert.strictEqual(withNewerProd.interval, 12, 'fresher prod interval preserved');
    assert.strictEqual(withNewerProd.stability, 12, 'fresher prod stability preserved');
    assert.strictEqual(withNewerProd.lapses, 3, 'max lapses preserved');

    const withOlderProd = SRS.normalizeCard({
        spanish: 'gato', english: 'cat', reviews: 5, ease: 2.5, interval: 15, stability: 15, difficulty: 4, lapses: 0,
        lastReviewed: iso(now - DAY), nextReview: iso(now + 14 * DAY),
        prod: { reviews: 1, interval: 1, stability: 1, difficulty: 6, lapses: 2,
            lastReviewed: iso(now - 10 * DAY), nextReview: iso(now - 9 * DAY) }
    });
    assert.strictEqual(withOlderProd.prod, undefined, 'card.prod removed');
    assert.strictEqual(withOlderProd.interval, 15, 'newer card schedule kept');
    assert.strictEqual(withOlderProd.lapses, 2, 'max lapses still merged');
    console.log('[PASS] legacy card.prod migration');
}

console.log('\n--- Test 3: 2-way Target <-> English direction toggle & Type mode in both directions ---');
{
    const now = Date.now();
    const card = { spanish: 'mesa', english: 'table', reviews: 1, ease: 2.5, interval: 1, stability: 2, difficulty: 5, lapses: 0,
        lastReviewed: iso(now - 2 * DAY), nextReview: iso(now - DAY) };
    SRS.setDeck([card]);
    SRS.setReviewDirection('en-es');
    SRS.setReviewMode('type');
    SRS.startReviewSession(null, '', {});

    assert.strictEqual(SRS.getReviewDirection(), 'en-es', 'default English -> Spanish');
    assert.strictEqual(domElements['review-front'].textContent, 'table', 'English shown on front');
    assert.ok(domElements['review-type-diacritics'].innerHTML.includes('á'), 'diacritics shown when typing Spanish');

    // Type Spanish answer in en-es mode
    domElements['review-type-field'].value = 'mesa';
    SRS.checkTypedAnswer();
    assert.ok(domElements['review-type-field'].classes.has('correct'), 'typing target word graded correct');

    // Switch to Spanish -> English mid-card and re-render same card
    SRS.toggleReviewDirection();
    assert.strictEqual(SRS.getReviewDirection(), 'es-en', 'toggled to Spanish -> English');
    assert.strictEqual(domElements['review-front'].innerHTML, 'mesa', 'Spanish shown on front');
    assert.strictEqual(domElements['review-type-diacritics'].innerHTML, '', 'diacritics hidden when typing English');
    assert.strictEqual(domElements['dk-direction-es'].attrs['aria-pressed'], 'true');
    assert.strictEqual(domElements['dk-direction-en'].attrs['aria-pressed'], 'false');

    // Type English answer in es-en mode
    domElements['review-type-field'].value = 'table';
    SRS.checkTypedAnswer();
    assert.ok(domElements['review-type-field'].classes.has('correct'), 'typing English gloss graded correct');

    SRS.endReviewSession();
    SRS.setReviewMode('flip');
    SRS.setReviewDirection('en-es');
    console.log('[PASS] direction toggle & bidirectional Type mode');
}

console.log('\n--- Test 4: graduation checks the card single schedule ---');
{
    const weak = { spanish: 'agua', reviews: 6, stability: 90, interval: 90 };
    const strong = { spanish: 'agua', reviews: 6, stability: 200, interval: 200 };
    assert.strictEqual(SRS.maybeGraduate(Object.assign({}, weak)), false, 'under 180 days');
    SRS.setDeck([]);
    assert.strictEqual(SRS.maybeGraduate(Object.assign({}, strong)), true, 'graduates at 180+ days & 5+ reviews');
    console.log('[PASS] graduation');
}

console.log('\n--- Test 5: trouble words leave Review and come back fresh ---');
{
    const now = Date.now();
    const trouble = { spanish: 'llave', english: 'kee', reviews: 0, ease: 1.3, interval: 0, stability: 0.5, difficulty: 9, lapses: 8,
        lastReviewed: iso(now - DAY), nextReview: iso(now - 1) };
    const fine = { spanish: 'abrir', english: 'to open', reviews: 2, interval: 3, stability: 4, difficulty: 5, lapses: 7,
        lastReviewed: iso(now - 3 * DAY), nextReview: iso(now - 1) };
    SRS.setDeck([trouble, fine]);
    assert.ok(SRS.isTroubleWord(trouble) && !SRS.isTroubleWord(fine), '8 misses marks trouble word');
    assert.deepStrictEqual(SRS.dueQueue(SRS.getDeck(), now).map(c => c.spanish), ['abrir'], 'trouble words are not served');
    assert.deepStrictEqual(SRS.troubleWords().map(c => c.spanish), ['llave']);
    assert.ok(SRS.setCardTranslation('llave', '  key '), 'translation edited');
    assert.strictEqual(trouble.english, 'key');
    assert.ok(SRS.returnTroubleWord('llave'));
    assert.ok(!SRS.isTroubleWord(trouble) && trouble.lapses === 0 && trouble.reviews === 0 && !trouble.lastReviewed, 'fresh schedule');
    assert.ok(trouble.stability === undefined);
    assert.ok(SRS.isNewCard(trouble), 'back as a new word');
    assert.strictEqual(SRS.returnTroubleWord('abrir'), false, 'only trouble words come back this way');
    console.log('[PASS] trouble words');
}

console.log('\n[ALL PASS] Direction and trouble word tests passed.');
