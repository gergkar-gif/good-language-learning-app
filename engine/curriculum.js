// ============================================
// CURRICULUM RENDERER
// ============================================
// Three views in the Learn tab: a list of levels, a level's units, and one
// unit's lessons. Levels and units are entered rather than expanded in
// place — five accordions open at once buried the lesson you actually
// wanted. A unit with only one lesson skips its own detail screen and opens
// straight into that lesson, since there is nothing to browse first — most
// of A1 is still one lesson per unit while the rest gets split.

// Abstract, not pictograms: no sprout, no speech bubble, no compass, no
// mountain, no star. Five levels as one fixed set, reused everywhere a
// level appears (level list, lesson header). Rebuilt 2026-08-14 onto the
// same disc formula as the path/driller art (PATH_SHAPES in this file,
// DRILLER_ICONS in engine/workshop.js) at the user's request, so level
// identity, path nodes and driller marks all read as one visual family:
// a --wash circle base, one --ink structural shape, exactly one --accent
// element. See [[preferred-disc-art-language]].
const LEVEL_ICONS = {
    // A1 — a solid semicircle with a mast rising from its centre.
    A1: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M14 62a36 36 0 0 1 72 0Z" class="ps-ink"/><line class="ps-line" x1="50" y1="62" x2="50" y2="14"/><circle cx="50" cy="14" r="7" class="ps-accent"/>',
    // A2 — a disc with a wedge cut from its centre.
    A2: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 50 50 8A42 42 0 0 1 89 71Z" class="ps-ink"/><circle cx="89" cy="71" r="7" class="ps-accent"/>',
    // B1 — a disc bisected diagonally, a dot at the chord's end.
    B1: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M79.7 20.3A42 42 0 0 1 20.3 79.7Z" class="ps-ink"/><circle cx="79.7" cy="20.3" r="7" class="ps-accent"/>',
    // B2 — an outline angle with a smaller filled triangle nested in it.
    B2: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path class="ps-line" d="M18 78 50 20 82 78"/><path d="M34 78 50 50 66 78Z" class="ps-ink"/><circle cx="50" cy="20" r="6" class="ps-accent"/>',
    // C1 — a diagonal line rising to a dot.
    C1: '<circle cx="50" cy="50" r="42" class="ps-wash"/><line class="ps-line" x1="18" y1="82" x2="76" y2="24"/><circle cx="76" cy="24" r="7" class="ps-accent"/>'
};

const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1'];

// Which level and unit are on screen; null means "one level up".
let openLevel = null;
let openUnit = null;

// Bumped at the start of every renderCurriculum() call. grammarGuideHtml()/
// wordBankHtml() can each take a real fetch round-trip, so a slower render
// started first can still resolve after a faster one started later (e.g. a
// learner opens a Grammar Guide, then immediately backs out and opens a
// different unit's Word Bank before the guide's fetches land) — without this,
// the stale render's innerHTML write lands last and silently replaces the
// screen the learner actually asked for.
let curriculumRenderToken = 0;

// The unit whose Grammar Guide is open, or null. A fourth, deeper screen
// than openUnit rather than a sibling of it — closing it goes back to that
// unit's lesson list, not up to the unit list.
let openGrammarGuideUnit = null;

// Same idea as openGrammarGuideUnit, for the Word Bank. The two are mutually
// exclusive — opening either clears the other — since both are the same
// "fourth screen" slot off a unit's detail view.
let openWordBankUnit = null;

// A course-wide search over every grammar topic, entered from the level
// list rather than nested under one unit — the confirmed answer was
// "global search across the whole course", not per-unit. Sits alongside
// openLevel as a second top-level screen rather than a fifth depth level.
let openGlobalGrammarGuide = false;
let openCulturalExam = false;

// Built once per loaded curriculum (collectUnitGrammarTopics() already
// caches its own fetches, but walking every unit in every level is still
// real work worth not repeating on every keystroke or re-open).
let _globalGrammarIndex = null;

let _scenariosIndex = null;
let _scenariosIndexLang = null;

async function _loadScenariosIndex() {
    const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
    if (_scenariosIndex && _scenariosIndexLang === lang) return _scenariosIndex;
    try {
        const path = (typeof Lang !== 'undefined')
            ? Lang.content('conversation-scenarios.json')
            : `content/${lang}/conversation-scenarios.json`;
        const res = await fetch(path);
        if (!res.ok) return [];
        const data = await res.json();
        _scenariosIndex = (data && data.scenarios) ? data.scenarios : [];
        _scenariosIndexLang = lang;
    } catch (e) {
        _scenariosIndex = [];
    }
    return _scenariosIndex;
}

function _scenarioForUnit(unitId) {
    if (!_scenariosIndex || !unitId) return null;
    return _scenariosIndex.find(s => (s.unitIds || []).includes(unitId)) || null;
}

// A unit's picture is generated from its id (Art.unitMark), so the same unit
// always looks the same; only its accent changes with state: green once
// finished, vermilion for the unit you are on, grey ahead.
function unitMarkHtml(unit, status, artClass) {
    if (typeof Art === 'undefined' || !Art.unitMark) return '';
    const state = status === 'done' ? 'done' : status === 'current' ? 'now' : 'todo';
    return Art.unitMark(unit.id, state, artClass);
}

// The level the learner is on, from their canonical position; falls back to
// the first level that is not finished.
function currentLevelKey(levels, progress) {
    const next = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
    if (next && next.level && levels[next.level]) return next.level;
    return LEVEL_ORDER.find(l => levels[l] && progressStats(levelLessons(levels[l]), progress).percent < 100) || null;
}

function levelIcon(level, extraClass) {
    return '<svg class="level-icon' + (extraClass ? ' ' + extraClass : '') + '" viewBox="0 0 100 100" aria-hidden="true">' +
        (LEVEL_ICONS[level] || LEVEL_ICONS.A1) + '</svg>';
}

// Every lesson in a level, in teaching order, regardless of which unit it
// sits in — what "how much of this level is done" has always meant.
function levelLessons(levelData) {
    return (levelData.units || []).flatMap(u => u.lessons || []);
}

function progressStats(lessons, progress) {
    const done = lessons.filter(l => progress[l.id]).length;
    return {
        done: done,
        total: lessons.length,
        percent: lessons.length ? Math.round((done / lessons.length) * 100) : 0
    };
}

function unitById(levelData, unitId) {
    return (levelData.units || []).find(u => u.id === unitId) || null;
}

