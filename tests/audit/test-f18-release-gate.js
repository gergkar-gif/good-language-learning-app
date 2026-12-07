'use strict';
// F18 Cross-App Release Gate Regression Test (ROADMAP #157, #164)
// Enforces Composed Room DESIGN.md invariants, WCAG 2.2 AA static contracts,
// PWA/Android manifest & CORS parity across all stylesheets, pages, and workers.

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let checks = 0;
function ok(cond, msg) {
    assert.ok(cond, msg);
    checks++;
}

// 1. Zero unscoped :root:not([data-theme="light"]) selectors outside @media (prefers-color-scheme: dark)
const cssDir = path.join(ROOT, 'styles');
const cssFiles = fs.readdirSync(cssDir).filter(f => f.endsWith('.css'));
for (const file of cssFiles) {
    const lines = fs.readFileSync(path.join(cssDir, file), 'utf8').split(/\r?\n/);
    let inDarkMedia = false, depth = 0, mediaDepth = -1;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/@media.*prefers-color-scheme:\s*dark/.test(line)) {
            inDarkMedia = true;
            mediaDepth = depth;
        }
        ok(
            inDarkMedia || !line.includes(':root:not([data-theme="light"])'),
            `${file}:${i + 1} has unscoped :root:not([data-theme="light"]) (leaks dark styles into system-light mode)`
        );
        ok(
            !/^\s*color:\s*var\(--accent\);/.test(line),
            `${file}:${i + 1} uses color: var(--accent) (fails 4.5:1 AA on cream; use var(--accent-text))`
        );
        const opens = (line.match(/\{/g) || []).length;
        const closes = (line.match(/\}/g) || []).length;
        depth += opens - closes;
        if (inDarkMedia && depth <= mediaDepth) {
            inDarkMedia = false;
            mediaDepth = -1;
        }
    }
    ok(depth === 0, `${file} has unbalanced braces (depth=${depth})`);
}

// 2. DESIGN.md Flat-By-Default & sharp-radius checks
const baseCss = read('styles/base.css');
ok(baseCss.includes('.skip-link'), 'styles/base.css defines .skip-link');
ok(!/\.theme-toggle-btn:hover\s*\{[^}]*translateY\(-/s.test(baseCss), 'styles/base.css has no hover lift on .theme-toggle-btn');

const layoutCss = read('styles/layout.css');
ok(!/\.lcs-card\s*\{[^}]*box-shadow:\s*0\s+4px/s.test(layoutCss), 'styles/layout.css removes drop shadow on .lcs-card');
ok(!/\.lcs-badge\s*\{[^}]*border-radius:\s*999px/s.test(layoutCss), 'styles/layout.css removes pill radius on .lcs-badge');
ok(!/\.lcs-feature-btn:hover\s*\{[^}]*translateY\(-/s.test(layoutCss), 'styles/layout.css removes hover lift on .lcs-feature-btn');

const compCss = read('styles/components.css');
ok(!/\.app-toast\s*\{[^}]*border-radius:\s*20px/s.test(compCss), 'styles/components.css aligns .app-toast radius to --radius-sm');
ok(!/\.app-toast\s*\{[^}]*box-shadow:\s*0\s+4px/s.test(compCss), 'styles/components.css removes drop shadow on .app-toast');
ok(!/\.lsn-diacritic-popover\s*\{[^}]*box-shadow:\s*var\(--shadow-md/s.test(compCss), 'styles/components.css removes drop shadow on .lsn-diacritic-popover');

// 3. index.html + init.js navigation landmarks, skip link, aria-current
const indexHtml = read('index.html');
ok(indexHtml.includes('class="skip-link" href="#main-content"'), 'index.html has skip-to-content link');
ok(indexHtml.includes('id="main-nav" aria-label="Main navigation"'), 'index.html #main-nav has aria-label');
ok(indexHtml.includes('<main class="content" id="main-content" tabindex="-1">'), 'index.html <main> has #main-content target');
const navItemsMatch = indexHtml.match(/<div class="nav-items">([\s\S]*?)<\/div>/);
ok(navItemsMatch, 'index.html has .nav-items');
const navBtns = navItemsMatch[1].match(/<button\b[^>]*>/g) || [];
ok(navBtns.length === 6, 'index.html has 6 main nav buttons');
for (const btn of navBtns) {
    ok(btn.includes('type="button"'), `main nav button missing type="button": ${btn}`);
}

const initJs = read('engine/init.js');
ok(initJs.includes("setAttribute('aria-current', 'page')"), 'engine/init.js sets aria-current="page" on active nav tab');
ok(initJs.includes("removeAttribute('aria-current')"), 'engine/init.js clears aria-current on inactive nav tabs');

// 4. manifest.webmanifest WCAG 1.3.4 Orientation (no portrait lock)
const manifest = JSON.parse(read('manifest.webmanifest'));
ok(manifest.orientation !== 'portrait-primary' && manifest.orientation !== 'portrait', 'manifest.webmanifest does not lock orientation to portrait (WCAG 1.3.4)');

// 5. Legal pages (privacy, terms, credits): <main> landmark + accessible link contrast (#B23A18)
for (const page of ['privacy.html', 'terms.html', 'credits.html']) {
    const html = read(page);
    ok(html.includes('<main>') && html.includes('</main>'), `${page} has <main> landmark`);
    ok(!html.includes('#E65100'), `${page} does not use low-contrast #E65100 link colour`);
    ok(html.includes('#B23A18'), `${page} uses AA-compliant #B23A18 link colour`);
}

// 6. ROADMAP #157 WCAG lang leftovers
const lessonsJs = read('engine/lessons.js');
ok(lessonsJs.includes('isEnglishFrame'), 'engine/lessons.js markTargetLanguage guards English-framed ___ MC questions');
const culturalJs = read('engine/cultural-exam.js');
ok(culturalJs.includes('class="hce-row-en" lang="en"'), 'engine/cultural-exam.js marks .hce-row-en with lang="en"');

// 7. Cloudflare Workers Capacitor Android CORS parity
const workers = [
    'cloudflare-worker/sync-worker.js',
    'cloudflare-worker/tts-worker.js',
    'cloudflare-worker/stt-worker.js',
    'cloudflare-worker/bug-report-proxy.js',
    'cloudflare-worker/gloss-worker.js',
    'cloudflare-worker/grader-worker.js',
];
for (const w of workers) {
    const src = read(w);
    ok(src.includes('(https?|capacitor):\\/\\/(localhost|127\\.0\\.0\\.1)') || src.includes('https://localhost'), `${w} allows https://localhost and capacitor://localhost for Capacitor Android/iOS`);
}

console.log(`PASS: F18 release-gate regression checks (${checks} assertions)`);
