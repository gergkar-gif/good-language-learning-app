/**
 * Unit tests for onboarding pace scaling & streak import:
 * - getDailyNewWordCap() maps casual/steady/serious -> 10/20/30
 * - srs.js newCardsLeftToday() respects the active pace cap
 * - importStreak() persists valid counts and rejects invalid inputs
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const storage = {};
global.localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
    clear: () => { Object.keys(storage).forEach(k => delete storage[k]); }
};

let currentLang = 'es-latam';
global.Lang = {
    code: () => currentLang,
    available: () => ['es-latam', 'es-es', 'hu'],
    key: (name) => `${currentLang}:${name}`
};

global.window = global;
global.document = {
    body: null,
    getElementById: () => null,
    addEventListener: () => {}
};
global.srsDeck = [];

const Xp = require('../../engine/xp.js');

// Expose XP helpers on global the way browser <script> tags do for srs.js
global.NEW_WORDS_DAILY_CAP = 20;
global.getDailyNewWordCap = Xp.getDailyNewWordCap;
global.getTodayString = Xp.getTodayString;
global.getDailyNewWords = () => 0;

// Load srs.js in a shared vm context to verify newCardsLeftToday()
const srsCode = fs.readFileSync(path.join(__dirname, '../../engine/srs.js'), 'utf8');
vm.runInThisContext(srsCode, { filename: 'engine/srs.js' });

function resetState() {
    global.localStorage.clear();
    global.srsDeck = [];
    global.getDailyNewWords = () => 0;
    Xp.loadXP();
}

// 1. Default steady cap is 20
resetState();
assert.strictEqual(Xp.getDailyNewWordCap(), 20, 'default steady pace should cap new words at 20');
assert.strictEqual(newCardsLeftToday(), 20, 'newCardsLeftToday should use steady cap 20');

// 2. Casual pace caps at 10
Xp.setWeeklyGoal('casual');
assert.strictEqual(Xp.getDailyNewWordCap(), 10, 'casual pace should cap new words at 10');
assert.strictEqual(newCardsLeftToday(), 10, 'newCardsLeftToday should use casual cap 10');
global.getDailyNewWords = () => 4;
assert.strictEqual(newCardsLeftToday(), 6, 'newCardsLeftToday should subtract today new words from casual cap');

// 3. Serious pace caps at 30
global.getDailyNewWords = () => 0;
Xp.setWeeklyGoal('serious');
assert.strictEqual(Xp.getDailyNewWordCap(), 30, 'serious pace should cap new words at 30');
assert.strictEqual(newCardsLeftToday(), 30, 'newCardsLeftToday should use serious cap 30');

// 4. Invalid pace falls back to steady (20)
assert.strictEqual(Xp.setWeeklyGoal('invalid-tier'), false, 'invalid pace should return false');
Xp.xpData().weeklyGoal = 'unknown';
assert.strictEqual(Xp.getDailyNewWordCap(), 20, 'corrupted weeklyGoal should fall back to 20');

// 5. Streak import persists and validates
resetState();
assert.strictEqual(Xp.importStreak(-5), false, 'negative streak should be rejected');
assert.strictEqual(Xp.importStreak('abc'), false, 'non-numeric streak should be rejected');
assert.strictEqual(Xp.importStreak(42), true, 'valid streak should be accepted');
assert.strictEqual(Xp.getImportedStreak(), 42, 'getImportedStreak should return imported count');

// Persists across loadXP() reload
Xp.loadXP();
assert.strictEqual(Xp.getImportedStreak(), 42, 'imported streak should persist across reload');

console.log('test-onboarding-pace.js: ALL PASSED');