// The unit index a screen showing `level`'s units should mark "current".
// Defers to the learner's actual canonical position (LearnerPath.nextStep())
// when that position is in THIS level — this is what makes this screen
// agree with Home's Continue card after a skip or a level-test-out, since
// both now read from the same source. Falls back to this level's own
// first-incomplete unit only when the canonical position is somewhere else
// entirely (a different level, or nothing left to do here) — there's no
// single meaningful "current" unit inside a level the learner isn't
// actively on, so the old per-level heuristic is still the reasonable
// thing to show there.
function currentUnitIndexFor(level, units, progress) {
    const next = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
    if (next && next.level === level) {
        const unitId = next.kind === 'lesson'
            ? ((LearnerPath.unitFor(next.lesson.id) || {}).unit || {}).id
            : (units.length ? units[units.length - 1].id : null); // level-test step: level is done, its last unit reads as "current"
        const idx = unitId ? units.findIndex(u => u.id === unitId) : -1;
        if (idx !== -1) return idx;
    }
    const firstOpenIndex = units.findIndex(u => progressStats(u.lessons || [], progress).percent < 100);
    return firstOpenIndex === -1 ? units.length - 1 : firstOpenIndex;
}

// Same idea as currentUnitIndexFor(), for dualTrackPathHtml()'s interleaved
// `rows` array ({unit, ti, ...}) rather than a flat `units` array — kept as
// a sibling rather than genericizing one helper over two shapes.
function currentRowIndexFor(level, rows, progress) {
    const next = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
    if (next && next.level === level) {
        const unitId = next.kind === 'lesson'
            ? ((LearnerPath.unitFor(next.lesson.id) || {}).unit || {}).id
            : (rows.length ? rows[rows.length - 1].unit.id : null);
        const idx = unitId ? rows.findIndex(r => r.unit.id === unitId) : -1;
        if (idx !== -1) return idx;
    }
    const firstOpen = rows.findIndex(r => progressStats(r.unit.lessons || [], progress).percent < 100);
    return firstOpen === -1 ? rows.length - 1 : firstOpen;
}

// The chosen course may have no content yet — content/hu exists as an empty
// folder — and a 404 here used to reject with a JSON parse error that killed
// startup before anything rendered, leaving a blank page that a reload could
// not fix, because the choice is saved. Fall back to the default course and
// say so instead.
// Tracks marked "hidden" by build-manifest.py (HIDDEN_TRACKS: units not read
// yet) are left out of everything the app builds from the curriculum: the
// Learn tab, the walk, the electives nudge. The files stay in the course.
function dropHiddenTracks(data) {
    for (const level of Object.values((data && data.levels) || {})) {
        if (Array.isArray(level.units)) level.units = level.units.filter(u => !u.hidden);
        if (Array.isArray(level.tracks)) {
            level.tracks = level.tracks.filter(t => !t.hidden);
            if (level.tracks.length < 2) delete level.tracks;   // one track left: the flat list
        }
    }
    return data;
}

async function loadCurriculumData() {
    try {
        const res = await fetch(Lang.content('curriculum/curriculum.json'));
        if (!res.ok) {
            const err = new Error('HTTP ' + res.status);
            err.status = res.status;
            throw err;
        }
        return dropHiddenTracks(await res.json());
    } catch (error) {
        // Only fall back to the default course when the chosen course genuinely
        // has no curriculum file (404). Offline / network errors must never wipe
        // the user's chosen language back to Spanish.
        if (error && error.status === 404 && Lang.code() !== Lang.defaultCode()) {
            console.warn(`No ${Lang.name()} course content yet — restarting on the default course.`, error);
            Lang.set(Lang.defaultCode());
            location.reload();
            return new Promise(() => {});   // halt startup; the reload takes over
        }
        throw error;
    }
}

function _totalCourseLessons() {
    const data = window._curriculumData;
    if (!data || !data.levels) return 0;
    return Object.values(data.levels).reduce((sum, lvl) => {
        return sum + ((lvl && lvl.units) ? lvl.units.reduce((uSum, u) => uSum + (u.lessons || []).length, 0) : 0);
    }, 0);
}

function lessonsComingSoonHtml() {
    const langName = (typeof Lang !== 'undefined' && typeof Lang.name === 'function') ? Lang.name() : 'this language';
    const workshopIcon = (typeof Art !== 'undefined' && Art.icon) ? Art.icon('workshop', 'lcs-art-icon') : '';
    const readerIcon = (typeof Art !== 'undefined' && Art.icon) ? Art.icon('reader', 'lcs-art-icon') : '';
    const decksIcon = (typeof Art !== 'undefined' && Art.icon) ? Art.icon('decks', 'lcs-art-icon') : '';
    return `
        <div class="lessons-coming-soon-wrap">
            <div class="lcs-card">
                <div class="lcs-badge">Curriculum in development</div>
                <h2 class="lcs-title">Lessons coming soon!</h2>
                <p class="lcs-desc">
                    Structured lessons for <strong>${UI.escape(langName)}</strong> are currently being authored.
                </p>
                <p class="lcs-sub">
                    In the meantime, the interactive practice tools are fully operational:
                </p>
                <div class="lcs-features">
                    <button type="button" class="lcs-feature-btn" data-open-tab="drills">
                        <span class="lcs-feature-icon">${workshopIcon}</span>
                        <span class="lcs-feature-text">
                            <strong>Workshop</strong>
                            <span>Verb conjugation, listening lab, grammar drills, music & video learning</span>
                        </span>
                        <span class="lcs-feature-arrow">→</span>
                    </button>
                    <button type="button" class="lcs-feature-btn" data-open-tab="reader">
                        <span class="lcs-feature-icon">${readerIcon}</span>
                        <span class="lcs-feature-text">
                            <strong>Library</strong>
                            <span>Graded readings with instant tap-to-translate & morphological breakdown</span>
                        </span>
                        <span class="lcs-feature-arrow">→</span>
                    </button>
                    <button type="button" class="lcs-feature-btn" data-open-tab="review">
                        <span class="lcs-feature-icon">${decksIcon}</span>
                        <span class="lcs-feature-text">
                            <strong>Decks</strong>
                            <span>Spaced repetition flashcards and vocabulary practice</span>
                        </span>
                        <span class="lcs-feature-arrow">→</span>
                    </button>
                </div>
            </div>
        </div>
    `;
}

