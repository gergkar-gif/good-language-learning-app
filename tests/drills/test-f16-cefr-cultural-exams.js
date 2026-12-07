// tests/drills/test-f16-cefr-cultural-exams.js
// F16 regression suite: CEFR Exams (DELE A1-C1, ECL A1-C1) & Cultural Exams (CCSE, HU Cultural)

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
let checks = 0;
function ok(cond, msg) {
    assert(cond, msg);
    checks++;
}

// ---------------------------------------------------------------------------
// 1. Mock browser globals and load CefrExam
// ---------------------------------------------------------------------------
const docListeners = {};
global.localStorage = {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
};
global.Lang = {
    current: () => 'es',
    code: () => 'es-es',
    key: k => 'test_' + k,
    content: p => p
};
global.document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(evt, fn) {
        docListeners[evt] = docListeners[evt] || [];
        docListeners[evt].push(fn);
    },
    removeEventListener() {}
};

const CefrExam = require('../../engine/cefr-exam.js');

// ---------------------------------------------------------------------------
// 2. C1 module registration & level detection
// ---------------------------------------------------------------------------
ok(CefrExam.DeleC1Exam && CefrExam.DeleC1Exam.id === 'es-dele-c1-exam', 'DeleC1Exam registered');
ok(CefrExam.EclC1Exam && CefrExam.EclC1Exam.id === 'hu-ecl-c1-exam', 'EclC1Exam registered');
ok(CefrExam.DeleC1Exam._testHooks.levelCode() === 'C1', 'DeleC1Exam levelCode is C1');
ok(CefrExam.EclC1Exam._testHooks.levelCode() === 'C1', 'EclC1Exam levelCode is C1');
ok(typeof CefrExam.DeleC1Exam.handleBack === 'function', 'DeleC1Exam exposes handleBack()');
ok(typeof CefrExam.EclC1Exam.stop === 'function', 'EclC1Exam exposes stop()');

// ---------------------------------------------------------------------------
// 3. C1 Exam JSON contracts (DELE C1 es-es, DELE C1 es-latam, ECL C1 hu)
// ---------------------------------------------------------------------------
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}]/u;
const NON_LATIN_RE = /[\u0400-\u04FF\u0600-\u06FF\u0590-\u05FF\u0E00-\u0E7F\u4E00-\u9FFF]/;

const c1Files = [
    { file: 'content/es-es/dele-c1-exam.json', id: 'es-dele-c1-exam', level: 'C1', minRead: 5, minListen: 4, minWrite: 2, minSpeak: 3 },
    { file: 'content/es-latam/dele-c1-exam.json', id: 'es-dele-c1-exam', level: 'C1', minRead: 5, minListen: 4, minWrite: 2, minSpeak: 3, latam: true },
    { file: 'content/hu/ecl-c1-exam.json', id: 'hu-ecl-c1-exam', level: 'C1', minRead: 2, minListen: 2, minWrite: 2, minSpeak: 2 }
];

const VOSOTROS_RE = /\b(vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|dedicasteis|publicáis|teméis|sois|estáis|tenéis|queréis|podéis|hacéis|sabéis|venís|vais|habláis|coméis|vivís)\b/i;

for (const spec of c1Files) {
    const full = path.join(ROOT, spec.file);
    ok(fs.existsSync(full), `${spec.file} exists`);
    const raw = fs.readFileSync(full, 'utf8');
    ok(!EMOJI_RE.test(raw), `${spec.file} has zero emojis`);
    ok(!NON_LATIN_RE.test(raw), `${spec.file} has zero non-Latin script leaks`);
    if (spec.latam) {
        ok(!VOSOTROS_RE.test(raw), `${spec.file} has zero vosotros forms`);
    }
    const data = JSON.parse(raw);
    ok(data.id === spec.id && data.level === spec.level, `${spec.file} id/level match`);
    ok(data.skills.reading.tareas.length >= spec.minRead, `${spec.file} reading tareas >= ${spec.minRead}`);
    ok(data.skills.listening.tareas.length >= spec.minListen, `${spec.file} listening tareas >= ${spec.minListen}`);
    ok(data.skills.writing.tareas.length >= spec.minWrite, `${spec.file} writing tareas >= ${spec.minWrite}`);
    ok(data.skills.speaking.tareas.length >= spec.minSpeak, `${spec.file} speaking tareas >= ${spec.minSpeak}`);
    ok(data.strategies && Array.isArray(data.strategies.structure) && data.strategies.structure.length === 4, `${spec.file} has 4-skill strategies`);
}

