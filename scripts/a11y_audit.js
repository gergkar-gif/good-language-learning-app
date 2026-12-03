// WCAG 2.2 AA audit of lesson step types with axe-core (ROADMAP 157).
// Renders the first step of each type found in the given lessons and runs
// axe on the lesson screen. Covers static rules only (contrast, labels,
// names, ARIA); it can't judge keyboard flow, screen-reader output or
// language of parts (lang attributes), which need a manual check.
//
//   python scripts/dev-server.py 8133 &
//   npm i --no-save axe-core
//   node scripts/a11y_audit.js hu light a1.01 a1.05 a2.10 b1.03 c1.02
//   node scripts/a11y_audit.js es-es dark a1.01-01 a2.05-02 b2.10-02
//
// Lesson ids are the file stems with the first '-' as '.'. Exit 1 on any
// violation. BASE overrides the server URL.
const { chromium } = require('playwright');
const fs = require('fs');
let axePath;
try { axePath = process.env.AXE_PATH || require.resolve('axe-core/axe.min.js'); }
catch (e) { console.error('axe-core not found: run `npm i --no-save axe-core` or set AXE_PATH to axe.min.js'); process.exit(2); }
const AXE = fs.readFileSync(axePath, 'utf8');
const BASE = process.env.BASE || 'http://localhost:8133';
const [course, scheme, ...lessons] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
  await ctx.addInitScript(() => { try { localStorage.setItem('parlour_first_open_completed', 'true'); } catch (e) {} });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/index.html?lang=${course}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startLesson === 'function' && !document.getElementById('boot-screen'), null, { timeout: 20000 });
  await page.addScriptTag({ content: AXE });
  const agg = {};
  const seen = new Set();
  for (const lesson of lessons) {
    await page.evaluate(id => startLesson(id), lesson);
    await page.waitForSelector('#lesson-screen:not(.hidden) #lesson-content > *', { timeout: 10000 }).catch(()=>{});
    const n = await page.evaluate(() => currentLesson ? currentLesson.steps.length : 0);
    for (let i = 0; i < n; i++) {
      const type = await page.evaluate(i => { const s = currentLesson.steps[i]; return (s.type || 'screen') + (s.exerciseType ? ':' + s.exerciseType : '') + (s.format ? ':' + s.format : ''); }, i);
      if (seen.has(type)) continue; seen.add(type);
      await page.evaluate(i => { currentStepIndex = i; renderStep(); }, i).catch(e => {});
      await page.waitForTimeout(300);
      const v = await page.evaluate(async () => (await axe.run(document.getElementById('lesson-screen') || document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } })).violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0,3).map(x => x.target.join(' ') + ' :: ' + (x.failureSummary||'').split('\n')[1] + ' :: ' + x.html.slice(0,110)) })));
      for (const x of v) { const k = x.id; (agg[k] = agg[k] || { impact: x.impact, where: [] }).where.push(lesson + '#' + i + ' ' + type + ' -> ' + x.nodes.join(' | ')); }
    }
  }
  if (!Object.keys(agg).length) console.log('No WCAG 2.2 AA violations found.');
  console.log('step types seen:', [...seen].join(', '));
  for (const [k, x] of Object.entries(agg)) { console.log(`\n${k} (${x.impact}) x${x.where.length}`); x.where.slice(0, 6).forEach(w => console.log('  ' + w.slice(0, 420))); }
  await b.close();
  process.exitCode = Object.keys(agg).length ? 1 : 0;
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