async function renderCurriculum() {
    const renderToken = ++curriculumRenderToken;

    if (!window._curriculumData) {
        window._curriculumData = await loadCurriculumData();
    }
    await _loadScenariosIndex();

    const root = document.getElementById('learn-content');
    if (!root) return;

    if (openCulturalExam && typeof HuCulturalExam !== 'undefined') {
        attachCurriculumEvents(root);
        await HuCulturalExam.render(root, {
            onBackLabel: openUnit ? 'Back to Unit' : (openLevel ? `${openLevel} · Units` : 'Lessons'),
            onBack: () => {
                openCulturalExam = false;
                renderCurriculum();
            }
        });
        return;
    }

    if (_totalCourseLessons() === 0) {
        root.innerHTML = lessonsComingSoonHtml();
        attachCurriculumEvents(root);
        return;
    }

    const html = openGlobalGrammarGuide ? await globalGrammarGuideHtml()
        : !openLevel ? levelListHtml()
        : !openUnit ? unitListHtml(openLevel)
        : openGrammarGuideUnit ? await grammarGuideHtml(openLevel, openGrammarGuideUnit)
        : openWordBankUnit ? await wordBankHtml(openLevel, openWordBankUnit)
        : unitDetailHtml(openLevel, openUnit);

    // A newer call already started (and may have already rendered) while the
    // awaits above were in flight — applying this one now would overwrite
    // the screen the learner actually navigated to with a stale one.
    if (renderToken !== curriculumRenderToken) return;

    root.innerHTML = html;
    attachCurriculumEvents(root);

    // The unit path and the unit's lesson list both mark the learner's next
    // stop with .is-current — on a level with dozens of units, or a unit
    // split into many lessons, that can sit well below the fold. Land there
    // directly instead of leaving the learner to scroll and hunt for it.
    const current = root.querySelector('.is-current');
    if (current) current.scrollIntoView({ block: 'center' });

    // Pointed out once the learner has gone back to a finished lesson —
    // the first sign they're looking something up (see startLesson()).
    if (typeof Guide !== 'undefined') {
        Guide.clearNote();
        if (Guide.hasSeen('lesson-reopened')) {
            Guide.note('grammar-guide', root.querySelector('[data-open-grammar-guide]'),
                'Every unit\'s grammar is collected here, in case you want to look something up.');
        }
    }
}

function levelListHtml() {
    const progress = getProgress();
    const levels = window._curriculumData.levels;

    const nowLevel = currentLevelKey(levels, progress);
    const cards = LEVEL_ORDER.filter(l => levels[l]).map(level => {
        const data = levels[level];
        const stats = progressStats(levelLessons(data), progress);
        const complete = stats.total > 0 && stats.percent === 100;
        const mark = (typeof Art !== 'undefined' && Art.levelMark)
            ? Art.levelMark(level, complete ? 'done' : level === nowLevel ? 'now' : 'todo', 'level-mark')
            : levelIcon(level, 'level-icon--lg');

        // The code is the row's heading and the name its gloss — this is a
        // list of levels, so the code is what identifies one. No ordinal
        // number: LEVEL_ORDER's position was never meaningful to a learner.
        return `
            <button type="button" class="level-card${complete ? ' is-complete' : ''}" data-open-level="${level}" data-level="${level}">
                ${mark}
                <span class="level-card-body">
                    <span class="level-card-code">${level}</span>
                    <span class="level-card-title">${UI.escape(data.title || level)}</span>
                    <span class="level-card-sub">${UI.escape(data.description || '')}</span>
                    <span class="level-card-meter">
                        <span class="level-card-track">
                            <span class="level-card-fill" style="width:${stats.percent}%"></span>
                        </span>
                        <span class="level-card-count">${complete ? '<span class="level-card-done">Complete</span>' : `${stats.done} / ${stats.total}`}</span>
                    </span>
                </span>
                <span class="level-card-arrow" aria-hidden="true"></span>
            </button>
        `;
    }).join('');

    // No heading here — the page header already says "Lessons".
    return `
        <div class="curriculum-top-actions">
            <button type="button" class="ud-grammar-guide-row" data-open-global-grammar-guide="1">
                <span class="ud-grammar-guide-title">Search Grammar Guide</span>
                <span class="ud-grammar-guide-arrow" aria-hidden="true">→</span>
            </button>
            <button type="button" class="ud-grammar-guide-row ud-diagnostic-row" data-open-diagnostic="1">
                <span class="ud-grammar-guide-title">Take Placement Diagnostic</span>
                <span class="ud-grammar-guide-arrow" aria-hidden="true">→</span>
            </button>
        </div>
        <div class="level-list">${cards}</div>
    `;
}


// A hand-drawn-feeling line connecting one node per unit — added 2026-08-14
// (visual identity v2), replacing the card list for the unit-list screen
// specifically (the level list one step up stays cards; see design
// principles.md). The wave is generated, not hand-placed, so it holds up
// for any unit count without per-level tuning.
// Units sit strictly at alternating extremes of the swing rather than at
// samples of a sine wave. Two reasons, and the second is the load-bearing
// one: it gives the bold serpentine of the reference, and it means every
// node has the *whole* opposite half of the column free for its shape and
// its label — a node sampled near the centre line has the least room of
// any, which is what forced the artwork small before.
//
// x is emitted as a bare -1/+1 multiplier, not pixels, so the swing width
// can be a CSS variable and widen with the viewport (see --path-amp).
function unitPathPoints(count, spacing) {
    const points = [];
    for (let i = 0; i < count; i++) {
        points.push({ sx: i % 2 === 0 ? -1 : 1, y: 56 + i * spacing });
    }
    return points;
}

// One cubic per gap, with both control points held on their own point's
// vertical. That leaves the curve vertical where it meets each node and
// fully horizontal halfway between, which is the wide sweep in the
// reference — and it keeps the line inside the band its points span, so it
// never runs under the labels sitting outside that band.
function curveThrough(points) {
    if (points.length < 2) return '';
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
        const dy = (points[i + 1].y - points[i].y) * 0.5;
        d += ` C ${points[i].x} ${points[i].y + dy},` +
             ` ${points[i + 1].x} ${points[i + 1].y - dy},` +
             ` ${points[i + 1].x} ${points[i + 1].y}`;
    }
    return d;
}

function serpentineD(points, norm, capY) {
    const pts = points.map(p => ({ x: p.sx * norm, y: p.y }));
    return `M ${pts[0].x} ${capY} L ${pts[0].x} ${pts[0].y}` +
        curveThrough(pts).replace(/^M [^C]*/, ' ');
}