// ---------------------------------------------------------------------------
// 4. Option-level writing rubric + C1 offline production & pass rules
// ---------------------------------------------------------------------------
const deleC1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-es/dele-c1-exam.json'), 'utf8'));
const wt2 = deleC1.skills.writing.tareas[1]; // has options A and B with distinct targetKeywords
const optBText = [
    'En la actualidad, los sistemas generativos plantean un dilema profundo sobre la creación y la autoría en las artes contemporáneas.',
    'Si bien estas plataformas actúan como una herramienta versátil para explorar bocetos y variantes estilísticas, no obstante suscitan dudas legítimas en torno a los derechos de propiedad intelectual de los artistas cuyas obras alimentaron los modelos de entrenamiento.',
    '',
    'Desde mi postura, conviene señalar que el valor literario o musical no reside únicamente en la combinación estadística de patrones previos, sino en la intención vital y el riesgo estético de quien crea.',
    'Por consiguiente, resulta imprescindible establecer marcos transparentes de atribución y remuneración que protejan el oficio creativo sin frenar la experimentación legítima.',
    '',
    'En definitiva, cabe destacar que la tecnología puede ampliar las posibilidades técnicas de un taller o una editorial, pero la responsabilidad cultural y la mirada crítica seguirán perteneciendo de forma intransferible a la sensibilidad humana.',
    'Asimismo, las instituciones culturales deberían fomentar acuerdos claros entre editoriales, plataformas digitales y creadores independientes para garantizar que la innovación tecnológica fortalezca la diversidad artística en lugar de homogeneizar las voces propias de cada tradición.',
    'Solo mediante reglas equitativas, transparencia sobre los conjuntos de datos y reconocimiento expreso de la labor humana podrá consolidarse un ecosistema creativo duradero y justo para las próximas generaciones.'
].join(' ');

const resOptB = CefrExam.DeleC1Exam._testHooks.writing(optBText, wt2, 'B');
ok(resOptB.minWords === 220 && resOptB.maxWords === 250, 'Option B uses option minWords/maxWords');
ok(resOptB.matchedKeywords.length >= 4, `Option B matched option-level targetKeywords (${resOptB.matchedKeywords.length})`);
ok(resOptB.foundConnectors.length >= 3, `DELE C1 detected C1 connectors (${resOptB.foundConnectors.length})`);
ok(resOptB.totalScore >= 18, `Genuine DELE C1 Option B essay scores well (${resOptB.totalScore}/25)`);

// Copying Option B's prompt must score 0
const copiedOptB = CefrExam.DeleC1Exam._testHooks.writing(wt2.options[1].prompt, wt2, 'B');
ok(copiedOptB.totalScore === 0, `Copied Option B prompt scores 0 (got ${copiedOptB.totalScore})`);

// ECL C1 modular pass rules
const eclC1Pass = CefrExam.EclC1Exam._testHooks.evaluatePass({
    reading: { t1: { score: 8, maxScore: 10 } },
    writing: { t1: { score: 18, maxScore: 25 } },
    listening: { t1: { score: 7, maxScore: 10 } },
    speaking: { t1: { score: 16, maxScore: 25 } }
});
ok(eclC1Pass.mode === 'ecl-modular' && eclC1Pass.status === 'pass', 'ECL C1 uses modular pass rule');

