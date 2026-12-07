/**
 * F10 Regression & Hardening Tests:
 * Workshop Hub, Grammar Driller, GrammarRunner, Vocabulary Driller, DrillInfo,
 * es-latam a1-bank parity, and Workshop CSS tokens.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../..');

function read(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// ---- Minimal DOM / Event harness ----
function createHarness() {
    const docListeners = new Map();
    const winListeners = new Map();
    const bodyChildren = [];
    const byId = new Map();
    let hiddenFlag = false;

    function addListener(map, type, fn) {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
    }
    function removeListener(map, type, fn) {
        if (map.has(type)) map.get(type).delete(fn);
    }
    function dispatch(map, type, event = {}) {
        const set = map.get(type);
        if (!set) return;
        for (const fn of Array.from(set)) fn(event);
    }

    function makeEl(tag = 'div', id = '') {
        const attrs = {};
        const classes = new Set();
        const elListeners = new Map();
        let _html = '';
        let _text = '';
        const el = {
            tagName: tag.toUpperCase(),
            id,
            dataset: {},
            style: {},
            value: '',
            disabled: false,
            offsetParent: {},
            offsetWidth: 100,
            offsetHeight: 40,
            parentNode: null,
            classList: {
                add: (...cs) => cs.forEach(c => classes.add(c)),
                remove: (...cs) => cs.forEach(c => classes.delete(c)),
                contains: c => classes.has(c),
                toggle: (c, force) => {
                    if (force === undefined) {
                        if (classes.has(c)) classes.delete(c); else classes.add(c);
                    } else if (force) classes.add(c); else classes.delete(c);
                }
            },
            get className() { return Array.from(classes).join(' '); },
            set className(v) {
                classes.clear();
                String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
            },
            get innerHTML() { return _html; },
            set innerHTML(v) { _html = String(v == null ? '' : v); },
            get textContent() { return _text; },
            set textContent(v) {
                _text = String(v == null ? '' : v);
                _html = _text
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;');
            },
            setAttribute(k, v) { attrs[k] = String(v); },
            getAttribute(k) { return k in attrs ? attrs[k] : null; },
            addEventListener(type, fn) { addListener(elListeners, type, fn); },
            removeEventListener(type, fn) { removeListener(elListeners, type, fn); },
            click() { dispatch(elListeners, 'click', { target: el, stopPropagation() {} }); },
            focus() {},
            remove() {
                const idx = bodyChildren.indexOf(el);
                if (idx >= 0) bodyChildren.splice(idx, 1);
                if (el.id && byId.get(el.id) === el) byId.delete(el.id);
                el.parentNode = null;
            },
            querySelector(sel) {
                const list = el.querySelectorAll(sel);
                if (list.length) return list[0];
                const mAttr = sel.match(/^\[([a-z0-9-]+)="([^"]+)"\]$/i);
                if (mAttr && _html.includes(`${mAttr[1]}="${mAttr[2]}"`)) return makeEl('button');
                const mId = sel.match(/^#([a-z0-9_-]+)$/i);
                if (mId && _html.includes(`id="${mId[1]}"`)) return makeEl('select');
                const mCls = sel.match(/^\.([a-z0-9_-]+)$/i);
                if (mCls && _html.includes(mCls[1])) return makeEl('div');
                return null;
            },
            querySelectorAll() { return []; },
            insertAdjacentHTML(pos, html) { _html += html; },
            appendChild(child) { child.parentNode = el; return child; },
            closest() { return null; }
        };
        if (id) byId.set(id, el);
        return el;
    }

    const document = {
        get hidden() { return hiddenFlag; },
        set hidden(v) { hiddenFlag = !!v; },
        body: {
            children: bodyChildren,
            appendChild(el) {
                el.parentNode = document.body;
                bodyChildren.push(el);
                if (el.id) byId.set(el.id, el);
                return el;
            },
            removeChild(el) {
                el.remove();
            },
            contains(el) {
                return bodyChildren.includes(el) || Array.from(byId.values()).includes(el);
            }
        },
        createElement(tag) { return makeEl(tag); },
        getElementById(id) { return byId.get(id) || null; },
        querySelector(sel) {
            if (sel === '.wp-overlay, .gd-rule-overlay') {
                return bodyChildren.find(c => c.classList.contains('wp-overlay') || c.classList.contains('gd-rule-overlay')) || null;
            }
            return null;
        },
        querySelectorAll() { return []; },
        addEventListener(type, fn) { addListener(docListeners, type, fn); },
        removeEventListener(type, fn) { removeListener(docListeners, type, fn); },
        dispatchEvent(evt) { dispatch(docListeners, evt.type, evt); }
    };

    const window = {
        addEventListener(type, fn) { addListener(winListeners, type, fn); },
        removeEventListener(type, fn) { removeListener(winListeners, type, fn); },
        dispatchEvent(evt) { dispatch(winListeners, evt.type, evt); }
    };

    return {
        document, window, makeEl, byId, bodyChildren,
        docListeners, winListeners,
        dispatchDoc: (type, evt) => dispatch(docListeners, type, evt),
        dispatchWin: (type, evt) => dispatch(winListeners, type, evt)
    };
}

async function run() {
    let passed = 0;
    function ok(cond, msg) {
        assert.strictEqual(Boolean(cond), true, msg);
        console.log('  [PASS]', msg);
        passed++;
    }

    // ---------------------------------------------------------
    // 1. DrillInfo: Escape listener cleanup & type="button"
    // ---------------------------------------------------------
    console.log('\n--- 1. DrillInfo Escape listener cleanup & a11y ---');
    {
        const h = createHarness();
        const ctx = vm.createContext({
            window: h.window,
            document: h.document,
            module: { exports: {} },
            console
        });
        vm.runInContext(read('engine/drillInfo.js'), ctx);
        const DrillInfo = ctx.window.DrillInfo;

        DrillInfo.open('grammar');
        const overlay = h.document.getElementById('drill-info-overlay');
        ok(overlay && overlay.innerHTML.includes('type="button" class="wp-close"'), 'DrillInfo close button has type="button"');
        ok((h.docListeners.get('keydown') || new Set()).size === 1, 'DrillInfo registers 1 Escape listener on open');

        DrillInfo.close();
        ok((h.docListeners.get('keydown') || new Set()).size === 0, 'DrillInfo.close() detaches Escape listener (zero leak)');

        DrillInfo.open('vocabulary');
        DrillInfo.open('grammar');
        ok((h.docListeners.get('keydown') || new Set()).size === 1, 'Re-opening DrillInfo does not stack Escape listeners');
        h.dispatchDoc('keydown', { key: 'Escape' });
        ok((h.docListeners.get('keydown') || new Set()).size === 0 && !h.document.getElementById('drill-info-overlay'),
            'Escape closes DrillInfo and detaches listener');
    }

    // ---------------------------------------------------------
    // 2. Workshop Hub: stops active driller on open(), hidden guard, type="button"
    // ---------------------------------------------------------
    console.log('\n--- 2. Workshop Hub lifecycle & a11y ---');
    {
        const h = createHarness();
        const drillsSection = h.makeEl('section', 'drills');
        const drillsRoot = h.makeEl('div', 'drills-root');
        let grammarStopped = 0;
        let grammarRendered = 0;
        let vocabStopped = 0;
        let vocabRendered = 0;
        let currentCourse = 'es-latam';

        const ctx = vm.createContext({
            window: h.window,
            document: h.document,
            module: { exports: {} },
            console,
            Lang: {
                code: () => currentCourse,
                baseCode: () => currentCourse.split('-')[0],
                set: c => { currentCourse = c; }
            },
            LearnerPath: { currentLevel: () => 'B1' },
            GrammarDriller: {
                render: () => { grammarRendered++; },
                stop: () => { grammarStopped++; }
            },
            VocabularyDriller: {
                render: () => { vocabRendered++; },
                stop: () => { vocabStopped++; }
            },
            UI: { showLoading() {}, hideLoading() {} },
            Promise
        });
        vm.runInContext(read('engine/workshop.js'), ctx);
        const Workshop = ctx.window.Workshop;

        Workshop.render();
        ok(drillsRoot.innerHTML.includes('<button type="button" class="wk-card"'), 'Workshop picker cards have type="button"');

        // Open vocabulary, then directly open grammar -> vocabulary.stop() must be called
        await Workshop.open('vocabulary');
        ok(vocabStopped === 0, 'Opening first driller does not call stop()');
        await Workshop.open('grammar');
        ok(vocabStopped === 1, 'Workshop.open() stops previous active driller before switching');

        // Switch language while #drills is hidden -> stops active driller, does NOT re-render in background
        const prevGrammarRenders = grammarRendered;
        drillsSection.classList.add('hidden');
        currentCourse = 'hu';
        h.dispatchDoc('language-changed', {});
        ok(grammarStopped === 1, 'language-changed stops active driller');
        ok(grammarRendered === prevGrammarRenders, 'language-changed skips background render while #drills is hidden');
    }

    // ---------------------------------------------------------
    // 3. GrammarDriller: offline retry, fill-blank english, no es-es fallback, escaping
    // ---------------------------------------------------------
    console.log('\n--- 3. GrammarDriller offline resilience, fill-blank english & rule modal ---');
    {
        const h = createHarness();
        const root = h.makeEl('div', 'grammar-driller-root');
        let currentCourse = 'es-latam';
        let online = false;
        let requestedPaths = [];

        const ctx = vm.createContext({
            window: h.window,
            document: h.document,
            navigator: { get onLine() { return online; } },
            console,
            Promise,
            Lang: {
                code: () => currentCourse,
                baseCode: () => currentCourse.split('-')[0],
                content: p => `content/${currentCourse}/${p}`
            },
            Content: {
                json: async (p) => {
                    requestedPaths.push(p);
                    if (!online) throw new Error('offline');
                    if (p.endsWith('skill-registry.json')) {
                        return {
                            skills: {
                                'ser-vs-estar': { kind: 'grammar', level: 'A1', family: 'verbs', title: 'ser vs estar', taught_in: 'a1-ser-estar' }
                            }
                        };
                    }
                    if (p.endsWith('grammar-index.json')) {
                        return {
                            bySkill: {
                                'ser-vs-estar': [{ id: 'ex1', ref: 'exercises/a1/a1-01.json', type: 'fill-blank' }]
                            },
                            titles: {}
                        };
                    }
                    if (p.endsWith('a1-bank.json')) return { modules: [], items: [] };
                    if (p.endsWith('a1-01.json')) {
                        return {
                            exercises: [{
                                id: 'ex1',
                                type: 'fill-blank',
                                sentence: 'Yo ___ estudiante.',
                                answer: 'soy',
                                english: 'I am a student.',
                                explanation: 'Identity uses ser.'
                            }]
                        };
                    }
                    throw new Error('not found');
                }
            },
            GrammarRunner: {
                lastExercise: null,
                render(el, opts) {
                    this.lastExercise = opts.exercise;
                }
            },
            LearnerModel: {
                troubleSkills: async () => [],
                weakSkills: async () => []
            },
            DrillInfo: { buttonHtml: () => '', attach: () => {} }
        });

        vm.runInContext(read('engine/drills/grammar.js') + '\n;this.GrammarDriller = GrammarDriller;', ctx);
        const GrammarDriller = ctx.GrammarDriller;

        // Offline initial load -> shows offline state, does NOT poison cache
        await GrammarDriller.render(root);
        ok(root.innerHTML.includes('Grammar index unavailable offline'), 'GrammarDriller shows explicit offline UI when uncached');

        // Reconnect and retry -> loads cleanly and passes english on fill-blank
        online = true;
        await GrammarDriller.render(root, { skill: 'ser-vs-estar', autoStart: true });
        ok(ctx.GrammarRunner.lastExercise && ctx.GrammarRunner.lastExercise.english === 'I am a student.',
            'GrammarDriller recovers after reconnect and preserves fill-blank english for 2nd hint');

        // Check static guarantees on grammar.js source
        const gSrc = read('engine/drills/grammar.js');
        ok(!gSrc.includes("content/es-es/' + ref"), 'GrammarDriller rule modal no longer falls back from es-latam to es-es');
        ok(gSrc.includes("overlay.className = 'wp-overlay gd-rule-overlay'"), 'GrammarDriller rule modal carries .wp-overlay for Android Back');
        ok(gSrc.includes('aria-labelledby', 'gd-rule-title'), 'GrammarDriller rule modal has aria-labelledby');
        ok(gSrc.includes('aria-label="Search grammar skills"'), 'GrammarDriller skill search has aria-label');
        ok(gSrc.includes('_escapeHtml(stat.distractors[0])') && gSrc.includes('_escapeHtml(item.distractorTitle)'),
            'GrammarDriller escapes distractor titles in results');
    }

    // ---------------------------------------------------------
    // 4. GrammarRunner: whitespace norm, modal keydown guard, sentence-order unpick, a11y
    // ---------------------------------------------------------
    console.log('\n--- 4. GrammarRunner keydown modal guard, normalisation & a11y ---');
    {
        const grSrc = read('engine/drills/grammar-runner.js');
        ok(grSrc.includes(".replace(/\\s+/g, ' ')"), 'GrammarRunner._normalise() collapses internal multiple spaces');
        ok(grSrc.includes("document.querySelector('.wp-overlay, .gd-rule-overlay')"),
            'GrammarRunner keydown handler ignores Enter/1-4 while modal overlay is open');
        ok(grSrc.includes("Tap all sentences in order first."),
            'GrammarRunner sentence-order guards incomplete Check');
        ok(grSrc.includes('data-orig-text=') && grSrc.includes('order.splice(pos, 1)'),
            'GrammarRunner sentence-order supports unpicking and renumbering');
        ok(grSrc.includes('aria-label="Type the missing word"') && grSrc.includes('aria-label="Type the corrected sentence"'),
            'GrammarRunner inputs carry aria-label');
        ok(grSrc.includes('moreInfo.example.hu || moreInfo.example.target || moreInfo.example.es'),
            'GrammarRunner _moreInfoHtml supports non-Hungarian example fields');
    }

    // ---------------------------------------------------------
    // 5. VocabularyDriller: offline Lexicon catch, stop() credits SRS, visibility pause, -ni gate, decoy dedup
    // ---------------------------------------------------------
    console.log('\n--- 5. VocabularyDriller offline, lifecycle, HU/ES parity & decoy dedup ---');
    {
        const h = createHarness();
        const root = h.makeEl('div', 'vocabulary-driller-root');
        let currentCourse = 'es-latam';
        let online = false;
        let credited = [];

        const ctx = vm.createContext({
            window: h.window,
            document: h.document,
            navigator: { get onLine() { return online; } },
            console,
            Promise,
            setInterval,
            clearInterval,
            creditPractice: (res) => { credited.push(...res); },
            Lang: {
                code: () => currentCourse,
                baseCode: () => currentCourse.split('-')[0],
                name: () => currentCourse === 'hu' ? 'Hungarian' : 'Spanish',
                content: p => `content/${currentCourse}/${p}`,
                targetText: p => p.spanish || p.hungarian || p.target || ''
            },
            Lexicon: {
                load: async () => { if (!online) throw new Error('offline lexicon'); },
                lookup: () => ({ readings: [] })
            },
            Content: {
                json: async (p) => {
                    if (!online) throw new Error('offline content');
                    if (p.endsWith('decks.json')) {
                        return {
                            words: {
                                'perro': { en: 'dog', pos: 'noun' },
                                'el perro': { en: 'the dog', pos: 'noun' },
                                'gato': { en: 'cat', pos: 'noun' },
                                'casa': { en: 'house', pos: 'noun' },
                                'mesa': { en: 'table', pos: 'noun' },
                                'mini': { en: 'mini', pos: 'adjective' }
                            },
                            decks: [{ kind: 'lesson', level: 'B1', lemmas: ['perro', 'gato', 'casa', 'mesa', 'mini'] }]
                        };
                    }
                    if (p.endsWith('translation-index.json')) {
                        return {
                            pairs: [
                                { id: 'p1', spanish: 'El perro corre por el parque grande.', english: 'The dog runs through the big park.' },
                                { id: 'p2', spanish: 'Mi amigo tiene una casa muy grande.', english: 'My friend has a very big house.' }
                            ]
                        };
                    }
                    if (p.endsWith('word-lesson-index.json')) return { byLemma: {} };
                    return {};
                }
            },
            GrammarRunner: {
                lastOpts: null,
                render(el, opts) { this.lastOpts = opts; }
            },
            DrillInfo: { buttonHtml: () => '', attach: () => {} }
        });

        vm.runInContext(read('engine/drills/vocabulary.js'), ctx);
        const VocabularyDriller = ctx.window.VocabularyDriller;

        // Offline load -> must NOT throw unhandled rejection, must render offline Retry UI
        await VocabularyDriller.render(root);
        ok(root.innerHTML.includes('Vocabulary unavailable offline'), 'VocabularyDriller catches offline Lexicon/Content failure cleanly');

        // Reconnect -> recovers cleanly
        online = true;
        await VocabularyDriller.render(root);
        ok(root.innerHTML.includes('Vocabulary Practice') && !root.innerHTML.includes('unavailable offline'),
            'VocabularyDriller recovers cleanly after reconnect');

        // Hungarian -ni fallback must NOT match Spanish 'mini' -> 'mi'
        const miniOcc = VocabularyDriller._getOccurrences({ lemma: 'mini' });
        ok(miniOcc.length === 0, 'Hungarian -ni infinitive fallback does not trigger for Spanish ("mini" != "mi")');

        // Word decoys must not duplicate form after article stripping ('el perro' -> 'perro')
        for (let i = 0; i < 20; i++) {
            const ex = VocabularyDriller._buildExerciseFor({ lemma: 'perro', en: 'dog', pos: 'noun' });
            if (ex && ex.kind === 'multiple-choice' && ex.options) {
                const lowerOpts = ex.options.map(o => o.toLowerCase());
                assert.strictEqual(new Set(lowerOpts).size, lowerOpts.length,
                    'Duplicate option found after decoy cleaning: ' + JSON.stringify(ex.options));
            }
        }
        ok(true, 'VocabularyDriller word decoys deduplicate after article stripping (no duplicate "perro")');

        // stop() must credit pending SRS outcomes
        await VocabularyDriller.render(root, { words: [{ lemma: 'perro', en: 'dog', pos: 'noun' }] });
        ok(ctx.GrammarRunner.lastOpts && typeof ctx.GrammarRunner.lastOpts.onResult === 'function',
            'VocabularyDriller launches scoped word session');
        ctx.GrammarRunner.lastOpts.onResult(false, { question: 'q', correct: 'dog', user: 'cat' });
        VocabularyDriller.stop();
        ok(credited.length === 1 && credited[0].lemma === 'perro' && credited[0].rating === 'again',
            'VocabularyDriller.stop() credits pending SRS outcomes on exit');

        // Source checks for visibilitychange pause, autoStart reset, recall english, escaping
        const vSrc = read('engine/drills/vocabulary.js');
        ok(vSrc.includes("document.addEventListener('visibilitychange', _visibilityListener)"),
            'VocabularyDriller pauses Timed mode on visibilitychange');
        ok(vSrc.includes('_missedDetails = [];') && vSrc.includes('english: m.english ||'),
            'VocabularyDriller resets _missedDetails on autoStart and passes english on _buildRecall');
        ok(vSrc.includes('_escapeHtml(lessonInfo.label)'), 'VocabularyDriller escapes lessonInfo.label');
    }

    // ---------------------------------------------------------
    // 6. Content parity (es-latam a1-bank.json) & CSS tokens
    // ---------------------------------------------------------
    console.log('\n--- 6. es-latam a1-bank parity & workshop.css tokens ---');
    {
        const bank = JSON.parse(read('content/es-latam/drills/grammar/a1-bank.json'));
        const item147 = bank.items.find(i => i.id === 'ES-A1-147');
        ok(item147 && !item147.options.includes('vivís'), 'es-latam a1-bank ES-A1-147 has no vosotros form "vivís"');

        const cocheHits = bank.items.filter(i => /\bcoches?\b/i.test([i.prompt, ...(i.options || []), i.answer].join(' ')));
        ok(cocheHits.length === 0, 'es-latam a1-bank has zero Spain-regional coche/coches leaks');

        const css = read('styles/workshop.css');
        ok(!css.includes('var(--primary-subtle'), 'styles/workshop.css has no undefined --primary-subtle references');
        ok(!css.includes(':root:not([data-theme="light"]) .wk-badge'),
            'styles/workshop.css uses explicit [data-theme="dark"] for .wk-badge');
    }

    console.log(`\n=== ALL F10 WORKSHOP & DRILLER TESTS PASSED (${passed} assertions) ===`);
}

run().catch(err => {
    console.error('F10 test failed:', err);
    process.exit(1);
});
