#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '../..');
let passed = 0;

function check(name, fn) {
    try {
        fn();
        passed++;
    } catch (err) {
        console.error(`FAIL: ${name}\n  ${err.message}`);
        process.exit(1);
    }
}
async function checkAsync(name, fn) {
    try {
        await fn();
        passed++;
    } catch (err) {
        console.error(`FAIL: ${name}\n  ${err.message}`);
        process.exit(1);
    }
}

// Lightweight zero-dependency mock DOM for executing WritingDriller,
// TranslationDriller, and TranslationRunner in Node without jsdom.
function createMockEl(tag = 'div', attrs = {}) {
    const listeners = {};
    const attrMap = Object.assign({}, attrs);
    const el = {
        tagName: tag.toUpperCase(),
        _innerHTML: '',
        textContent: '',
        value: '',
        disabled: false,
        style: {},
        dataset: {},
        classList: {
            _set: new Set((attrs.class || '').split(/\s+/).filter(Boolean)),
            add(c) { this._set.add(c); },
            remove(c) { this._set.delete(c); },
            toggle(c, force) {
                if (force === undefined) {
                    if (this._set.has(c)) this._set.delete(c);
                    else this._set.add(c);
                } else if (force) this._set.add(c);
                else this._set.delete(c);
            },
            contains(c) { return this._set.has(c); }
        },
        _children: [],
        get innerHTML() { return this._innerHTML; },
        set innerHTML(html) {
            this._innerHTML = String(html || '');
            this._children = parseMockChildren(this._innerHTML);
        },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrMap, k) ? attrMap[k] : null; },
        setAttribute(k, v) { attrMap[k] = String(v); },
        removeAttribute(k) { delete attrMap[k]; },
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        dispatchEvent(ev) {
            const list = listeners[ev.type] || [];
            list.forEach(fn => fn(ev));
        },
        click() {
            if (this.disabled) return;
            this.dispatchEvent({ type: 'click', preventDefault() {}, target: this });
        },
        focus() {},
        querySelector(sel) {
            return this.querySelectorAll(sel)[0] || null;
        },
        querySelectorAll(sel) {
            const out = [];
            const visit = (nodes) => {
                for (const c of nodes) {
                    if (matchesSelector(c, sel)) out.push(c);
                    if (c._children && c._children.length) visit(c._children);
                }
            };
            visit(this._children);
            return out;
        }
    };
    return el;
}

function parseMockChildren(html) {
    const nodes = [];
    const tagRe = /<(button|div|input|textarea|select|option|p|span|h[1-6])([^>]*)>/gi;
    let m;
    while ((m = tagRe.exec(html)) !== null) {
        const tag = m[1];
        const rawAttrs = m[2] || '';
        const attrs = {};
        const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
        let am;
        while ((am = attrRe.exec(rawAttrs)) !== null) {
            attrs[am[1]] = am[2] !== undefined ? am[2] : '';
        }
        const el = createMockEl(tag, attrs);
        if (attrs.value !== undefined) el.value = attrs.value;
        Object.keys(attrs).forEach(k => {
            if (k.startsWith('data-')) {
                const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
                el.dataset[camel] = attrs[k];
            }
        });
        nodes.push(el);
    }
    return nodes;
}

function matchesSelector(el, sel) {
    const s = sel.trim();
    if (s.startsWith('#')) {
        const id = s.slice(1).split(/\s+/)[0];
        return el.getAttribute('id') === id;
    }
    if (s.startsWith('.')) {
        const cls = s.slice(1).split(/[:.\s]/)[0];
        return el.classList.contains(cls);
    }
    const attrM = s.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
    if (attrM) {
        const val = el.getAttribute(attrM[1]);
        if (attrM[2] !== undefined) return val === attrM[2];
        return val !== null;
    }
    if (s === 'option') return el.tagName === 'OPTION';
    return false;
}