// ---------------------------------------------------------------------------
// 5. Static hardening contracts across engine & CSS files
// ---------------------------------------------------------------------------
const cefrSrc = fs.readFileSync(path.join(ROOT, 'engine/cefr-exam.js'), 'utf8');
const ccseSrc = fs.readFileSync(path.join(ROOT, 'engine/ccse-exam.js'), 'utf8');
const huCultSrc = fs.readFileSync(path.join(ROOT, 'engine/cultural-exam.js'), 'utf8');
const workshopSrc = fs.readFileSync(path.join(ROOT, 'engine/workshop.js'), 'utf8');
const initSrc = fs.readFileSync(path.join(ROOT, 'engine/init.js'), 'utf8');
const workshopCss = fs.readFileSync(path.join(ROOT, 'styles/workshop.css'), 'utf8');
const componentsCss = fs.readFileSync(path.join(ROOT, 'styles/components.css'), 'utf8');

for (const [name, src] of [['cefr-exam.js', cefrSrc], ['ccse-exam.js', ccseSrc], ['cultural-exam.js', huCultSrc]]) {
    ok(!/\balert\s*\(/.test(src), `${name} has zero alert() calls`);
    ok(!/[⏱⚡]/u.test(src), `${name} has zero timer/lightning emojis`);
    ok(!/background\s*:\s*#fff/i.test(src), `${name} has zero hardcoded background:#fff`);
    ok(src.includes('Sync.scheduleAutoSave'), `${name} triggers Sync.scheduleAutoSave()`);
    ok(src.includes('visibilitychange'), `${name} handles visibilitychange`);
    ok(src.includes('handleBack'), `${name} exposes handleBack()`);
    ok(src.includes('stop'), `${name} exposes stop()`);
    ok(/\blang="/.test(src), `${name} sets target lang attributes`);
}

ok(cefrSrc.includes("addEventListener('language-changed'"), 'cefr-exam.js clears cache on language-changed');
ok(cefrSrc.includes('revokeObjectURL'), 'cefr-exam.js revokes speaking blob URLs');
ok(cefrSrc.includes('<button type="button" class="cefr-task-card"'), 'cefr-exam.js uses semantic button for task cards');
ok(cefrSrc.includes('UI.diacriticsBarHtml'), 'cefr-exam.js renders diacritics bar');
ok(huCultSrc.includes('UI.diacriticsBarHtml'), 'cultural-exam.js renders diacritics bar');
ok(cefrSrc.includes('data-action="cefr-retry"'), 'cefr-exam.js has offline Retry UI');
ok(ccseSrc.includes('data-ccse-retry'), 'ccse-exam.js has offline Retry UI');
ok(huCultSrc.includes('data-hce-retry'), 'cultural-exam.js has offline Retry UI');
ok(!cefrSrc.includes('_esc(activePrompt).split'), 'cefr-exam.js does not double-escape writing prompt');
ok(!cefrSrc.includes('_esc(tarea.prompt).split'), 'cefr-exam.js does not double-escape speaking prompt');

ok(workshopSrc.includes("'es-dele-c1-exam'"), 'workshop.js registers es-dele-c1-exam');
ok(workshopSrc.includes("'hu-ecl-c1-exam'"), 'workshop.js registers hu-ecl-c1-exam');
ok(workshopSrc.includes('function handleBack()'), 'workshop.js exposes handleBack()');
ok(initSrc.includes('Workshop.handleBack'), 'init.js delegates Back to Workshop.handleBack()');

ok(workshopCss.includes('.cefr-table-wrap') && workshopCss.includes('@media (max-width: 600px)'), 'workshop.css has CEFR mobile responsive rules');
ok(componentsCss.includes('.hce-short-input') && componentsCss.includes('.ccse-mock-result'), 'components.css has semantic HCE/CCSE classes');

console.log(`[PASS] F16 CEFR & Cultural Exams suite passed (${checks} checks).`);
