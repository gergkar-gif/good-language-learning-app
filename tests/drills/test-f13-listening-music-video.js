/**
 * F13 Regression Suite: Listening Studio, Listening Driller/Runner, Music & Video Studios
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
function check(cond, msg) {
    assert(cond, msg);
    passed++;
}

// ------------------------------------------------------------------
// 1. Source-level contracts across F13 engine modules & CSS
// ------------------------------------------------------------------
const studioSrc = read('engine/drills/listening-studio.js');
const listenSrc = read('engine/drills/listening.js');
const runnerSrc = read('engine/drills/listening-runner.js');
const musicSrc = read('engine/drills/music.js');
const videoSrc = read('engine/drills/video.js');
const cssSrc = read('styles/workshop.css');

// ListeningStudio
check(studioSrc.includes('_prepareTaskOptionOrder'), 'ListeningStudio must shuffle MC options per task');
check(studioSrc.includes('_displayOptions(q)'), 'ListeningStudio must render shuffled options');
check(studioSrc.includes('<button type="button" class="sp-scenario-card ls-task-card"'), 'ListeningStudio task cards must be keyboard-accessible <button type="button">');
check(studioSrc.includes('role="radiogroup"') && studioSrc.includes('role="radio"') && studioSrc.includes('aria-checked='), 'ListeningStudio choices must expose radiogroup/radio ARIA');
check(studioSrc.includes('role="status" aria-live="polite"'), 'ListeningStudio audio status must be aria-live polite');
check(studioSrc.includes('_audioUnavailableNoticeHtml()'), 'ListeningStudio must surface ParlourTTS.available() offline notice');
check(studioSrc.includes("document.addEventListener('visibilitychange'"), 'ListeningStudio must pause audio/intermission on visibilitychange');
check(studioSrc.includes('_phase = PHASE.PICKER') && studioSrc.includes("_levelFilter = 'all'"), 'ListeningStudio language-changed must reset phase and level filter');
check(studioSrc.includes('const gen = ++_renderGen;'), 'ListeningStudio async picker must guard with _renderGen');
check(!/style="/.test(studioSrc), 'ListeningStudio must not contain inline style="..." attributes');

// ListeningDriller
check(listenSrc.includes('const pool = _poolFor(_level, _track);'), 'ListeningDriller Timed refill must preserve _track');
check(listenSrc.includes('data-action="retry-load"'), 'ListeningDriller must render offline Retry UI');
check(listenSrc.includes('const gen = ++_renderGen;'), 'ListeningDriller async render must guard with _renderGen');
check(listenSrc.includes("document.addEventListener('visibilitychange'"), 'ListeningDriller must pause Timed mode on visibilitychange');
check(listenSrc.includes('Math.round((_seen / Math.max(1, _queue.length)) * 100)'), 'ListeningDriller progress bar must advance by _seen');
check(listenSrc.includes('optionsLang: baseLang'), 'ListeningDriller target-language choice must pass optionsLang');
check(!/<button\s+class=/.test(listenSrc), 'ListeningDriller buttons must all include type="button"');

// ListeningRunner
check(runnerSrc.includes(".replace(/\\s+/g, ' ')"), 'ListeningRunner _normalise must collapse internal whitespace');
check(runnerSrc.includes('.wp-overlay, #br-overlay, .gd-rule-overlay'), 'ListeningRunner global keydown must ignore open modals/overlays');
check(runnerSrc.includes('choose the matching sentence'), 'ListeningRunner must distinguish matching-sentence instruction from meaning');
check(runnerSrc.includes('aria-label="Type what you heard"') && runnerSrc.includes('aria-label="Type the missing word"'), 'ListeningRunner inputs must have aria-label');
check(!/<button\s+class=/.test(runnerSrc), 'ListeningRunner buttons must all include type="button"');

// MusicDriller
check(musicSrc.includes('document.removeEventListener(\'click\', _outsideClickHandler)'), 'MusicDriller must detach document click listener on re-render/stop');
check(musicSrc.includes("document.addEventListener('language-changed'"), 'MusicDriller must listen for language-changed');
check(musicSrc.includes('const gen = ++_renderGen;'), 'MusicDriller async render must guard with _renderGen');
check(musicSrc.includes('wk-media-offline-notice'), 'MusicDriller must show explicit offline notice instead of broken iframe');
check(musicSrc.includes('title="${_esc(current.title)}'), 'MusicDriller iframe must have accessible title');
check(musicSrc.includes('role="tablist"') && musicSrc.includes('aria-selected='), 'MusicDriller mode tabs must have tablist/tab ARIA');
check(musicSrc.includes('if (isSpanish) card.spanish = clean;'), 'MusicDriller SRS fallback must not write spanish field on Hungarian cards');
check(musicSrc.includes('${_esc(line.note)}'), 'MusicDriller must escape line.note');
check(!/style="/.test(musicSrc), 'MusicDriller must not contain inline style="..." attributes in templates');

// VideoDriller
check(videoSrc.includes('_prepareQuizOptionOrder') && videoSrc.includes('_displayQuizOptions'), 'VideoDriller must shuffle quiz options');
check(!videoSrc.includes('Correcto:') && !videoSrc.includes('Explicación:'), 'VideoDriller must not hardcode Spanish feedback labels on Hungarian videos');
check(videoSrc.includes('✓ Correct:') && videoSrc.includes('✗ Explanation:'), 'VideoDriller must use English UI feedback labels');
check(videoSrc.includes('wk-video-quiz-reset'), 'VideoDriller quiz must provide Reset Quiz button');
check(videoSrc.includes('_awardedQuizVideos'), 'VideoDriller quiz must track XP/DrillHistory completion');
check(!videoSrc.includes("if (_activeTab === 'cloze' && !subWrap)"), 'VideoDriller tab switch must not recreate YouTube iframe');
check(videoSrc.includes("iframe.src = 'about:blank'"), 'VideoDriller.stop() must set iframe.src to about:blank');
check(videoSrc.includes('wk-media-offline-notice'), 'VideoDriller must show explicit offline notice instead of broken iframe');
check(videoSrc.includes('title="${_esc(current.title)}'), 'VideoDriller iframe must have accessible title');
check(videoSrc.includes('role="tablist"') && videoSrc.includes('aria-selected='), 'VideoDriller mode tabs must have tablist/tab ARIA');
check(videoSrc.includes("document.addEventListener('language-changed'"), 'VideoDriller must listen for language-changed');
check(!videoSrc.includes('#d32f2f') && !videoSrc.includes('#2e7d32') && !videoSrc.includes('radius-md'), 'VideoDriller must use semantic CSS classes without hardcoded hex/radius-md');

// CSS contracts
check(!/\[data-theme="dark"\] \.lr-stage,\s*:root:not\(\[data-theme="light"\]\)/.test(cssSrc), 'workshop.css .lr-stage dark rule must not be unscoped');
check(!/\[data-theme="dark"\] \.lr-play-btn,\s*:root:not\(\[data-theme="light"\]\)/.test(cssSrc), 'workshop.css .lr-play-btn dark rule must not be unscoped');
check(!/\.lr-play-btn:hover\s*\{[^}]*translateY/.test(cssSrc), 'workshop.css .lr-play-btn:hover must not use hover lift');
check(!/\.lr-play-slow:hover\s*\{[^}]*translateY/.test(cssSrc), 'workshop.css .lr-play-slow:hover must not use hover lift');
const popBlock = cssSrc.match(/\.wk-music-lexicon-pop\s*\{[^}]*\}/);
check(popBlock && popBlock[0].includes('var(--surface)') && !popBlock[0].includes('#fff') && !popBlock[0].includes('box-shadow'), 'workshop.css .wk-music-lexicon-pop must use var(--surface) with no box-shadow');
const wrapBlock = cssSrc.match(/\.wk-music-video-wrap\s*\{[^}]*\}/);
check(wrapBlock && !wrapBlock[0].includes('box-shadow'), 'workshop.css .wk-music-video-wrap must have no box-shadow');

// ------------------------------------------------------------------
// 2. Behavioral checks in isolated VM
// ------------------------------------------------------------------
(async () => {
    // 2a. ListeningStudio es-latam fallback uses LatAm vocabulary (no Spainisms)
    const lsCtx = {
        window: {},
        document: { addEventListener: () => {}, createElement: () => ({ textContent: '', innerHTML: '' }), getElementById: () => null },
        UI: { escape: s => String(s == null ? '' : s) },
        Lang: { code: () => 'es-latam', baseCode: () => 'es', name: () => 'Spanish', content: r => r },
        Content: { json: async () => { throw new Error('offline'); } },
        ParlourTTS: { available: () => false, stop: () => {} },
        module: { exports: {} }
    };
    vm.runInNewContext(studioSrc, lsCtx);
    const latamFallback = lsCtx.window.ListeningStudio._getFallbackTasks('es-latam');
    const latamText = JSON.stringify(latamFallback);
    check(!/\b(camarero|zumo|euros)\b/i.test(latamText), 'es-latam ListeningStudio fallback must not use Spain-regional terms');
    check(/mesero/i.test(latamText) && /jugo/i.test(latamText), 'es-latam ListeningStudio fallback must use LatAm terms');

    // 2b. ListeningDriller offline failure does not poison cache; reconnect retry succeeds
    let shouldFail = true;
    const ldCtx = {
        document: { addEventListener: () => {} },
        Lang: { code: () => 'hu', baseCode: () => 'hu', name: () => 'Hungarian', content: r => r },
        Content: {
            json: async () => {
                if (shouldFail) throw new Error('network down');
                return { pairs: [{ target: 'Jó napot!', english: 'Good day!', level: 'A1' }] };
            }
        },
        ParlourTTS: { available: () => true, stop: () => {} },
        DrillInfo: { buttonHtml: () => '', attach: () => {} },
        setInterval, clearInterval
    };
    vm.runInNewContext(listenSrc + '\nthis.ListeningDriller = ListeningDriller;', ldCtx);
    const ok1 = await ldCtx.ListeningDriller._load();
    check(ok1 === false, 'ListeningDriller._load() must return false when offline');
    shouldFail = false;
    const ok2 = await ldCtx.ListeningDriller._load();
    check(ok2 === true, 'ListeningDriller._load() must recover after reconnect without empty-cache poisoning');

    // 2c. MusicDriller offline notice + document click listener cleanup
    let clickAdded = 0, clickRemoved = 0;
    const musicContainer = {
        innerHTML: '',
        querySelector: () => null,
        querySelectorAll: () => []
    };
    const esSongs = JSON.parse(read('content/es-es/songs.json'));
    const musicCtx = {
        window: {},
        navigator: { onLine: false },
        document: {
            addEventListener: (ev) => { if (ev === 'click') clickAdded++; },
            removeEventListener: (ev) => { if (ev === 'click') clickRemoved++; },
            getElementById: () => null,
            createElement: () => ({ className: '', style: {}, dataset: {}, setAttribute: () => {}, appendChild: () => {}, addEventListener: () => {} }),
            createTextNode: () => ({})
        },
        Lang: { code: () => 'es-es', baseCode: () => 'es', content: r => r },
        Content: { json: async () => esSongs },
        UI: { escape: s => String(s == null ? '' : s), toast: () => {} }
    };
    vm.runInNewContext(musicSrc, musicCtx);
    await musicCtx.window.MusicDriller.render(musicContainer, { songId: esSongs.songs[0].id });
    check(musicContainer.innerHTML.includes('wk-media-offline-notice'), 'MusicDriller offline must render wk-media-offline-notice');
    check(!musicContainer.innerHTML.includes('<iframe'), 'MusicDriller offline must not render broken YouTube iframe');
    check(clickAdded === 1, 'MusicDriller must attach one document click listener');
    musicCtx.window.MusicDriller.stop();
    check(clickRemoved === 1, 'MusicDriller.stop() must detach document click listener');

    // 2d. VideoDriller offline notice + online iframe title + stop() about:blank
    let mockIframe = { src: 'https://www.youtube-nocookie.com/embed/abc', title: '' };
    const videoContainer = {
        innerHTML: '',
        querySelector: () => null,
        querySelectorAll: () => []
    };
    const huVideos = JSON.parse(read('content/hu/videos.json'));
    const videoCtx = {
        window: {},
        navigator: { onLine: false },
        document: {
            addEventListener: () => {},
            getElementById: id => id === 'wk-video-yt-iframe' ? mockIframe : null,
            createElement: () => ({ className: '', style: {}, dataset: {}, classList: { add: () => {}, remove: () => {}, toggle: () => {} }, setAttribute: () => {}, appendChild: () => {}, addEventListener: () => {} }),
            createTextNode: () => ({})
        },
        Lang: { code: () => 'hu', baseCode: () => 'hu', content: r => r },
        Content: { json: async () => huVideos },
        UI: { escape: s => String(s == null ? '' : s), toast: () => {} }
    };
    vm.runInNewContext(videoSrc, videoCtx);
    await videoCtx.window.VideoDriller.render(videoContainer, { videoId: huVideos.videos[0].id });
    check(videoContainer.innerHTML.includes('wk-media-offline-notice'), 'VideoDriller offline must render wk-media-offline-notice');
    check(!videoContainer.innerHTML.includes('<iframe'), 'VideoDriller offline must not render broken YouTube iframe');
    videoCtx.navigator.onLine = true;
    await videoCtx.window.VideoDriller.render(videoContainer, { videoId: huVideos.videos[0].id });
    check(videoContainer.innerHTML.includes('<iframe') && videoContainer.innerHTML.includes('title="'), 'VideoDriller online must render iframe with title');
    videoCtx.window.VideoDriller.stop();
    check(mockIframe.src === 'about:blank', 'VideoDriller.stop() must clear iframe to about:blank');

    // ------------------------------------------------------------------
    // 3. Content integrity across es-es, es-latam, hu
    // ------------------------------------------------------------------
    const vosRe = /(^|[^\p{L}])(vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|estáis|sois|tenéis|hacéis|podéis|queréis|sabéis|vais|decís|venís|habláis|coméis|vivís|os)([^\p{L}]|$)/iu;
    for (const file of ['listening-tasks.json', 'songs.json', 'videos.json']) {
        const txt = read('content/es-latam/' + file);
        check(!vosRe.test(txt), `content/es-latam/${file} must contain zero vosotros forms`);
    }
    for (const lang of ['es-es', 'es-latam', 'hu']) {
        const songs = JSON.parse(read(`content/${lang}/songs.json`)).songs;
        check(songs.length >= 10, `${lang} must have at least 10 songs`);
        songs.forEach(s => {
            s.stanzas.forEach(st => st.lines.forEach(l => {
                const m = (l.text || '').match(/\[([^\]]+)\]/);
                if (m) check(Array.isArray(l.options) && l.options.includes(m[1]), `${lang} song ${s.id} blank [${m[1]}] must be in options`);
            }));
        });
        const videos = JSON.parse(read(`content/${lang}/videos.json`)).videos;
        check(videos.length >= 2, `${lang} must have at least 2 videos`);
        videos.forEach(v => {
            v.cloze.forEach(c => {
                const m = (c.text || '').match(/\[([^\]]+)\]/);
                check(m && Array.isArray(c.options) && c.options.includes(m[1]), `${lang} video ${v.id} cloze [${m && m[1]}] must be in options`);
            });
        });
    }

    console.log(`PASS: test-f13-listening-music-video (${passed} checks)`);
})().catch(err => {
    console.error('FAIL:', err);
    process.exit(1);
});
