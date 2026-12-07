// WCAG 2.2 AA audit of the screens outside lessons (ROADMAP 157): Workshop
// drillers and exams, the A1 level test, Decks, the Library story reader and
// word popup, and Journey's sub-views. Lesson steps: scripts/a11y_audit.js.
// Also prints how many elements carry a target-language lang attribute.
//
//   python scripts/dev-server.py 8133 &
//   npm i --no-save axe-core
//   node scripts/a11y_audit_screens.js hu light
//   node scripts/a11y_audit_screens.js es-es dark
//
// Exit 1 on any violation. BASE overrides the server URL.
const { chromium } = require('playwright');
const fs = require('fs');
let axePath;
try { axePath = process.env.AXE_PATH || require.resolve('axe-core/axe.min.js'); }
catch (e) { console.error('axe-core not found: run `npm i --no-save axe-core` or set AXE_PATH to axe.min.js'); process.exit(2); }
const AXE = fs.readFileSync(axePath, 'utf8');
const BASE = process.env.BASE || 'http://localhost:8133';
let violations = 0;
const [course, scheme] = process.argv.slice(2);
const DRILLERS = { hu: ['speaking','writing','hu-verb-studio','hu-cultural-exam','hu-ecl-a1-exam','hu-ecl-b2-exam','hu-ecl-c1-exam','verbs','listening','grammar','vocabulary','translation','music','video'],
  'es-latam': ['speaking','writing','es-grammar-studio','es-dele-b1-exam','es-dele-c1-exam','verbs','listening','grammar','vocabulary','translation','music','video'], 'es-es': ['speaking','writing','es-grammar-studio','es-ccse-exam','es-dele-a1-exam','es-dele-b2-exam','es-dele-c1-exam','verbs','listening','grammar','vocabulary','translation','music','video'] };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
  await ctx.addInitScript(() => { try { localStorage.setItem('parlour_first_open_completed', 'true'); } catch (e) {} });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const boot = async () => { await page.goto(`${BASE}/index.html?lang=${course}`, { waitUntil: 'load' }); await page.waitForFunction(() => typeof showTab === 'function' && !document.getElementById('boot-screen'), null, { timeout: 20000 }); await page.addScriptTag({ content: AXE }); };
  const ax = async (label) => { await page.waitForTimeout(1200);
    const v = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } })).violations.map(v => `${v.id}(${v.impact},${v.nodes.length}): ` + v.nodes.slice(0,2).map(x => ((x.failureSummary||'').split('\n')[1]||'').trim().slice(0,110) + ' :: ' + x.html.slice(0,90)).join(' | ')));
    const tgt = await page.evaluate(() => document.querySelectorAll('body [lang]:not([lang="en"])').length);
    violations += v.length; console.log(`${label.padEnd(30)} ${v.length ? '\n    ' + v.join('\n    ') : 'clean'}   [target-lang elements: ${tgt}]`); };
  await boot();
  for (const id of DRILLERS[course] || []) {
    await page.evaluate(() => showTab('drills'));
    const ok = await page.evaluate(async id => { try { await Workshop.open(id); return true; } catch (e) { return 'ERR ' + e.message; } }, id);
    if (ok !== true) { console.log('workshop:' + id, ok); continue; }
    await ax('workshop:' + id);
    await page.evaluate(() => { try { Workshop.close && Workshop.close(); } catch (e) {} });
  }
  await boot();
  await page.evaluate(async () => { try { await LevelTest.open('A1'); } catch (e) { console.log(e); } }); await ax('leveltest:A1');
  await boot();
  await page.evaluate(() => showTab('review')); await page.waitForTimeout(800);
  await page.evaluate(() => { const d = document.querySelector('[data-open-deck]'); d && d.click(); }); await ax('decks:open-deck');
  await page.evaluate(() => { const r = document.querySelector('[data-review-deck]:not([disabled]), [data-open-learn]'); r && r.click(); }); await ax('decks:study');
  await boot();
  await page.evaluate(() => showTab('reader')); await page.waitForTimeout(2000);
  await page.locator('[data-story-id]:visible').first().click(); await page.waitForSelector('.story-body', { timeout: 10000 }).catch(() => {});
  await ax('library:story');
  await page.evaluate(() => { const w = document.querySelector('.story-body .word'); w && w.click(); }); await ax('library:word-popup');
  await boot();
  await page.evaluate(() => showTab('journey')); await page.waitForTimeout(500);
  const views = await page.evaluate(() => [...document.querySelectorAll('[data-jr-view]')].map(e => e.getAttribute('data-jr-view')));
  for (const vname of [...new Set(views)].slice(0, 8)) { await page.evaluate(v => { const e = document.querySelector(`[data-jr-view="${v}"]`); e && e.click(); }, vname); await ax('journey:' + vname); await page.evaluate(() => showTab('journey')); }
  if (errs.length) console.log('PAGE ERRORS:', [...new Set(errs)].slice(0, 5).join(' || '));
  await b.close();
  process.exitCode = violations ? 1 : 0;
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