// Two-tone discs for both path types — single-track and dual-track alike —
// distinct from LEVEL_ICONS, which stay reserved for level *identity* (nav,
// the level list, hero art) where repetition is the point. Every entry is a
// circle (--wash base) with an ink shape and one accent element, so the
// path reads as a gallery of related compositions rather than one icon
// stamped down the page. Fourteen of them, each also used mirrored (see
// pathArt), so nothing repeats inside 28 units.
//
// Was two separate sets — square-boxed shapes for the single-track path,
// discs for the dual-track one — until the user said they preferred the
// disc look and asked for it everywhere (2026-08-14). Unified rather than
// kept in sync by hand.
const PATH_SHAPES = [
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 8A42 42 0 0 1 50 92Z" class="ps-ink"/><circle cx="34" cy="62" r="7" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 50 50 8A42 42 0 0 1 86 71Z" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M79.7 20.3A42 42 0 0 1 20.3 79.7Z" class="ps-ink"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="50" y="50" width="34" height="34" class="ps-accent"/><line class="ps-line" x1="50" y1="6" x2="50" y2="94"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M8 50A42 42 0 0 1 92 50Z" class="ps-ink"/><circle cx="50" cy="50" r="8" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 50 50 8A42 42 0 0 0 14 71Z" class="ps-ink"/><rect x="62" y="62" width="22" height="22" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M20.3 20.3A42 42 0 0 1 79.7 79.7Z" class="ps-ink"/><circle cx="70" cy="28" r="7" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 8A42 42 0 0 1 92 50L50 50Z" class="ps-ink"/><line class="ps-line" x1="6" y1="72" x2="94" y2="72"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M8 58A42 42 0 0 0 92 58Z" class="ps-ink"/><circle cx="8" cy="58" r="6" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><circle cx="50" cy="50" r="24" class="ps-line"/><circle cx="50" cy="50" r="8" class="ps-accent"/>',
    '<circle cx="42" cy="54" r="34" class="ps-wash"/><circle cx="74" cy="30" r="18" class="ps-ink"/><circle cx="74" cy="30" r="5" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 50 20 20 80 20Z" class="ps-ink"/><rect x="70" y="12" width="12" height="12" class="ps-accent"/>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 8A42 42 0 0 1 84 30L50 50Z" class="ps-ink"/><g class="ps-rules"><line x1="12" y1="70" x2="88" y2="70"/><line x1="18" y1="80" x2="82" y2="80"/></g>',
    '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 50 92 50A42 42 0 0 1 50 92Z" class="ps-ink"/><rect x="42" y="10" width="16" height="16" class="ps-accent"/>'
];

// Each shape is used twice — once as drawn, once mirrored — before the set
// comes round again, so a 20- or 36-unit level never shows the same
// composition twice anywhere near itself.
function pathArt(index, artClass) {
    const shape = PATH_SHAPES[index % PATH_SHAPES.length];
    const flipped = Math.floor(index / PATH_SHAPES.length) % 2 === 1;
    return `<svg class="${artClass}${flipped ? ' is-flip' : ''}" viewBox="0 0 100 100" aria-hidden="true">${shape}</svg>`;
}

function unitPathHtml(level, units, progress) {
    if (!units.length) return '';

    // The horizontal swing is a CSS length (--path-amp); NORM is only the
    // viewBox's own half-width, which the SVG then stretches to that
    // length. Keeping it normalised is what lets the swing be responsive.
    const NORM = 100;
    const spacing = 200;
    const points = unitPathPoints(units.length, spacing);
    const height = points[points.length - 1].y + 56;

    // The line runs on above the first unit and is capped with a dot, so it
    // reads as a route already under way rather than something that starts
    // abruptly at unit one.
    const capY = 14;
    const pathD = serpentineD(points, NORM, capY);

    // "Current" is wherever the learner's canonical path (LearnerPath) says
    // they actually are, falling back to the first unfinished unit when
    // that's elsewhere. Everything before it is done; everything after is
    // upcoming. Clicking any of them still works the same as before.
    const currentIndex = currentUnitIndexFor(level, units, progress);

    const nodes = units.map((unit, i) => {
        const stats = progressStats(unit.lessons || [], progress);
        const status = stats.percent === 100 ? 'done' : i === currentIndex ? 'current' : 'upcoming';
        // Content hangs off the side the path is *not* swinging towards, so
        // it always runs into the open half of the column rather than off
        // the edge — and it alternates on its own, because the wave does.
        const side = points[i].sx < 0 ? 'right' : 'left';
        return `
            <button type="button" class="unit-path-node is-${status} is-${side}"
                    style="--sx:${points[i].sx}; --y:${points[i].y}px"
                    data-open-unit="${UI.escape(unit.id)}">
                ${unitMarkHtml(unit, status, 'unit-path-art')}
                <span class="unit-path-text">
                    <span class="unit-path-num">${UI.escape(String(unit.label).padStart(2, '0'))}</span>
                    <span class="unit-path-title">${UI.escape(unit.title)}</span>
                    <span class="unit-path-count">${stats.total} ${stats.total === 1 ? 'lesson' : 'lessons'}</span>
                </span>
            </button>
        `;
    }).join('');

    // The cap is a DOM element, not an SVG circle: the swing is stretched
    // horizontally by preserveAspectRatio="none", which would draw any
    // circle inside the viewBox as an ellipse.
    return `
        <div class="unit-path" style="--path-h:${height}px">
            <svg class="unit-path-line" viewBox="${-NORM} 0 ${NORM * 2} ${height}"
                 preserveAspectRatio="none" aria-hidden="true">
                <path d="${pathD}"/>
            </svg>
            <span class="unit-path-cap" style="--sx:${points[0].sx}; --y:${capY}px" aria-hidden="true"></span>
            ${nodes}
        </div>
    `;
}