function makeSandbox(langCode = 'es-latam') {
    let currentLang = langCode;
    const docListeners = {};
    const winListeners = {};
    const storage = new Map();
    const drillHistoryCalls = [];
    const xpCalls = [];
    const root = createMockEl('div', { id: 'root' });

    const document = {
        hidden: false,
        body: { contains: () => true },
        createElement: (tag) => createMockEl(tag),
        getElementById: (id) => (id === 'root' ? root : root.querySelector('#' + id)),
        querySelector: () => null,
        addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
        dispatchEvent: (ev) => { (docListeners[ev.type] || []).forEach(fn => fn(ev)); }
    };
    const window = {
        addEventListener: (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); }
    };

    const sandbox = {
        window,
        document,
        localStorage: {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: (k) => storage.delete(k)
        },
        AbortController,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        console,
        Date,
        Math,
        Array,
        Object,
        String,
        Number,
        Boolean,
        Map,
        Set,
        RegExp,
        JSON,
        Promise,
        UI: {
            escape: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
            diacriticsBarHtml: (sel) => `<div class="diacritics-bar" data-target="${sel}"></div>`,
            toast: () => {}
        },
        Lang: {
            code: () => currentLang,
            baseCode: () => currentLang.split('-')[0],
            name: () => (currentLang === 'hu' ? 'Hungarian' : 'Spanish'),
            content: (p) => `content/${currentLang}/${p}`,
            targetText: (pair) => pair.target || pair.spanish || pair.hungarian || '',
            profile: () => ({ informalTextingNote: '' }),
            diacritics: () => ({ a: ['á'], e: ['é'] }),
            openers: () => ({ q: '¿' }),
            setCode: (c) => { currentLang = c; }
        },
        DrillInfo: { buttonHtml: () => '', attach: () => {} },
        TaughtWords: { load: async () => {} },
        DrillHistory: { record: (id, data) => drillHistoryCalls.push({ id, data }) },
        XP: { award: (pts, src) => xpCalls.push({ pts, src }) },
        LearnerModel: {
            unverifiedCompetencies: async () => [],
            recordAssessment: () => {},
            recordProduction: () => {},
            verifyCompetency: () => {}
        },
        Content: { json: async () => ({}) },
        LocalGrader: {
            grade: (text) => ({
                overallScore: 72,
                dimensions: { grammar: 0.7, vocabulary: 0.75 },
                errors: [],
                feedback: { strengths: ['Clear attempt'], priorities: ['Watch accents'] },
                localStats: { wordCount: text.split(/\s+/).length, sentenceCount: 1, avgSentenceLength: 5 },
                aiEvaluated: false,
                offline: true
            }),
            gradeConversation: () => ({
                overallScore: 78,
                feedback: { strengths: ['Completed exchange'], priorities: ['Check endings'] },
                errors: [],
                examinerFeedback: 'Offline exchange feedback.',
                aiEvaluated: false,
                offline: true
            }),
            validateTurn: () => ({ valid: true, feedback: 'ok' }),
            attributeErrorsToTurns: () => ({ byTurn: [] }),
            turnFeedbackNote: () => null
        },
        _drillHistoryCalls: drillHistoryCalls,
        _xpCalls: xpCalls,
        _root: root
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    return { sandbox, document, root };
}

function loadScript(sandbox, relPath, exportName) {
    const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    vm.runInContext(code + (exportName ? `\nglobalThis.${exportName} = ${exportName};` : ''), sandbox, { filename: relPath });
}

