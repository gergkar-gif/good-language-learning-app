// ============================================
// REVIEW LOG — every rating that moved a word's schedule
// ============================================
// docs/srs-spec.md (ROADMAP 162 phase 2): the log is what personal FSRS
// weights are fitted from, and what an honest retention figure and a
// forecast are read from later. One log per course, under
// Lang.key('reviewLog').
//
// Stored compactly, because it syncs inside a cloud state capped at 1.8 MB
// for everything (cloudflare-worker/sync-worker.js MAX_STATE_BYTES):
//   { v: 1, base: <minute>, words: ["perro", …],
//     rows: [[wordIndex, minutesAfterBase, grade, answerDeciseconds, source?, prod?], …] }
// grade: 1 again, 2 hard, 3 good, 4 easy. source: omitted (or 0) for a
// Review rating, 1 for a Match/Learn/Blast credit (creditPractice()).
// prod: 1 for a production rating, omitted for recognition (phase 3).
// first: 1 for a word's first rating (a new word, not a review), so the
// retention figure can leave it out.
//
// The device keeps two years; sync carries the most recent year that fits
// in SYNC_BUDGET_BYTES, newest first.

const ReviewLog = (function () {
    'use strict';

    const LOCAL_DAYS = 730;
    const SYNC_DAYS = 365;
    const SYNC_BUDGET_BYTES = 400 * 1000;   // about 18,000 ratings per course
    const MINUTE = 60 * 1000;

    function storageKey() {
        return (typeof Lang !== 'undefined' && Lang.key) ? Lang.key('reviewLog') : 'reviewLog';
    }

    function decode(raw) {
        let data = null;
        try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (error) { data = null; }
        if (!data || data.v !== 1 || !Array.isArray(data.words) || !Array.isArray(data.rows)) return [];
        const base = Number(data.base) || 0;
        return data.rows.filter(r => Array.isArray(r) && data.words[r[0]] !== undefined).map(r => ({
            lemma: data.words[r[0]],
            at: (base + r[1]) * MINUTE,
            grade: r[2],
            ms: (r[3] || 0) * 100,
            source: r[4] || 0,
            dir: r[5] === 1 ? 'prod' : 'recog',
            first: r[6] === 1
        }));
    }

    function encode(entries) {
        const sorted = entries.slice().sort((a, b) => a.at - b.at);
        const base = sorted.length ? Math.floor(sorted[0].at / MINUTE) : 0;
        const index = new Map();
        const words = [];
        const rows = sorted.map(e => {
            if (!index.has(e.lemma)) { index.set(e.lemma, words.length); words.push(e.lemma); }
            const row = [index.get(e.lemma), Math.floor(e.at / MINUTE) - base, e.grade, Math.round((e.ms || 0) / 100)];
            const tail = [e.source || 0, e.dir === 'prod' ? 1 : 0, e.first ? 1 : 0];
            while (tail.length && !tail[tail.length - 1]) tail.pop();
            tail.forEach(v => row.push(v));
            return row;
        });
        return JSON.stringify({ v: 1, base: base, words: words, rows: rows });
    }

    function since(entries, days, now) {
        const cutoff = (now || Date.now()) - days * 24 * 60 * MINUTE;
        return entries.filter(e => e.at >= cutoff);
    }

    const sameEntry = e => `${e.lemma}|${Math.floor(e.at / MINUTE)}|${e.grade}|${e.source || 0}|${e.dir || 'recog'}`;

    // ---- device copy ----
    let cache = null;   // { key, entries }

    function load() {
        const key = storageKey();
        if (cache && cache.key === key) return cache.entries;
        let raw = null;
        try { raw = localStorage.getItem(key); } catch (error) {}
        cache = { key: key, entries: decode(raw) };
        return cache.entries;
    }

    function save(entries) {
        cache = { key: storageKey(), entries: entries };
        try { localStorage.setItem(cache.key, encode(entries)); } catch (error) {
            console.warn('ReviewLog: could not save.', error);
        }
    }

    // One rating. `grade` 1–4; options { at, ms, source, dir, first }.
    function record(lemma, grade, options) {
        if (!lemma || !(grade >= 1 && grade <= 4)) return;
        const opts = options || {};
        const at = opts.at instanceof Date ? opts.at.getTime() : (opts.at || Date.now());
        const entries = load();
        entries.push({ lemma: lemma, at: at, grade: grade, ms: Math.max(0, opts.ms || 0), source: opts.source || 0,
            dir: opts.dir === 'prod' ? 'prod' : 'recog', first: !!opts.first });
        save(since(entries, LOCAL_DAYS, at));
    }

    function entries() {
        return load().slice();
    }

    // ---- sync ----
    // The newest year, cut further to the byte budget if needed.
    function forSync(raw, now) {
        let list = since(decode(raw), SYNC_DAYS, now).sort((a, b) => b.at - a.at);
        let out = encode(list);
        while (out.length > SYNC_BUDGET_BYTES && list.length) {
            list = list.slice(0, Math.floor(list.length * Math.min(0.95, SYNC_BUDGET_BYTES / out.length)));
            out = encode(list);
        }
        return out;
    }

    // Union of both copies (a rating is the same rating on both devices if
    // word, minute, grade and source agree), kept to the device window.
    function merge(localRaw, cloudRaw, now) {
        const seen = new Set();
        const all = [];
        decode(localRaw).concat(decode(cloudRaw)).forEach(e => {
            const key = sameEntry(e);
            if (seen.has(key)) return;
            seen.add(key);
            all.push(e);
        });
        cache = null;
        return encode(since(all, LOCAL_DAYS, now));
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('language-changed', () => { cache = null; });
    }

    return { record, entries, encode, decode, forSync, merge, SYNC_BUDGET_BYTES };
})();

if (typeof window !== 'undefined') window.ReviewLog = ReviewLog;
if (typeof module !== 'undefined' && module.exports) module.exports = ReviewLog;