// The two tracks braid down one shared path rather than sitting in separate
// columns. Columns were the earlier arrangement and they could not survive
// the wider swing: two paths side by side in the 500px shell gave 214px
// each, and the nodes overflowed. Interleaving them into a single
// composition gives each row the full column, and the crossing lines are
// what the reference actually shows.
//
// Colour carries which track a unit belongs to; side is only layout. The
// tracks are rarely the same length (B1 currently runs 36 Core against 2
// Latin America), so once the shorter one is exhausted the remaining units
// simply alternate sides as a single-track path would.
function dualTrackPathHtml(level, data, units, progress) {
    const NORM = 100;
    const spacing = 158;

    // Where each line sits when crossing a row belonging to another track,
    // as a multiple of the node swing. These have to be *asymmetric*: if
    // both lines bow by the same amount in opposite directions they stay
    // perfectly nested and never actually cross, which is a parallel weave,
    // not a braid. Measured 0 crossings before this was tuned.
    //
    // The deep -1.5 overshoot stays behind the other track's disc rather
    // than reaching its label: the disc spans amp ± art/2, which is -60px
    // to +16px at mobile, and -1.5 × 22px = -33px falls inside it.
    const BOW = [-1.5, 0.4];

    const byTrack = data.tracks.map(t => units.filter(u => u.track === t.id));
    if (!byTrack.some(a => a.length)) {
        return '<p class="text-muted level-empty">No units yet.</p>';
    }

    // Interleave one unit per track at a time, then whatever is left over.
    const rows = [];
    const longest = Math.max(...byTrack.map(a => a.length));
    for (let i = 0; i < longest; i++) {
        byTrack.forEach((arr, ti) => {
            if (arr[i]) rows.push({ unit: arr[i], ti: ti, round: i });
        });
    }

    // While more than one track is still running, each keeps its own side;
    // after that the one track left alternates sides, starting opposite its
    // last unit, so its line keeps winding. The braid lasts as many rounds
    // as the second-longest track has units, whichever track is longer: it
    // used to end at the last row of any track but the first, which assumed
    // track 0 was the longest, so in HU B1 (Citizenship 39 units, Core 36)
    // the extra Citizenship units stayed on one side and the line ran
    // straight down.
    const lengths = byTrack.map(a => a.length).sort((a, b) => b - a);
    const braidRounds = lengths.length > 1 ? lengths[1] : 0;
    const lastSx = {};
    rows.forEach((r, i) => {
        r.y = 60 + i * spacing;
        r.sx = r.round < braidRounds ? (r.ti === 0 ? 1 : -1)
                                     : -(lastSx[r.ti] === undefined ? 1 : lastSx[r.ti]);
        lastSx[r.ti] = r.sx;
    });

    const height = rows[rows.length - 1].y + 60;

    // One line per track. Through its own units it passes at full swing;
    // across a row belonging to another track it bows over the centre line,
    // which is what makes the two cross.
    const lines = data.tracks.map((track, ti) => {
        const own = rows.filter(r => r.ti === ti);
        if (!own.length) return '';
        const first = rows.indexOf(own[0]);
        const last = rows.indexOf(own[own.length - 1]);
        const pts = rows.slice(first, last + 1).map(r => ({
            x: (r.ti === ti ? r.sx : (BOW[ti] === undefined ? 0 : BOW[ti])) * NORM,
            y: r.y
        }));
        return `<path class="dtp-line dtp-line--t${ti}" d="${curveThrough(pts)}"/>`;
    }).join('');

    const currentRow = currentRowIndexFor(level, rows, progress);

    const nodes = rows.map((r, i) => {
        const stats = progressStats(r.unit.lessons || [], progress);
        const status = stats.percent === 100 ? 'done' : i === currentRow ? 'current' : 'upcoming';
        const side = r.sx < 0 ? 'left' : 'right';
        return `
            <button type="button" class="dtp-node is-t${r.ti} is-${status} is-${side}"
                    style="--sx:${r.sx}; --y:${r.y}px"
                    data-open-unit="${UI.escape(r.unit.id)}">
                ${unitMarkHtml(r.unit, status, 'dtp-art')}
                <span class="dtp-text">
                    <span class="dtp-num">${UI.escape(String(r.unit.label).padStart(2, '0'))}</span>
                    <span class="dtp-title">${UI.escape(r.unit.title)}</span>
                    <span class="dtp-track">${UI.escape(data.tracks[r.ti].title)}</span>
                    <span class="dtp-count">${stats.total} ${stats.total === 1 ? 'lesson' : 'lessons'}</span>
                </span>
            </button>
        `;
    }).join('');

    const legend = data.tracks.map((t, ti) =>
        `<span class="dtp-key"><span class="dtp-key-line dtp-key-line--t${ti}"></span>${UI.escape(t.title)}</span>`
    ).join('');

    // The Hungarian Cultural Exam lives in Workshop > Exam Preparation only.
    const culturalExamBanner = '';

    return `
        <div class="dtp">
            <div class="dtp-legend">${legend}</div>
            ${culturalExamBanner}
            <div class="dtp-path" style="--dtp-h:${height}px">
                <svg class="dtp-lines" viewBox="${-NORM} 0 ${NORM * 2} ${height}"
                     preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
                ${nodes}
            </div>
        </div>
    `;
}

function unitListHtml(level) {
    const progress = getProgress();
    const data = window._curriculumData.levels[level];
    const units = data.units || [];

    const unitsHtml = data.tracks
        ? dualTrackPathHtml(level, data, units, progress)
        : unitPathHtml(level, units, progress);

    const levelStats = progressStats(levelLessons(data), progress);

    // This screen had no title of its own — you arrived from the level list
    // and the page header still says "Lessons", so nothing named the level
    // you were actually in. The name alone: the description repeats the
    // level list you just came from, and the count is already in the
    // summary below the path.
    const headHtml = `
        <div class="unit-path-head">
            <h2 class="unit-path-head-title">${level} · ${UI.escape(data.title || '')}</h2>
        </div>
    `;

    const summaryHtml = `
        <div class="unit-path-summary">
            <span class="unit-path-summary-dot" aria-hidden="true"></span>
            <span class="unit-path-summary-text">${levelStats.done} / ${levelStats.total} lessons completed</span>
            <span class="unit-path-summary-track">
                <span class="unit-path-summary-fill" style="width:${levelStats.percent}%"></span>
            </span>
            <span class="unit-path-summary-pct">${levelStats.percent}%</span>
        </div>
    `;

    // The test closes the level, so it sits after every unit rather than
    // inside one — and it reports its own state, because a passed level is
    // the one thing on this screen that is not simply "units finished".
    const hasTest = (typeof LevelTest !== 'undefined' && typeof LevelTest.hasTest === 'function')
        ? LevelTest.hasTest(level)
        : ((typeof Lang !== 'undefined' && typeof Lang.profile === 'function' && Array.isArray(Lang.profile().tests))
            ? Lang.profile().tests.includes(level)
            : (level === 'A1' || level === 'A2'));
    const result = (typeof LevelTest !== 'undefined') ? LevelTest.resultFor(level) : null;
    const testRow = hasTest ? `
        <button type="button" class="level-test-row${result && result.passed ? ' is-passed' : ''}"
                data-open-test="${level}">
            <span class="level-test-title">${level} level test</span>
            <span class="level-test-meta">${
                result
                    ? `${result.correct} / ${result.total}${result.passed ? ' · passed' : ''}`
                    : '80% to pass · 90% to complete all lessons'
            }</span>
        </button>
    ` : `
        <div class="level-test-row is-disabled" aria-disabled="true" style="opacity: 0.6; cursor: default;">
            <span class="level-test-title">${level} level test</span>
            <span class="level-test-meta">Coming soon</span>
        </div>
    `;

    const searchRowHtml = `
        <button type="button" class="ud-grammar-guide-row" data-open-global-grammar-guide="1">
            <span class="ud-grammar-guide-title">Search Grammar Guide</span>
            <span class="ud-grammar-guide-arrow" aria-hidden="true">→</span>
        </button>
    `;

    return `
        <div class="unit-list-view" data-level="${level}">
            <button type="button" class="level-back" data-close-level="1">← All levels</button>
            ${headHtml}
            ${searchRowHtml}
            ${units.length
                ? `${unitsHtml}${summaryHtml}${testRow}`
                : '<p class="text-muted level-empty">No units at this level yet.</p>'}
        </div>
    `;
}

function lessonRowsHtml(lessons, progress, unitLabel, level) {
    // The first unfinished lesson is the one to pick up next, unless the
    // learner's canonical position (LearnerPath) points at a lesson inside
    // THIS unit specifically — same reasoning as currentUnitIndexFor()
    // above, applied one level deeper.
    const next = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
    const pathIndex = (next && next.kind === 'lesson' && next.level === level)
        ? lessons.findIndex(l => l.id === next.lesson.id)
        : -1;
    const currentIndex = pathIndex !== -1 ? pathIndex : lessons.findIndex(l => !progress[l.id]);

    return lessons.map((lesson, i) => {
        const done = !!progress[lesson.id];
        const current = i === currentIndex;
        const state = done ? 'done' : current ? 'current' : 'todo';

        // Numbered within the unit — "1.4" rather than "04" — so a lesson
        // reads as a step of this unit rather than a standalone item.
        const num = unitLabel ? `${unitLabel}.${i + 1}` : (lesson.label || String(i + 1).padStart(2, '0'));

        return `
            <li>
                <button type="button" class="ud-lesson is-${state}" data-start-lesson="${UI.escape(lesson.id)}">
                    <span class="ud-lesson-node" aria-hidden="true"></span>
                    <span class="ud-lesson-num">${UI.escape(num)}</span>
                    <span class="ud-lesson-title">${UI.escape(lesson.title)}</span>
                    <span class="ud-lesson-mark" aria-label="${state}"></span>
                </button>
            </li>
        `;
    }).join('');
}