(async function main() {
    // ------------------------------------------------------------
    // 1. TranslationRunner contracts
    // ------------------------------------------------------------
    {
        const { sandbox, root } = makeSandbox('hu');
        loadScript(sandbox, 'engine/drills/translation-runner.js', 'TranslationRunner');

        let resultCalls = 0;
        let lastResult = null;
        sandbox.TranslationRunner.render(root, {
            exercise: { prompt: 'Good morning', model: 'Jó reggelt', promptLabel: 'English → Hungarian', direction: 'en-es', placeholder: 'Translate to Hungarian…' },
            onResult: (ok) => { resultCalls++; lastResult = ok; },
            onNext: () => {}
        });

        check('TranslationRunner en-es sets lang="en" on source, lang="hu" on input, shows diacritics', () => {
            assert.strictEqual(root.querySelector('.td-source').getAttribute('lang'), 'en');
            assert.strictEqual(root.querySelector('.td-input').getAttribute('lang'), 'hu');
            assert.ok(root.querySelector('.td-input').getAttribute('aria-label'));
            assert.ok(root.querySelector('.diacritics-bar'), 'Expected diacritics bar for en-es');
            assert.strictEqual(root.querySelector('[data-action="check"]').getAttribute('type'), 'button');
        });

        check('TranslationRunner reveal sets model lang, disables self-rate buttons on click, single onResult', () => {
            root.querySelector('[data-action="check"]').click();
            const modelWrap = root.querySelector('.td-model-wrap');
            assert.ok(modelWrap.innerHTML.includes('lang="hu"'), 'Expected lang="hu" on .td-model');
            const gotBtn = root.querySelector('[data-action="got-it"]');
            const notBtn = root.querySelector('[data-action="not-quite"]');
            assert.ok(gotBtn && notBtn);
            assert.strictEqual(gotBtn.getAttribute('type'), 'button');
            assert.strictEqual(notBtn.getAttribute('type'), 'button');
            gotBtn.click();
            notBtn.click();
            assert.strictEqual(gotBtn.disabled, true);
            assert.strictEqual(notBtn.disabled, true);
            assert.strictEqual(resultCalls, 1);
            assert.strictEqual(lastResult, true);
        });

        check('TranslationRunner es-en sets lang="hu" on source, lang="en" on input, hides diacritics', () => {
            sandbox.TranslationRunner.render(root, {
                exercise: { prompt: 'Jó reggelt', model: 'Good morning', promptLabel: 'Hungarian → English', direction: 'es-en', placeholder: 'Translate to English…' },
                onResult: () => {},
                onNext: () => {}
            });
            assert.strictEqual(root.querySelector('.td-source').getAttribute('lang'), 'hu');
            assert.strictEqual(root.querySelector('.td-input').getAttribute('lang'), 'en');
            assert.strictEqual(root.querySelector('.diacritics-bar'), null);
            assert.strictEqual(typeof sandbox.TranslationRunner.stop, 'function');
            sandbox.TranslationRunner.stop();
        });
    }

    // ------------------------------------------------------------
    // 2. TranslationDriller contracts (B2/C1, offline Retry, handleBack, language-changed)
    // ------------------------------------------------------------
    {
        const { sandbox, document, root } = makeSandbox('es-latam');
        loadScript(sandbox, 'engine/drills/translation-runner.js', 'TranslationRunner');
        loadScript(sandbox, 'engine/drills/translation.js', 'TranslationDriller');

        let failOnce = true;
        sandbox.Content.json = async () => {
            if (failOnce) {
                failOnce = false;
                throw new Error('Offline');
            }
            return {
                pairs: [
                    { level: 'A1', topic: 'Greetings', english: 'Hello', target: 'Hola' },
                    { level: 'B2', topic: 'Debate', english: 'However', target: 'Sin embargo' },
                    { level: 'C1', topic: 'Essay', english: 'Nevertheless', target: 'No obstante' }
                ]
            };
        };

        await checkAsync('TranslationDriller offline failure shows Retry UI and does not poison cache', async () => {
            await sandbox.TranslationDriller.render(root);
            const retryBtn = root.querySelector('[data-action="retry-load"]');
            assert.ok(retryBtn, 'Expected offline Retry button');
            retryBtn.click();
            await new Promise(r => setTimeout(r, 15));
            assert.ok(root.innerHTML.includes('value="B2"'), 'Expected B2 option in #td-level');
            assert.ok(root.innerHTML.includes('value="C1"'), 'Expected C1 option in #td-level');
            assert.strictEqual(sandbox.TranslationDriller.handleBack(), false);
        });

        await checkAsync('TranslationDriller starts session, handleBack returns to Settings, language-changed resets', async () => {
            root.querySelector('[data-action="start"]').click();
            assert.ok(root.querySelector('.gd-exercise'));
            assert.strictEqual(sandbox.TranslationDriller.handleBack(), true);
            assert.ok(root.querySelector('#td-level'), 'handleBack should return to Settings');
            document.dispatchEvent({ type: 'language-changed' });
            assert.strictEqual(sandbox.TranslationDriller.handleBack(), false);
        });
    }

    // ------------------------------------------------------------
    // 3. WritingDriller contracts (offline retry, diacritics, keyboard cards, fallback grading, handleBack)
    // ------------------------------------------------------------
    {
        const { sandbox, document, root } = makeSandbox('es-latam');
        loadScript(sandbox, 'engine/drills/translation-runner.js', 'TranslationRunner');
        loadScript(sandbox, 'engine/drills/translation.js', 'TranslationDriller');
        loadScript(sandbox, 'engine/drills/writing.js', 'WritingDriller');

        let failContent = true;
        sandbox.Content.json = async (p) => {
            if (failContent) throw new Error('Offline');
            if (p.includes('writing-prompts')) {
                return {
                    prompts: [{
                        id: 'p1', cefrLevel: 'B1', targetWords: 80, title: 'Mi fin de semana',
                        prompt: 'Describe tu último fin de semana.', targetSkills: ['preterite']
                    }]
                };
            }
            if (p.includes('writing-exchanges')) {
                return {
                    scenarios: [{
                        id: 'ex1', cefrLevel: 'A1', title: 'Café', titleEn: 'Cafe',
                        situation: 'En el café', situationEn: 'At the cafe',
                        roleplay: { interlocutorRole: 'Mesero', interlocutorRoleEn: 'Waiter', learnerRole: 'Cliente', learnerRoleEn: 'Customer' },
                        turns: [{ turnIndex: 0, interlocutorPrompt: '¿Qué desea?', learnerCue: 'Pide un café', learnerCueEn: 'Order a coffee' }]
                    }]
                };
            }
            return { pairs: [] };
        };

        await checkAsync('WritingDriller offline load shows Retry UI without cache poisoning', async () => {
            await sandbox.WritingDriller.render(root);
            await new Promise(r => setTimeout(r, 10));
            const body = root.querySelector('#wr-studio-body');
            assert.ok(body.innerHTML.includes('data-action="retry-prompts"'), 'Expected Retry button for prompts');
            assert.ok(root.innerHTML.includes('role="tabpanel"'), 'Expected role="tabpanel" on #wr-studio-body');
            failContent = false;
            body.querySelector('[data-action="retry-prompts"]').click();
            await new Promise(r => setTimeout(r, 20));
            const card = body.querySelector('[data-select-prompt="p1"]');
            assert.ok(card, 'Expected prompt card after retry');
            assert.strictEqual(card.getAttribute('role'), 'button');
            assert.strictEqual(card.getAttribute('tabindex'), '0');
        });

        await checkAsync('WritingDriller editor has diacritics bar, target lang, inline Clear confirm, offline fallback & handleBack', async () => {
            const body = root.querySelector('#wr-studio-body');
            const card = body.querySelector('[data-select-prompt="p1"]');
            card.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {} });
            const ta = body.querySelector('.sp-writing-textarea');
            assert.ok(ta, 'Expected writing textarea after Enter on prompt card');
            assert.strictEqual(ta.getAttribute('lang'), 'es');
            assert.ok(ta.getAttribute('aria-label'));
            assert.ok(body.innerHTML.includes('diacritics-bar'), 'Expected diacritics bar in Written Production');

            // Two-step inline Clear confirm
            ta.value = 'Fui al parque con mis amigos.';
            ta.dispatchEvent({ type: 'input' });
            const clearBtn = body.querySelector('[data-action="clear-draft"]');
            clearBtn.click();
            assert.strictEqual(clearBtn.textContent, 'Confirm clear?');
            assert.strictEqual(ta.value, 'Fui al parque con mis amigos.');
            clearBtn.click();
            assert.strictEqual(ta.value, '');

            // Offline local fallback grading
            ta.value = 'El sábado fui al parque con mis amigos y comimos tacos.';
            ta.dispatchEvent({ type: 'input' });
            body.querySelector('[data-action="submit-grade"]').click();
            await new Promise(r => setTimeout(r, 20));
            assert.ok(body.innerHTML.includes('sp-offline-notice'), 'Expected offline grading notice on local fallback');
            assert.ok(sandbox._drillHistoryCalls.some(c => c.id === 'writing'), 'Expected DrillHistory record');
            assert.ok(sandbox._xpCalls.some(c => c.src === 'writing-driller'), 'Expected XP award');

            assert.strictEqual(sandbox.WritingDriller.handleBack(), true);
            await new Promise(r => setTimeout(r, 10));
            assert.strictEqual(sandbox.WritingDriller.handleBack(), false);
        });

        await checkAsync('WritingDriller Written Exchange fallback grading records persistence, offline notice, and responsive grid', async () => {
            await sandbox.WritingDriller.render(root, { scenarioId: 'ex1' });
            const body = root.querySelector('#wr-studio-body');
            body.querySelector('[data-action="start-exchange"]').click();
            const input = body.querySelector('#wr-exchange-input');
            assert.strictEqual(input.getAttribute('lang'), 'es');
            input.value = 'Quiero un café con leche por favor.';
            input.dispatchEvent({ type: 'input' });
            const prevXp = sandbox._xpCalls.length;
            body.querySelector('[data-action="submit-exchange-turn"]').click();
            await new Promise(r => setTimeout(r, 20));
            assert.ok(body.innerHTML.includes('sp-offline-notice'), 'Expected offline notice on Exchange Debrief');
            assert.ok(body.innerHTML.includes('sp-feedback-cols'), 'Expected responsive .sp-feedback-cols on Exchange Debrief');
            assert.ok(sandbox._xpCalls.length > prevXp, 'Expected XP awarded on Exchange local fallback');
            assert.strictEqual(sandbox.WritingDriller.handleBack(), true);
            document.dispatchEvent({ type: 'language-changed' });
            assert.strictEqual(sandbox.WritingDriller.handleBack(), false);
        });
    }

    // ------------------------------------------------------------
    // 4. Source, CSS, init.js & Content parity contracts
    // ------------------------------------------------------------
    const writingSrc = fs.readFileSync(path.join(ROOT, 'engine/drills/writing.js'), 'utf8');
    const runnerSrc = fs.readFileSync(path.join(ROOT, 'engine/drills/translation-runner.js'), 'utf8');
    const translationSrc = fs.readFileSync(path.join(ROOT, 'engine/drills/translation.js'), 'utf8');
    const initSrc = fs.readFileSync(path.join(ROOT, 'engine/init.js'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'styles/workshop.css'), 'utf8');

    check('writing.js has no confirm()/alert(), no Lang.contentFallback, no inline grid-template-columns', () => {
        assert.ok(!/\bconfirm\s*\(/.test(writingSrc), 'Found native confirm() in writing.js');
        assert.ok(!/\balert\s*\(/.test(writingSrc), 'Found native alert() in writing.js');
        assert.ok(!writingSrc.includes('contentFallback'), 'Found es-latam -> es-es contentFallback in writing.js');
        assert.ok(!writingSrc.includes('grid-template-columns'), 'Found inline grid-template-columns in writing.js');
    });

    check('translation-runner.js guards Enter against open overlays and disables self-rate buttons', () => {
        assert.ok(runnerSrc.includes('.wp-overlay:not(.hidden)'));
        assert.ok(runnerSrc.includes('gotBtn.disabled = true') && runnerSrc.includes('notBtn.disabled = true'));
    });

    check('translation.js wires visibilitychange pause/resume and uses _seen for progress', () => {
        assert.ok(translationSrc.includes("addEventListener('visibilitychange'"));
        assert.ok(translationSrc.includes('_seen / Math.max(1, _queue.length)'));
    });

    check('init.js wires WritingDriller.handleBack()', () => {
        assert.ok(initSrc.includes("Workshop.activeDriller() === 'writing'") && initSrc.includes('WritingDriller.handleBack()'));
    });

    check('workshop.css removes .wr-exchange-card hover lift and unscoped light-mode-breaking selectors', () => {
        const hoverBlock = cssSrc.match(/\.wr-exchange-card:hover\s*\{[^}]*\}/);
        assert.ok(hoverBlock && !hoverBlock[0].includes('translateY'), '.wr-exchange-card:hover must not have translateY');
        for (const cls of ['.sp-writing-textarea', '.sp-prompt-detail-card', '.sp-results-score-card', '.sp-dim-card', '.sp-feedback-col', '.sp-error-card']) {
            assert.ok(!cssSrc.includes(`:root:not([data-theme="light"]) ${cls}`), `Unscoped :root:not([data-theme="light"]) ${cls} found`);
        }
        assert.ok(/prefers-reduced-motion:\s*reduce[\s\S]*?\.sp-pulsing-circle/.test(cssSrc));
    });

    check('es-latam writing-prompts & writing-exchanges have zero vosotros and zero Spain-regional vocab', () => {
        const vosRe = /(^|[^a-záéíóúüñ])(vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|sois|estáis|tenéis|podéis|queréis|hacéis|vais|sabéis|decís|habláis|coméis|vivís|habéis)(?=[^a-záéíóúüñ]|$)/i;
        const spainRe = /(^|[^a-záéíóúüñ])(zumo|coche|coches|ordenador|ordenadores|móvil|móviles|patata|patatas|billete|billetes|camarero|camarera|salón|aparcar|enfadado|enfadada)(?=[^a-záéíóúüñ]|$)/i;
        for (const f of ['content/es-latam/writing-prompts.json', 'content/es-latam/writing-exchanges.json']) {
            const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
            assert.strictEqual(vosRe.exec(raw), null, `Found vosotros in ${f}`);
            assert.strictEqual(spainRe.exec(raw), null, `Found Spain vocab in ${f}`);
        }
    });

    check('All 3 courses have B2 and C1 pairs in translation-index.json', () => {
        for (const lang of ['es-es', 'es-latam', 'hu']) {
            const idx = JSON.parse(fs.readFileSync(path.join(ROOT, `content/${lang}/indexes/translation-index.json`), 'utf8'));
            assert.ok(idx.pairs.some(p => p.level === 'B2'), `Expected B2 pairs in ${lang}`);
            assert.ok(idx.pairs.some(p => p.level === 'C1'), `Expected C1 pairs in ${lang}`);
        }
    });

    console.log(`ALL ${passed} F15 WRITING & TRANSLATION CHECKS PASSED.`);
})();