function unitDetailHtml(level, unitId) {
    const progress = getProgress();
    const data = window._curriculumData.levels[level];
    const unit = unitById(data, unitId);
    if (!unit) return unitListHtml(level);

    const lessons = unit.lessons || [];
    const stats = progressStats(lessons, progress);
    const scenario = _scenarioForUnit(unit.id);

    // Which track this unit belongs to, when the level runs more than one.
    const track = (data.tracks || []).find(t => t.id === unit.track);

    // One mark per lesson — the unit's shape at a glance, above the list
    // that spells it out.
    const dots = lessons.map((l, i) =>
        `<span class="ud-dot${progress[l.id] ? ' is-done' : ''}" aria-hidden="true"></span>`
    ).join('');

    return `
        <div class="level-detail" data-level="${level}" data-unit="${UI.escape(unit.id)}">
            <button type="button" class="level-back" data-close-unit="1">← ${UI.escape(data.title || level)}</button>

            <header class="ud-head">
                ${unitMarkHtml(unit, stats.percent === 100 ? 'done' : 'current', 'ud-mark')}
                <span class="ud-num">${UI.escape(String(unit.label).padStart(2, '0'))}</span>
                <h2 class="ud-title">${UI.escape(unit.title)}</h2>
                ${track ? `<span class="ud-track">${UI.escape(track.title)}</span>` : ''}
                <span class="ud-count">${stats.total} ${stats.total === 1 ? 'lesson' : 'lessons'}</span>
            </header>

            <button type="button" class="ud-grammar-guide-row" data-open-grammar-guide="${UI.escape(unit.id)}">
                ${(typeof Art !== 'undefined') ? Art.icon('grammar') : ''}
                <span class="ud-grammar-guide-title">Grammar Guide</span>
                <span class="ud-grammar-guide-arrow" aria-hidden="true">→</span>
            </button>

            <button type="button" class="ud-grammar-guide-row" data-open-word-bank="${UI.escape(unit.id)}">
                ${(typeof Art !== 'undefined') ? Art.icon('wordBank') : ''}
                <span class="ud-grammar-guide-title">Word Bank</span>
                <span class="ud-grammar-guide-arrow" aria-hidden="true">→</span>
            </button>

            ${scenario ? `
            <button type="button" class="ud-grammar-guide-row ud-scenario-row" data-open-unit-scenario="${UI.escape(scenario.id)}">
                ${(typeof Art !== 'undefined') ? Art.icon('speaking') : ''}
                <span class="ud-grammar-guide-title">Oral Roleplay: ${UI.escape(scenario.title)}</span>
                <span class="ud-grammar-guide-arrow" aria-hidden="true">→</span>
            </button>
            ` : ''}

            ${lessons.length ? `<div class="ud-dots">${dots}</div>` : ''}

            ${lessons.length
                ? `<h3 class="ud-section">Unit path</h3>
                   <ol class="ud-lessons">${lessonRowsHtml(lessons, progress, unit.label, level)}</ol>`
                : '<p class="text-muted level-empty">No lessons in this unit yet.</p>'}
        </div>
    `;
}

// Every grammar section referenced by every lesson in the unit, in teaching
// order, with the file's own title (a real topic name, e.g. "Hungarian
// Sounds") preferred over the section's generic "Grammar 1"/"Grammar 2".
// Uses loadLesson()/loadContent() from engine/lessons.js — both already
// cache by path, so re-opening a guide, or opening a lesson the guide
// already touched, does not refetch.
async function collectUnitGrammarTopics(unit) {
    const topics = [];
    for (const lessonRef of unit.lessons || []) {
        const lesson = await loadLesson(lessonRef.id);
        if (!lesson) continue;
        const skill = (typeof Recommend !== 'undefined')
            ? await Recommend.lessonSkillFor(lessonRef.id)
            : null;
        for (const section of lesson.sections || []) {
            if (section.type !== 'grammar' || !section.ref) continue;
            const grammar = await loadContent(section.ref).catch(() => null);
            if (!grammar) continue;
            topics.push({
                title: grammar.title || section.title || 'Grammar',
                parts: grammar.sections || [],
                skill: skill
            });
        }
    }
    return topics;
}

// A quick-reference summary, not a re-teaching of the unit, but a complete
// one: every part of each grammar screen — text, conjugation tables,
// examples, tips — renders here exactly as it does in the lesson itself, via
// the same stepRenderers.grammar() the lesson screen calls, so the two never
// drift out of sync. Only vocabulary is left out, since that already lives
// in Decks by topic rather than per grammar concept.
async function grammarGuideHtml(level, unitId) {
    const data = window._curriculumData.levels[level];
    const unit = unitById(data, unitId);
    if (!unit) return unitListHtml(level);

    const topics = await collectUnitGrammarTopics(unit);
    const subtitle = topics.map(t => UI.escape(t.title)).join(' · ');

    const list = topics.map((topic, i) => `
        <li class="gg-topic">
            <span class="gg-topic-num">${i + 1}</span>
            <div class="gg-topic-body">
                <div class="gg-topic-header">
                    <h4 class="gg-topic-title">${UI.escape(topic.title)}</h4>
                    ${topic.skill ? `<button type="button" class="gg-drill-btn" data-drill-skill="${UI.escape(topic.skill)}" title="Practice in Workshop">Drill →</button>` : ''}
                </div>
                ${stepRenderers.grammar({ title: topic.title, parts: topic.parts })}
            </div>
        </li>
    `).join('');

    return `
        <div class="grammar-guide" data-level="${level}" data-unit="${UI.escape(unit.id)}">
            <button type="button" class="level-back" data-close-grammar-guide="1">← ${UI.escape(unit.title)}</button>

            <header class="ud-head">
                <h2 class="ud-title">Grammar Guide</h2>
                ${subtitle ? `<p class="gg-subtitle">${subtitle}</p>` : ''}
                <button type="button" class="gg-search-all-link" data-open-global-grammar-guide="1">Search grammar across the whole course →</button>
            </header>

            ${topics.length
                ? `<h3 class="ud-section">What you'll encounter</h3>
                   <ol class="gg-topics">${list}</ol>`
                : '<p class="text-muted level-empty">No grammar topics in this unit yet.</p>'}
        </div>
    `;
}

// Same topics grammarGuideHtml() shows per-unit, but pre-walked at build
// time (scripts/build_grammar_guide_index.py) rather than live in the
// browser: a full course runs to 100+ units, and collecting every one of
// them the way collectUnitGrammarTopics() does for a single unit (a fetch
// per lesson, then per grammar section) fanned out to hundreds of requests
// and took over a minute cold. One prebuilt file, one fetch.
async function buildGlobalGrammarIndex() {
    if (_globalGrammarIndex) return _globalGrammarIndex;
    try {
        const data = await Content.json(Lang.content('indexes/grammar-guide-index.json'));
        if (Array.isArray(data)) {
            _globalGrammarIndex = data;
            return _globalGrammarIndex;
        }
    } catch (e) { /* offline or missing index — do not cache failure */ }
    return [];
}

// A search box over the whole course's grammar rather than one unit's —
// results are titles only (the full teaching content stays in the per-unit
// guide, which a result opens straight into) so this stays light even once
// every level's topics are indexed. Filtering reuses reader.js's
// _normSearch()/_matchesTerm() (normalized, whole-word for short queries)
// instead of a new implementation.
async function globalGrammarGuideHtml() {
    const topics = await buildGlobalGrammarIndex();

    const rows = topics.map((topic, i) => `
        <li class="gg-search-row" data-gg-search-title="${UI.escape(topic.title)}"
            data-gg-search-keywords="${UI.escape(topic.keywords || '')}">
            <button type="button" class="gg-search-result" data-goto-grammar-topic="${i}">
                <span class="gg-search-level">${topic.level}</span>
                <span class="gg-search-title">${UI.escape(topic.title)}</span>
                <span class="gg-search-unit">${UI.escape(topic.unitTitle)}</span>
            </button>
        </li>
    `).join('');

    return `
        <div class="grammar-guide gg-search" data-global="1">
            <button type="button" class="level-back" data-close-global-grammar-guide="1">← Lessons</button>

            <header class="ud-head">
                <h2 class="ud-title">Search Grammar Guide</h2>
                <p class="gg-subtitle">Every grammar topic across the whole course.</p>
            </header>

            <input type="text" class="gg-search-input" id="gg-search-input"
                aria-label="Search grammar in ${UI.escape(Lang.name())} or English"
                placeholder="Search grammar in ${UI.escape(Lang.name())} or English…" autocomplete="off">

            ${topics.length
                ? `<ul class="gg-search-results" id="gg-search-results">${rows}</ul>
                   <p class="text-muted level-empty hidden" id="gg-search-empty" role="status">No matching grammar topics.</p>`
                : '<p class="text-muted level-empty">No grammar topics found.</p>'}
        </div>
    `;
}

// Every word taught anywhere in the unit, grouped by the lesson vocabulary
// section it comes from (using that file's own title, e.g. "Greetings"),
// de-duplicated by lemma across the whole unit — a word already shown under
// an earlier lesson's group does not repeat under a later one.
async function collectUnitVocabTopics(unit) {
    const topics = [];
    const seen = Object.create(null); // no Object.prototype keys to collide with a real lemma
    for (const lessonRef of unit.lessons || []) {
        const lesson = await loadLesson(lessonRef.id);
        if (!lesson) continue;
        for (const section of lesson.sections || []) {
            if (section.type !== 'vocabulary' || !section.ref) continue;
            const vocab = await loadContent(section.ref).catch(() => null);
            if (!vocab) continue;
            const words = (vocab.words || []).filter(w => w && w.lemma && !seen[w.lemma]);
            if (!words.length) continue;
            words.forEach(w => { seen[w.lemma] = true; });
            topics.push({
                title: vocab.title || section.title || 'Vocabulary',
                words: words.map(w => ({
                    lemma: w.lemma,
                    translation: w.translation || '',
                    pos: w.pos || 'unknown'
                }))
            });
        }
    }
    return topics;
}

// A quick-reference list of every word the unit introduces, the vocabulary
// counterpart to the Grammar Guide above — same shell, same collect-then-
// render shape, reusing the shared stepRenderers.vocabulary() so the list
// never drifts out of sync with how the words appear inside the lesson.
async function wordBankHtml(level, unitId) {
    const data = window._curriculumData.levels[level];
    const unit = unitById(data, unitId);
    if (!unit) return unitListHtml(level);

    const topics = await collectUnitVocabTopics(unit);
    const wordCount = topics.reduce((n, t) => n + t.words.length, 0);

    const list = topics.map((topic, i) => `
        <li class="gg-topic">
            <span class="gg-topic-num">${i + 1}</span>
            <div class="gg-topic-body">
                <h4 class="gg-topic-title">${UI.escape(topic.title)}</h4>
                ${stepRenderers.vocabulary({ words: topic.words, addToDeck: true })}
            </div>
        </li>
    `).join('');

    return `
        <div class="word-bank" data-level="${level}" data-unit="${UI.escape(unit.id)}">
            <button type="button" class="level-back" data-close-word-bank="1">← ${UI.escape(unit.title)}</button>

            <header class="ud-head">
                <h2 class="ud-title">Word Bank</h2>
                ${wordCount ? `<p class="gg-subtitle">${wordCount} ${wordCount === 1 ? 'word' : 'words'}</p>` : ''}
            </header>

            ${topics.length
                ? `<h3 class="ud-section">What you'll encounter</h3>
                   <ol class="gg-topics">${list}</ol>`
                : '<p class="text-muted level-empty">No vocabulary in this unit yet.</p>'}
        </div>
    `;
}

function attachCurriculumEvents(root) {
    // root.innerHTML is replaced on every render, but root itself is not —
    // without this guard, every renderCurriculum() call bound a fresh
    // listener on top of the ones already there. Harmless while every branch
    // just re-renders, but startLesson() has real side effects (hiding every
    // tab, showing the lesson screen), and two concurrent calls racing each
    // other could leave that in a state neither call intended on its own.
    if (root.dataset.wired) return;
    root.dataset.wired = '1';

    root.addEventListener('click', e => {
        const open = e.target.closest('[data-open-level]');
        if (open) {
            openLevel = open.getAttribute('data-open-level');
            openUnit = null;
            renderCurriculum();
            return;
        }

        if (e.target.closest('[data-open-cultural-exam]')) {
            openCulturalExam = true;
            renderCurriculum();
            return;
        }

        if (e.target.closest('[data-open-global-grammar-guide]')) {
            openGlobalGrammarGuide = true;
            // The first build walks every unit in the course -- worth a
            // word before the screen goes quiet for a few seconds, rather
            // than leaving the level list on screen looking unresponsive.
            if (!_globalGrammarIndex) {
                root.innerHTML = '<p class="text-muted level-empty">Loading grammar guide...</p>';
            }
            renderCurriculum();
            return;
        }

        if (e.target.closest('[data-close-global-grammar-guide]')) {
            openGlobalGrammarGuide = false;
            renderCurriculum();
            return;
        }

        const gotoTopic = e.target.closest('[data-goto-grammar-topic]');
        if (gotoTopic && _globalGrammarIndex) {
            const topic = _globalGrammarIndex[Number(gotoTopic.getAttribute('data-goto-grammar-topic'))];
            if (topic) {
                openGlobalGrammarGuide = false;
                openLevel = topic.level;
                openUnit = topic.unitId;
                openGrammarGuideUnit = topic.unitId;
                renderCurriculum();
            }
            return;
        }

        if (e.target.closest('[data-close-level]')) {
            openLevel = null;
            openUnit = null;
            openGrammarGuideUnit = null;
            openWordBankUnit = null;
            renderCurriculum();
            return;
        }

        const openUnitBtn = e.target.closest('[data-open-unit]');
        if (openUnitBtn) {
            const unitId = openUnitBtn.getAttribute('data-open-unit');
            const data = window._curriculumData.levels[openLevel];
            const unit = unitById(data, unitId);

            // A unit that is still one lesson has nothing to browse — go
            // straight to the lesson rather than a detail screen with one row.
            if (unit && unit.lessons && unit.lessons.length === 1) {
                openUnitBtn.classList.add('is-loading');
                startLesson(unit.lessons[0].id);
                return;
            }

            openUnit = unitId;
            renderCurriculum();
            return;
        }

        if (e.target.closest('[data-close-unit]')) {
            openUnit = null;
            openGrammarGuideUnit = null;
            openWordBankUnit = null;
            renderCurriculum();
            return;
        }

        const openGuide = e.target.closest('[data-open-grammar-guide]');
        if (openGuide) {
            if (typeof Guide !== 'undefined') Guide.markSeen('grammar-guide');
            openGrammarGuideUnit = openGuide.getAttribute('data-open-grammar-guide');
            openWordBankUnit = null;
            renderCurriculum();
            return;
        }

        if (e.target.closest('[data-close-grammar-guide]')) {
            openGrammarGuideUnit = null;
            renderCurriculum();
            return;
        }

        const drillBtn = e.target.closest('[data-drill-skill]');
        if (drillBtn) {
            const skill = drillBtn.getAttribute('data-drill-skill');
            if (typeof showTab === 'function') {
                showTab('drills', document.querySelector('.nav button[data-tab="drills"]'));
            }
            if (typeof Workshop !== 'undefined') {
                Workshop.open('grammar', { skill: skill });
            }
            return;
        }

        const openBank = e.target.closest('[data-open-word-bank]');
        if (openBank) {
            openWordBankUnit = openBank.getAttribute('data-open-word-bank');
            openGrammarGuideUnit = null;
            renderCurriculum();
            return;
        }

        if (e.target.closest('[data-close-word-bank]')) {
            openWordBankUnit = null;
            renderCurriculum();
            return;
        }

        const addToDeck = e.target.closest('[data-add-to-deck]');
        if (addToDeck && typeof Decks !== 'undefined') {
            Decks.openAddToDeckPicker(
                addToDeck.getAttribute('data-lemma'),
                addToDeck.getAttribute('data-translation'),
                addToDeck.getAttribute('data-pos')
            );
            return;
        }

        const start = e.target.closest('[data-start-lesson]');
        if (start) {
            start.classList.add('is-loading');
            startLesson(start.getAttribute('data-start-lesson'));
        }

        const test = e.target.closest('[data-open-test]');
        if (test && typeof LevelTest !== 'undefined') {
            test.classList.add('is-loading');
            LevelTest.open(test.getAttribute('data-open-test'));
            return;
        }

        const openScenario = e.target.closest('[data-open-unit-scenario]');
        if (openScenario) {
            const scenarioId = openScenario.getAttribute('data-open-unit-scenario');
            if (typeof showTab === 'function') {
                showTab('drills', document.querySelector('.nav button[data-tab="drills"]'));
            }
            if (typeof Workshop !== 'undefined') {
                Workshop.open('speaking', { scenarioId: scenarioId, returnTab: 'learn' });
            }
            return;
        }

        const diag = e.target.closest('[data-open-diagnostic]');
        if (diag && typeof DiagnosticTest !== 'undefined') {
            DiagnosticTest.open({
                onExit: () => renderCurriculum()
            });
            return;
        }

        const tabBtn = e.target.closest('[data-open-tab]');
        if (tabBtn && typeof showTab === 'function') {
            const targetTab = tabBtn.getAttribute('data-open-tab');
            showTab(targetTab, document.querySelector(`.nav button[data-tab="${targetTab}"]`));
            return;
        }
    });

    // Live filter for the global Grammar Guide search box — instant
    // .hidden toggling on keystroke rather than re-rendering, same approach
    // as the Library's search (reader.js's _filterUniversalSearch). A topic
    // matches on its title or its hidden keywords (English and target-
    // language terms, built by scripts/build_grammar_guide_index.py);
    // title matches are listed first, each group in course order.
    root.addEventListener('input', e => {
        if (e.target.id !== 'gg-search-input') return;
        const query = e.target.value;
        const list = root.querySelector('#gg-search-results');
        if (!list) return;
        const rows = Array.from(list.querySelectorAll('.gg-search-row'));
        const matches = (text, q) => (typeof _matchesTerm === 'function') ? _matchesTerm(text, q) : text.toLowerCase().includes(q.toLowerCase());
        const titleHits = [], keywordHits = [], misses = [];
        rows.forEach(row => {
            const title = row.getAttribute('data-gg-search-title') || '';
            const keywords = row.getAttribute('data-gg-search-keywords') || '';
            if (!query.trim() || matches(title, query)) titleHits.push(row);
            else if (matches(keywords, query)) keywordHits.push(row);
            else misses.push(row);
        });
        const courseOrder = (a, b) => a.firstElementChild.getAttribute('data-goto-grammar-topic') - b.firstElementChild.getAttribute('data-goto-grammar-topic');
        [titleHits, keywordHits, misses].forEach(group => group.sort(courseOrder).forEach(row => list.appendChild(row)));
        titleHits.concat(keywordHits).forEach(row => row.classList.remove('hidden'));
        misses.forEach(row => row.classList.add('hidden'));
        const emptyEl = root.querySelector('#gg-search-empty');
        if (emptyEl) emptyEl.classList.toggle('hidden', (titleHits.length + keywordHits.length) > 0);
    });
}

document.addEventListener('language-changed', () => {
    window._curriculumData = null;
    openLevel = null;
    openUnit = null;
    openGrammarGuideUnit = null;
    openWordBankUnit = null;
    openGlobalGrammarGuide = false;
    openCulturalExam = false;
    _globalGrammarIndex = null;
    _scenariosIndex = null;
    _scenariosIndexLang = null;
});
