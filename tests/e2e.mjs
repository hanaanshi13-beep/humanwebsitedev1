// HUMAN end-to-end checks. Run against a built preview:  npm run build && npm run preview &  then  npm run test:e2e
// Uses the Playwright library directly (no test runner dependency). Results print as PASS / FAIL with the test ID
// from the master prompt (K03 / K06). Nothing here sends data anywhere except the local preview server (the opt-in
// APP-LIVE test, run only with E2E_LIVE_PROTO=1, also loads the separately hosted app prototype).
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:4321';
const results = [];
const browser = await chromium.launch();

async function ctx(opts = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const page = await c.newPage();
  page.consoleErrors = [];
  page.requests = [];
  page.on('console', (m) => m.type() === 'error' && page.consoleErrors.push(m.text()));
  page.consoleWarnings = [];
  page.on('console', (m) => m.type() === 'warning' && page.consoleWarnings.push(m.text()));
  page.on('pageerror', (e) => page.consoleErrors.push(String(e)));
  page.on('request', (r) => page.requests.push({ url: r.url(), method: r.method(), body: r.postData() }));
  return page;
}
async function test(id, name, fn) {
  // E2E_ONLY=<regex> runs just the matching test ids (for quick re-checks)
  if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY).test(id)) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push({ id, name, status: 'PASS' });
  } catch (e) {
    results.push({ id, name, status: 'FAIL', note: String(e.message || e).split('\n')[0] });
  }
  // live progress on stderr, so a long run can be followed (the summary still prints at the end on stdout)
  if (process.env.E2E_PROGRESS) process.stderr.write(`${results.at(-1).status} ${id} ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const go = async (page, path) => {
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
};
const ROUTES = ['/', '/women', '/men', '/explore-plans', '/about', '/faq', '/waitlist', '/privacy', '/terms', '/medical-disclaimer'];
// A stand-in for the hosted app prototype: the suite never contacts the real host (see APP-LIVE for that).
const mockProto = async (page, { delay = 0 } = {}) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://autonomous-blue-llmsbapm.edgeone.dev/**', async (r) => {
    if (delay) await new Promise((x) => setTimeout(x, delay));
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/')) return r.fulfill({ status: 200, contentType: 'image/png', body: png });
    if (u.pathname === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stand-in prototype</title><body style="margin:0;background:#101213;color:#eee;font:16px sans-serif"><p style="padding:24px">Stand-in prototype</p></body>' });
    return r.fulfill({ status: 404, body: 'not found' });
  });
};


// ---------- homepage ----------
// On the homepage the navigation is absent during the opening film and returns with the next section.
const pastHero = async (p) => {
  await p.evaluate(() => {
    const n = document.querySelector('[data-ih] ~ section');
    scrollTo({ top: n.getBoundingClientRect().top + scrollY, behavior: 'instant' });
  });
  await p.waitForTimeout(450);
};
const heroOnly = (p) =>
  p.evaluate(() => {
    const stage = document.querySelector('[data-ih-stage]');
    const vis = (e) => {
      const c = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.01 && r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0;
    };
    const hd = document.querySelector('[data-header]');
    return {
      header: vis(hd),
      interactive: [...stage.querySelectorAll('a, button')].filter(vis).map((e) => e.getAttribute('aria-label') || e.textContent.trim()),
      text: stage.innerText.replace(/\s+/g, ' ').trim(),
      headerFocusable: [...hd.querySelectorAll('a, button')].some((e) => !e.closest('[inert]')),
    };
  });

await test('E2E-01', 'Direct load /: exact headline; opening shows only eyebrow, wordmark, headline and arrow; no missing assets, no console errors', async () => {
  const p = await ctx();
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, '/');
  const h1 = await p.locator('h1').innerText();
  assert(/^HOW WELL DO YOU\s+know your health\?$/.test(h1.trim()), `headline was "${h1}"`);
  const l1 = await p.locator('.hero__l1').evaluate((e) => getComputedStyle(e).textTransform + '|' + e.textContent);
  assert(l1 === 'uppercase|How well do you', 'line 1 styling');
  const l2 = await p.locator('.hero__l2').evaluate((e) => getComputedStyle(e).fontStyle + '|' + e.textContent);
  assert(l2 === 'italic|know your health?', 'line 2 styling');
  const o = await heroOnly(p);
  assert(!o.header && !o.headerFocusable, 'navigation visible or focusable on the opening screen');
  assert(o.interactive.length === 1 && o.interactive[0] === 'Continue to the next section', 'opening controls: ' + JSON.stringify(o.interactive));
  assert(/^THE INVISIBLE SIDE OF YOUR HEALTH HOW WELL DO YOU know your health\?$/i.test(o.text), 'opening text: ' + o.text);
  assert((await p.locator('h1').count()) === 1, 'h1 count');
  assert(failed.length === 0, 'failed requests: ' + failed.join(', '));
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('GATE1-390', 'Hero at 390x844: eyebrow, wordmark, headline and arrow in that order on one centre line, all inside the first viewport', async () => {
  const p = await ctx({ viewport: { width: 390, height: 844 } });
  await go(p, '/');
  const r = [];
  for (const sel of ['.ih__eyebrow', '[data-ih-slot]', '.hero h1', '[data-ih-go]']) r.push(await p.locator(sel).boundingBox());
  r.forEach((b, i) => {
    assert(b && b.y >= 0 && b.y + b.height <= 844 && b.x >= 0 && b.x + b.width <= 390, `element ${i} outside first viewport`);
    assert(Math.abs(b.x + b.width / 2 - 195) <= 2, `element ${i} off the centre line by ${b.x + b.width / 2 - 195}`);
    if (i) assert(b.y >= r[i - 1].y + r[i - 1].height, `element ${i} overlaps the one above`);
  });
  assert(r[3].width >= 44 && r[3].height >= 44, 'arrow touch target too small');
  await p.context().close();
});

await test('GATE1-1440', 'Hero at 1440x900: one centred composition; wordmark dominant; headline lines centred, unclipped; arrow near the foot', async () => {
  const p = await ctx();
  await go(p, '/');
  const box = (sel) => p.locator(sel).boundingBox();
  const [eb, art, l1, l2, go_] = [await box('.ih__eyebrow'), await box('[data-ih-slot]'), await box('.hero__l1'), await box('.hero__l2'), await box('[data-ih-go]')];
  for (const [n, b] of Object.entries({ eyebrow: eb, wordmark: art, line1: l1, line2: l2, arrow: go_ })) {
    assert(Math.abs(b.x + b.width / 2 - 720) <= 2, `${n} off centre by ${Math.round(b.x + b.width / 2 - 720)}px`);
    assert(b.y >= 0 && b.y + b.height <= 900, `${n} outside first viewport`);
  }
  assert(art.width >= 1440 * 0.84 && art.width <= 1440 * 0.92, 'wordmark width ' + Math.round(art.width));
  assert(eb.y + eb.height <= art.y && art.y + art.height <= l1.y && l1.y + l1.height <= l2.y + 8 && l2.y + l2.height <= go_.y, 'order or overlap');
  assert(art.y - (eb.y + eb.height) >= 20 && art.y - (eb.y + eb.height) <= 46, 'eyebrow gap ' + (art.y - eb.y - eb.height));
  assert(go_.y + go_.height / 2 > 900 * 0.86, 'arrow not near the foot');
  assert(go_.width >= 48 && go_.width <= 58, 'arrow diameter ' + go_.width);
  const clipped = await p.locator('.hero h1').evaluate((e) => e.scrollWidth > e.clientWidth + 1);
  assert(!clipped, 'headline clipped');
  const st = await p.evaluate(() => {
    const a = getComputedStyle(document.querySelector('.hero__l1'));
    const b = getComputedStyle(document.querySelector('.hero__l2'));
    return { w: a.fontWeight, fa: a.fontFamily, fb: b.fontFamily, sb: b.fontStyle, ra: parseFloat(b.fontSize) / parseFloat(a.fontSize) };
  });
  assert(Number(st.w) >= 750 && /Hanken/.test(st.fa) && /Instrument Serif/.test(st.fb) && st.sb === 'italic' && st.ra > 1.1, JSON.stringify(st));
  await p.context().close();
});

// ── INSIDE HUMAN hero film ──────────────────────────────────────────────────────────────────────────────────────
const ihAt = async (p, f) => {
  await p.evaluate((f) => {
    const t = document.querySelector('[data-ih-track]');
    const span = t.offsetHeight - document.querySelector('[data-ih-stage]').offsetHeight;
    scrollTo({ top: span * f, behavior: 'instant' });
  }, f);
  await p.waitForTimeout(220);
};
const ihState = (p) =>
  p.evaluate(() => {
    const sec = document.querySelector('[data-ih]');
    const vb = sec.querySelector('[data-ih-art]').getAttribute('viewBox').split(/\s+/).map(Number);
    return {
      act: sec.dataset.ihAct,
      vb,
      open: Number(sec.querySelector('[data-ih-open]').getAttribute('r')),
      dark: Number(getComputedStyle(sec.querySelector('[data-ih-dark]')).opacity),
      copy: Number(getComputedStyle(sec.querySelector('.hero__title')).opacity),
      inert: sec.querySelector('.hero__title').inert,
      arrow: Number(getComputedStyle(sec.querySelector('[data-ih-next]')).opacity),
      arrowInert: sec.querySelector('[data-ih-next]').inert,
      pulse: getComputedStyle(sec.querySelector('.ih__halo')).animationName,
      nav: document.querySelector('[data-header]').dataset.ihNav,
      film: sec.classList.contains('is-film'),
    };
  });

await test('IH-01', 'INSIDE HUMAN: five letters H-U-M-A-N, each clipped to its own letterform and carrying its assigned photograph; one eye image only', async () => {
  const p = await ctx();
  await go(p, '/');
  const d = await p.evaluate(() =>
    [...document.querySelectorAll('[data-ih-letter]')].map((g) => ({
      k: g.dataset.ihLetter,
      clip: g.getAttribute('clip-path'),
      imgs: [...g.querySelectorAll('image')].map((i) => i.getAttribute('href')),
      x: g.getBoundingClientRect().x,
    })),
  );
  assert(d.map((l) => l.k).join('') === 'human', 'letters: ' + d.map((l) => l.k).join(''));
  // the portal's A06 is the same file as the U photograph, so the build may serve it under either name
  const want = { h: 'A01-blood-tube', u: /u-female|A06-womens-portrait/, m: 'm-eye', a: 'a-couple', n: 'n-mature-man' };
  for (const l of d) {
    assert(l.clip === `url(#ih-clip-${l.k})`, l.k + ' clip ' + l.clip);
    assert(l.imgs.length === 1 && (want[l.k] instanceof RegExp ? want[l.k].test(l.imgs[0]) : l.imgs[0].includes(want[l.k])), l.k + ' photo ' + l.imgs);
    assert(await p.locator(`#ih-clip-${l.k} path`).count(), l.k + ' has no letter path');
  }
  for (let i = 1; i < d.length; i++) assert(d[i].x > d[i - 1].x, 'letters out of order');
  assert((await p.locator('.hero image[href*="m-eye"]').count()) === 1, 'more than one eye image');
  assert((await p.locator('.hero video, .hero canvas').count()) === 0, 'video or canvas in the hero');
  await p.context().close();
});

await test('IH-02', 'INSIDE HUMAN: scroll drives statement → entering M → full-screen eye → darkness, and reverses exactly', async () => {
  const p = await ctx();
  await go(p, '/');
  const s0 = await ihState(p);
  assert(s0.film && s0.act === '1' && s0.copy === 1 && !s0.inert && s0.dark === 0 && s0.open === 0, 'start ' + JSON.stringify(s0));
  assert(s0.arrow === 1 && !s0.arrowInert && s0.pulse !== 'none' && s0.nav === 'hidden', 'arrow/nav at start ' + JSON.stringify(s0));
  await ihAt(p, 0.2);
  const s2 = await ihState(p);
  assert(s2.act === '2' && Math.abs(s2.vb[2] - s0.vb[2]) < 0.5, 'wordmark should hold still while the photographs move');
  await ihAt(p, 0.7);
  const s4 = await ihState(p);
  assert(s4.vb[2] < 120, 'eye not full-screen: viewBox width ' + s4.vb[2]);
  assert(Math.abs(s4.vb[0] + s4.vb[2] / 2 - 270.6) < 1 && Math.abs(s4.vb[1] + s4.vb[3] / 2 - 66.4) < 1, 'camera not centred on the pupil');
  assert(s4.open > Math.hypot(s4.vb[2], s4.vb[3]) / 2, 'letter still masks the eye: r=' + s4.open);
  assert(s4.copy === 0 && s4.inert, 'hero copy still present during the eye');
  assert(s4.dark === 0, 'darkness too early');
  assert(s4.arrow === 0 && s4.arrowInert && s4.pulse === 'none', 'arrow still present over the eye');
  assert(s4.nav === 'hidden', 'navigation over the film');
  await ihAt(p, 1);
  const s6 = await ihState(p);
  assert(s6.act === '6' && s6.dark === 1, 'end ' + JSON.stringify(s6));
  await ihAt(p, 0.7);
  const r4 = await ihState(p);
  assert(JSON.stringify(r4.vb.map((v) => v.toFixed(2))) === JSON.stringify(s4.vb.map((v) => v.toFixed(2))) && r4.dark === 0, 'reverse to the eye differs');
  await ihAt(p, 0);
  const r0 = await ihState(p);
  assert(JSON.stringify(r0) === JSON.stringify(s0), 'reverse to start differs: ' + JSON.stringify(r0));
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('IH-03', 'INSIDE HUMAN arrow: targets the real next section, plays the film on the way, lands with the hero released, focus moved, navigation back; interruptible; repeat clicks safe', async () => {
  const p = await ctx();
  await go(p, '/');
  const info = await p.evaluate(() => {
    const a = document.querySelector('[data-ih-go]');
    const n = document.querySelector('[data-ih] ~ section');
    return { href: a.getAttribute('href'), tag: a.tagName, name: a.getAttribute('aria-label'), next: n.id, first: document.querySelector('main section + section, main > section:nth-of-type(2)')?.id };
  });
  assert(info.tag === 'A' && info.href === '#' + info.next && info.next === 'what-is-human', JSON.stringify(info));
  assert(info.name === 'Continue to the next section', 'accessible name: ' + info.name);
  // keyboard: the arrow is the first focusable thing after the skip link
  await p.keyboard.press('Tab');
  await p.keyboard.press('Tab');
  assert(await p.evaluate(() => document.activeElement.matches('[data-ih-go]')), 'arrow not reachable by keyboard right after the skip link');
  await p.keyboard.press('Enter');
  await p.locator('[data-ih-go]').click({ force: true }).catch(() => {}); // a second activation mid-travel
  await p.waitForFunction(() => scrollY > 1500, null, { timeout: 15000 });
  const mid = await p.evaluate(() => ({ y: scrollY, act: document.querySelector('[data-ih]').dataset.ihAct }));
  assert(mid.y > 300 && Number(mid.act) >= 3, 'film not playing during travel: ' + JSON.stringify(mid));
  // the travel takes up to 4.6 s so the film is never rushed; it ends by moving focus to the introduction
  await p.waitForFunction(() => document.activeElement === document.querySelector('#what-is-human'), null, { timeout: 90000 });
  await p.waitForTimeout(500);
  const end = await p.evaluate(() => {
    const n = document.querySelector('#what-is-human');
    const hd = document.querySelector('[data-header]');
    const first = n.querySelector('.eyebrow, h2').getBoundingClientRect();
    return { top: n.getBoundingClientRect().top, focus: document.activeElement === n, nav: hd.dataset.ihNav, inert: hd.inert, op: getComputedStyle(hd).opacity, hb: hd.querySelector('.site-header__shell').getBoundingClientRect().bottom, first: first.top, dark: getComputedStyle(document.querySelector('[data-ih-dark]')).opacity };
  });
  assert(end.top >= 0 && end.top < 80, 'landed at ' + end.top);
  assert(end.dark === '1', 'landed before the film had finished');
  assert(end.focus, 'focus did not move to the next section');
  assert(end.nav === 'shown' && !end.inert && Number(end.op) > 0.95, 'navigation did not return: ' + JSON.stringify(end));
  assert(end.first >= end.hb, 'first line of the next section sits under the header');
  const y1 = await p.evaluate(() => scrollY);
  await p.waitForTimeout(400);
  assert((await p.evaluate(() => scrollY)) === y1, 'page still moving after arrival');
  await p.locator('.site-header .nav a[href="/explore-plans"]').click();
  await p.waitForURL('**/explore-plans');
  // interruption
  await go(p, '/');
  await p.locator('[data-ih-go]').click();
  await p.waitForTimeout(600);
  await p.mouse.wheel(0, 5);
  await p.waitForTimeout(300);
  const a = await p.evaluate(() => scrollY);
  await p.waitForTimeout(700);
  const b = await p.evaluate(() => scrollY);
  assert(a === b && a < 2000, `wheel did not take over: ${a} → ${b}`);
  await p.context().close();
});

await test('IH-06', 'Homepage navigation: hidden and inert through the whole film, returns with the next section, hides again on the way back, no flicker at the boundary', async () => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const p = await ctx({ viewport: vp });
    await go(p, '/');
    const nav = () => p.evaluate(() => { const h = document.querySelector('[data-header]'); const c = getComputedStyle(h); return { s: h.dataset.ihNav, inert: h.inert, vis: c.visibility, pe: c.pointerEvents }; });
    for (const f of [0, 0.02, 0.3, 0.6, 0.9, 1]) {
      await ihAt(p, f);
      await p.waitForTimeout(300);
      const n = await nav();
      assert(n.s === 'hidden' && n.inert && n.vis === 'hidden' && n.pe === 'none', `${vp.width} nav at ${f}: ${JSON.stringify(n)}`);
    }
    await pastHero(p);
    let n = await nav();
    assert(n.s === 'shown' && !n.inert && n.vis === 'visible', `${vp.width} nav after hero: ${JSON.stringify(n)}`);
    // small movements around the boundary must not toggle it
    const flips = await p.evaluate(async () => {
      const h = document.querySelector('[data-header]');
      const n = document.querySelector('[data-ih] ~ section');
      const base = n.getBoundingClientRect().top + scrollY - innerHeight * 0.62;
      let last = null, count = 0;
      for (let i = 0; i < 24; i++) {
        scrollTo({ top: base + (i % 2 ? 30 : -30), behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (last !== null && h.dataset.ihNav !== last) count++;
        last = h.dataset.ihNav;
      }
      return count;
    });
    assert(flips <= 1, `${vp.width} navigation flickered ${flips} times at the boundary`);
    await ihAt(p, 0.5);
    await p.waitForTimeout(300);
    n = await nav();
    assert(n.s === 'hidden' && n.inert, `${vp.width} nav did not hide on the way back`);
    await ihAt(p, 0);
    const o = await heroOnly(p);
    assert(!o.header && o.interactive.length === 1, `${vp.width} opening not restored: ${JSON.stringify(o)}`);
    await p.context().close();
  }
  // other pages keep their header from the first pixel
  const q = await ctx();
  await go(q, '/faq');
  assert(await q.locator('.site-header .wordmark').isVisible(), 'header missing on /faq');
  assert(!(await q.evaluate(() => document.querySelector('[data-header]').inert)), 'header inert on /faq');
  await q.context().close();
});

await test('IH-04', 'INSIDE HUMAN: reduced motion and no JavaScript both give one static centred screen; arrow is static and still navigates', async () => {
  for (const opt of [{ reducedMotion: 'reduce' }, { javaScriptEnabled: false }]) {
    const p = await ctx(opt);
    await go(p, '/');
    const d = await p.evaluate(() => {
      const sec = document.querySelector('[data-ih]');
      return {
        film: sec.classList.contains('is-film'), h: sec.offsetHeight, vh: innerHeight,
        anim: [sec.querySelector('.ih__arrow'), sec.querySelector('.ih__arrow svg'), sec.querySelector('.ih__halo')].map((e) => getComputedStyle(e).animationName).join(),
      };
    });
    assert(!d.film && d.h < d.vh * 1.3, JSON.stringify(opt) + ' ' + JSON.stringify(d));
    if (opt.reducedMotion) assert(d.anim === 'none,none,none', 'arrow still animating with reduced motion: ' + d.anim);
    for (const sel of ['.ih__eyebrow', '.hero h1', '[data-ih-art]', '[data-ih-go]']) {
      assert(await p.locator(sel).isVisible(), sel + ' hidden');
      const b = await p.locator(sel).boundingBox();
      assert(Math.abs(b.x + b.width / 2 - 720) <= 2 && b.y + b.height <= 900, sel + ' not centred in the first screen');
    }
    await p.locator('[data-ih-go]').click();
    await p.waitForTimeout(500);
    const top = await p.evaluate(() => document.querySelector('#what-is-human').getBoundingClientRect().top);
    assert(top > -5 && top < 140, JSON.stringify(opt) + ' arrow landed at ' + top);
    if (!opt.reducedMotion) assert(await p.locator('.site-header .wordmark').isVisible(), 'no-JS: header must stay available');
    await p.context().close();
  }
});

await test('IH-05', 'INSIDE HUMAN opening at eleven viewport sizes: no overflow, four elements centred and inside the first screen, no navigation', async () => {
  for (const [w, h] of [[1920, 1080], [1600, 900], [1440, 900], [1366, 768], [1280, 720], [1024, 768], [768, 1024], [430, 932], [390, 844], [375, 667], [360, 640]]) {
    const p = await ctx({ viewport: { width: w, height: h } });
    await go(p, '/');
    const d = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const l1 = document.querySelector('.hero__l1');
      return {
        over: document.documentElement.scrollWidth - innerWidth,
        els: ['.ih__eyebrow', '[data-ih-slot]', '.hero__l1', '.hero__l2', '[data-ih-go]'].map((s) => { const b = r(s); return { s, l: b.left, r: b.right, t: b.top, b: b.bottom }; }),
        l1Lines: Math.round(l1.getBoundingClientRect().height / parseFloat(getComputedStyle(l1).fontSize)),
        eb: parseFloat(getComputedStyle(document.querySelector('.ih__eyebrow')).fontSize),
      };
    });
    assert(d.over <= 0, `${w}x${h} overflow ${d.over}`);
    d.els.forEach((e, i) => {
      assert(e.l >= 0 && e.r <= w + 0.5 && e.t >= 0 && e.b <= h, `${w}x${h} ${e.s} outside the first screen`);
      assert(Math.abs((e.l + e.r) / 2 - w / 2) <= 2, `${w}x${h} ${e.s} off centre`);
      if (i && e.s !== '.hero__l2') assert(e.t >= d.els[i - 1].b - 1, `${w}x${h} ${e.s} overlaps the element above`);
    });
    assert(d.l1Lines === 1, `${w}x${h} first headline line wraps`);
    assert(d.eb >= 10.5, `${w}x${h} eyebrow ${d.eb}px`);
    const wm = d.els[1].r - d.els[1].l;
    assert(wm >= w * (w < 900 ? 0.9 : 0.8), `${w}x${h} wordmark only ${Math.round((wm / w) * 100)}% wide`);
    const o = await heroOnly(p);
    assert(!o.header && o.interactive.length === 1, `${w}x${h} opening not minimal: ${JSON.stringify(o)}`);
    await p.context().close();
  }
});

await test('E2E-03', 'Header waitlist CTA (back after the opening film) opens /waitlist on the opening chapter', async () => {
  const p = await ctx();
  await go(p, '/');
  await pastHero(p);
  await p.locator('.site-header .nav a.btn[href="/waitlist"]').click();
  await p.waitForURL('**/waitlist');
  assert(await p.locator('#hp-h-1').isVisible(), 'opening chapter not shown');
  await p.context().close();
});

await test('E2E-04', 'Arrow reaches the next section; deep links reach Scene 01 and Scene 06 (V3-QA-09 deep anchors)', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/');
  await p.locator('[data-ih-go]').click();
  await p.waitForTimeout(300);
  assert((await p.locator('#what-is-human').boundingBox()).y < 200, 'next section not reached');
  await go(p, '/#scene-01');
  await p.waitForTimeout(300);
  assert((await p.locator('#scene-01').boundingBox()).y < 200, 'scene 01 not reached');
  await go(p, '/#scene-06');
  await p.waitForTimeout(300);
  assert(await p.locator('#s6-title').isVisible(), 'scene 06 heading not visible');
  const y = (await p.locator('#scene-06').boundingBox()).y;
  assert(y > -5 && y < 200, 'deep link landed at ' + y);
  await p.context().close();
});

await test('GATE2-ORDER', 'Eight scenes in locked order; transition line appears exactly once', async () => {
  const p = await ctx();
  await go(p, '/');
  const ids = await p.locator('section[id^="scene-"]').evaluateAll((els) => els.map((e) => e.id));
  assert(ids.join() === 'scene-01,scene-02,scene-03,scene-04,scene-05,scene-06,scene-07,scene-08', ids.join());
  const text = await p.locator('main').innerText();
  const n = (text.match(/another\s+side\s+to your health/gi) || []).length;
  assert(n === 1, `transition line appears ${n} times`);
  await p.context().close();
});

// ---------- Scene 03: phone → overview → heart, then an explorer of eight systems ----------
const s3At = async (p, f, wait = 200) => {
  await p.evaluate((f) => {
    const pin = document.querySelector('.s3__pin');
    const span = pin.offsetHeight - document.querySelector('.s3__stage').offsetHeight;
    scrollTo({ top: pin.getBoundingClientRect().top + scrollY + span * f, behavior: 'instant' });
  }, f);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await p.waitForTimeout(wait);
};
const s3Read = (p) =>
  p.evaluate(() => {
    const sec = document.querySelector('#scene-03');
    const o = (sel) => Number(getComputedStyle(sec.querySelector(sel)).opacity);
    const live = [...sec.querySelectorAll('[data-s3-slot]')].find((i) => Number(i.style.opacity) === 1);
    return {
      p: parseFloat(sec.style.getPropertyValue('--p')),
      state: sec.dataset.state,
      sel: sec.dataset.sel,
      phone: o('[data-s3-phone]'),
      overview: o('[data-s3-l="overview"]'),
      heartlum: o('[data-s3-l="heartlum"]'),
      heart: o('[data-s3-l="heart"]'),
      ex: o('[data-s3-ex]'),
      shown: live ? live.currentSrc || live.src : '',
      title: sec.querySelector('[data-s3-info]:not([style*="display: none"]) [data-f="title"]').textContent.trim(),
      pressed: [...sec.querySelectorAll('[data-s3-sys][aria-pressed="true"]')].map((b) => b.dataset.s3Sys),
      tick: [...sec.querySelectorAll('[data-s3-tick][aria-pressed="true"]')].map((b) => b.dataset.s3Tick),
    };
  });
const S3 = {
  heart: ['04-heart-focus', 'More than a heartbeat.'],
  lungs: ['05-lungs', 'Every breath has a story.'],
  metabolic: ['11-metabolic', 'Energy has an invisible story.'],
  digestion: ['06-digestive', 'What happens after you eat?'],
  thyroid: ['07-thyroid', 'Small gland. Far-reaching influence.'],
  nervous: ['08-nervous', 'A remarkable network.'],
  circulation: ['09-circulation', 'A connection within everything.'],
  reproductive: ['10-reproductive', 'Health changes through life.'],
};
const VIEWS = [{}, { viewport: { width: 390, height: 844 } }];

await test('E2E-05/06', 'Scene 03 guided sequence: phone → enter → overview → heart → explore, in order, and it reverses cleanly', async () => {
  for (const opts of VIEWS) {
    const p = await ctx(opts);
    await go(p, '/');
    const seen = [];
    for (const f of [0.02, 0.25, 0.5, 0.74, 0.95]) {
      await s3At(p, f, 450);
      seen.push(await s3Read(p));
    }
    assert(seen.map((r) => r.state).join() === 'phone,enter,overview,heart,explore', seen.map((r) => r.state).join());
    assert(seen[0].phone > 0.95 && seen[0].overview === 0, `phone state ${JSON.stringify(seen[0])}`);
    assert(seen[2].phone === 0 && seen[2].overview === 1 && seen[2].heartlum === 0, `overview state ${JSON.stringify(seen[2])}`);
    assert(seen[3].overview === 0 && seen[3].heartlum === 1, `luminous heart ${JSON.stringify(seen[3])}`);
    assert(seen[4].heart === 1 && seen[4].ex === 1 && seen[4].shown.includes('04-heart-focus') && seen[4].pressed.join() === 'heart', `explore ${JSON.stringify(seen[4])}`);
    assert(seen[4].title === 'More than a heartbeat.', 'explorer does not start on the heart');
    await s3At(p, 0.02, 500);
    const back = await s3Read(p);
    assert(back.state === 'phone' && back.phone > 0.95 && back.ex === 0 && back.pressed.length === 0, `did not reverse: ${JSON.stringify(back)}`);
    assert(await p.locator('#s3-title').isVisible(), 'heading hidden');
    // never trapped: the page scrolls on past the scene into Scene 04
    await p.evaluate(() => document.querySelector('#scene-04').scrollIntoView({ behavior: 'instant' }));
    assert(await p.locator('#s4-title').isVisible(), 'cannot reach Scene 04');
    assert(p.consoleErrors.length === 0, `console: ${p.consoleErrors[0]}`);
    await p.context().close();
  }
});

await test('S3-GHOST', 'Scene 03: the phone is gone before the overview settles, and no more than two stills ever overlap, briefly', async () => {
  for (const opts of VIEWS) {
    const p = await ctx(opts);
    await go(p, '/');
    let overlap = 0;
    for (let f = 0; f <= 1.0001; f += 0.01) {
      await s3At(p, f, 0);
      const r = await s3Read(p);
      const up = [r.phone, r.overview, r.heartlum].filter((v) => v > 0.02).length;
      // heart-focus sits directly on its luminous twin (same framing), so that pair is a lighting change, not a blend of bodies
      assert(up <= 2, `three stills at ${f.toFixed(2)}: ${JSON.stringify(r)}`);
      if (up === 2) overlap++;
      if (r.state === 'overview' || r.state === 'heart' || r.state === 'explore') assert(r.phone === 0, `phone visible in ${r.state} at ${f.toFixed(2)}`);
      if (r.heart > 0.02) assert(r.overview === 0 && r.phone === 0, `dark heart over another body at ${f.toFixed(2)}`);
    }
    // V1.1 slowed the scene on purpose (longer pin, wider cross-fades), so the budget for two-image handovers is 16%
    assert(overlap <= 16, `handovers too long: ${overlap}% of the scroll`);
    await p.context().close();
  }
});

await test('S3-SYSTEMS', 'Scene 03 explorer: all eight systems, the strip, overview and markers each show the right artwork, copy and selected state', async () => {
  for (const opts of VIEWS) {
    const p = await ctx(opts);
    const mobile = !!opts.viewport;
    await go(p, '/');
    await s3At(p, 0.05);
    assert(await p.locator('[data-s3-ui]').first().evaluate((e) => e.inert), 'system controls live during the phone state');
    assert(!(await p.locator('[data-s3-sys]').first().isVisible()), 'system list visible during the phone state');
    await s3At(p, 0.96, 700);
    assert((await p.locator('[data-s3-sys]').count()) === 8 && (await p.locator('[data-s3-tick]').count()) === 8, 'eight systems, eight markers');
    // positions are measured against the stage itself, so a page scroll by the test driver does not count as movement
    const geom = () => p.evaluate(() => { const st = document.querySelector('.s3__stage').getBoundingClientRect(); return ['.s3__nav', '.s3__strip', '.s3__frame'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left - st.left, r.top - st.top, r.width, r.height].map(Math.round).join(); }).join('|'); });
    const g0 = await geom();
    for (const [k, [file, title]] of Object.entries(S3)) {
      await p.locator(`[data-s3-sys="${k}"]`).click();
      await p.waitForFunction((f) => [...document.querySelectorAll('[data-s3-slot]')].some((i) => i.style.opacity === '1' && (i.currentSrc || i.src).includes(f)), file, { timeout: 5000 });
      const r = await s3Read(p);
      assert(r.title === title && r.pressed.join() === k && r.tick.join() === k && r.sel === k, `${k}: ${JSON.stringify(r)}`);
      assert((await p.locator('[data-s3-slot]').evaluateAll((els) => els.filter((i) => i.style.opacity === '1').length)) === 1, `${k}: not exactly one artwork shown`);
      assert((await geom()) === g0, `${k}: the interface moved`);
    }
    // previous / next wrap around the eight; the strip's markers select directly (wide screens)
    await p.locator('[data-s3-next]').click();
    assert((await s3Read(p)).sel === 'heart', 'next did not wrap to the heart');
    await p.locator('[data-s3-prev]').click();
    assert((await s3Read(p)).sel === 'reproductive', 'previous did not wrap');
    if (!mobile) {
      await p.locator('[data-s3-tick="thyroid"]').click();
      assert((await s3Read(p)).sel === 'thyroid', 'marker did not select');
    }
    // overview, then a marker on the overview illustration opens that system
    await p.locator('[data-s3-over]').click();
    await p.waitForFunction(() => [...document.querySelectorAll('[data-s3-slot]')].some((i) => i.style.opacity === '1' && (i.currentSrc || i.src).includes('02-overview')));
    let r = await s3Read(p);
    assert(r.title === 'One body. Many connected systems.' && r.pressed.length === 0, `overview: ${JSON.stringify(r)}`);
    assert((await p.locator('[data-s3-over]').getAttribute('aria-pressed')) === 'true', 'overview not marked');
    assert((await p.locator('.s3__spot:visible').count()) === 5, 'overview markers missing');
    await p.locator('[data-s3-spot="lungs"]').click();
    await p.waitForFunction(() => [...document.querySelectorAll('[data-s3-slot]')].some((i) => i.style.opacity === '1' && (i.currentSrc || i.src).includes('05-lungs')));
    assert(await p.locator('[data-s3-spots]').evaluate((e) => e.inert), 'overview markers still live on a system view');
    await p.waitForTimeout(450);
    assert((await p.locator('.s3__spot:visible').count()) === 0, 'overview markers left on a system view');
    // rapid switching: the last choice wins and nothing is left half-shown
    for (const k of ['heart', 'nervous', 'digestion', 'thyroid', 'circulation', 'metabolic']) await p.locator(`[data-s3-sys="${k}"]`).click({ delay: 0 });
    await p.waitForFunction(() => [...document.querySelectorAll('[data-s3-slot]')].some((i) => i.style.opacity === '1' && (i.currentSrc || i.src).includes('11-metabolic')), null, { timeout: 5000 });
    await p.waitForTimeout(700);
    r = await s3Read(p);
    assert(r.sel === 'metabolic' && r.title === S3.metabolic[1] && r.pressed.join() === 'metabolic', `rapid: ${JSON.stringify(r)}`);
    assert((await p.locator('[data-s3-slot]').evaluateAll((els) => els.filter((i) => i.style.opacity === '1').length)) === 1, 'rapid: two artworks left visible');
    // scrolling does not reset the choice; scrolling back and returning remembers it
    await p.mouse.wheel(0, 60);
    await p.waitForTimeout(250);
    assert((await s3Read(p)).sel === 'metabolic', 'scroll reset the selection');
    await s3At(p, 0.5, 400);
    assert((await s3Read(p)).ex === 0, 'explorer artwork over the guided sequence');
    await s3At(p, 0.97, 900);
    r = await s3Read(p);
    assert(r.state === 'explore' && r.sel === 'metabolic' && r.shown.includes('11-metabolic'), `selection not remembered: ${JSON.stringify(r)}`);
    assert((await p.locator('#scene-03').count()) === 1 && (await p.locator('[data-s3-sys]').count()) === 8, 'duplicated scene or controls');
    assert(p.consoleErrors.length === 0, `console: ${p.consoleErrors[0]}`);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
    await p.context().close();
  }
});

await test('S3-ENTER', 'Scene 03: the phone’s Explore control and an overview marker both carry the visitor into the explorer; keyboard works', async () => {
  const p = await ctx({ reducedMotion: 'no-preference' });
  await go(p, '/');
  await s3At(p, 0.03, 400);
  await p.locator('[data-s3-enter]').click();
  await p.waitForFunction(() => document.querySelector('#scene-03').dataset.state === 'explore', null, { timeout: 8000 });
  assert(await p.locator('[data-s3-screen]').evaluate((e) => e.inert), 'phone overlay still focusable in the explorer');
  await s3At(p, 0.5, 500);
  await p.locator('[data-s3-spot="thyroid"]').click();
  await p.waitForFunction(() => { const s = document.querySelector('#scene-03'); return s.dataset.state === 'explore' && [...s.querySelectorAll('[data-s3-slot]')].some((i) => i.style.opacity === '1' && (i.currentSrc || i.src).includes('07-thyroid')); }, null, { timeout: 8000 });
  // keyboard: buttons are real buttons; Enter and Space select; arrows move along the list; focus is visible
  await p.locator('[data-s3-sys="lungs"]').focus();
  await p.keyboard.press('Enter');
  assert((await s3Read(p)).sel === 'lungs', 'Enter did not select');
  await p.keyboard.press('ArrowDown');
  assert(await p.evaluate(() => document.activeElement?.getAttribute('data-s3-sys') === 'metabolic'), 'arrow key did not move focus');
  await p.keyboard.press('Space');
  assert((await s3Read(p)).sel === 'metabolic', 'Space did not select');
  const ring = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert(ring !== 'none', 'no visible focus on the system buttons');
  for (const sel of ['[data-s3-sys]', '[data-s3-tick]', '[data-s3-prev]', '[data-s3-next]', '[data-s3-over]', '[data-s3-spot]'])
    for (const b of await p.locator(sel).all()) assert(((await b.getAttribute('aria-label')) || (await b.innerText())).trim().length > 1, `${sel} has no accessible name`);
  await p.context().close();
});

await test('S3-FALLBACK', 'Scene 03 without JavaScript: overview still, all eight systems written out; reduced motion: no pin, explorer available directly', async () => {
  const p = await ctx({ javaScriptEnabled: false });
  await go(p, '/');
  await p.locator('#scene-03').scrollIntoViewIfNeeded();
  assert((await p.locator('.s3__plain article:visible').count()) === 8, 'systems not written out without JS');
  assert((await p.locator('[data-s3-sys]:visible, .s3__spot:visible, .s3__strip:visible').count()) === 0, 'dead controls shown without JS');
  assert((await p.locator('.s3__stage').evaluate((e) => getComputedStyle(e).position)) !== 'sticky', 'pinned without JS');
  assert(Number(await p.locator('[data-s3-l="overview"]').evaluate((e) => getComputedStyle(e).opacity)) === 1, 'overview still hidden without JS');
  assert(!(await p.locator('[data-s3-phone]').isVisible()), 'phone shown without JS');
  assert(/An illustration, not a scan/.test(await p.locator('#scene-03').innerText()), 'disclaimer missing');
  await p.context().close();
  for (const opts of VIEWS) {
    const r = await ctx({ ...opts, reducedMotion: 'reduce' });
    await go(r, '/');
    await r.locator('.s3__frame').scrollIntoViewIfNeeded();
    await r.waitForTimeout(500);
    assert((await r.locator('.s3__stage').evaluate((e) => getComputedStyle(e).position)) !== 'sticky', 'pinned with reduced motion');
    assert((await r.locator('.s3__pin').evaluate((e) => e.offsetHeight)) < 1400, 'long scroll track with reduced motion');
    let st = await s3Read(r);
    assert(st.state === 'explore' && st.sel === 'overview' && st.shown.includes('02-overview'), `reduced: ${JSON.stringify(st)}`);
    for (const k of ['heart', 'reproductive']) {
      await r.locator(`[data-s3-sys="${k}"]`).click();
      await r.waitForFunction((f) => [...document.querySelectorAll('[data-s3-slot]')].some((i) => i.style.opacity === '1' && (i.currentSrc || i.src).includes(f)), S3[k][0]);
      st = await s3Read(r);
      assert(st.title === S3[k][1], `reduced ${k}: ${st.title}`);
    }
    assert(await r.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow with reduced motion');
    await r.context().close();
  }
});

await test('S3-HONEST', 'Scene 03 shows no values, scores or diagnostic claims, keeps the disclaimer, and has no muscular system', async () => {
  const p = await ctx();
  await go(p, '/');
  const t = await p.locator('#scene-03').evaluate((e) => e.textContent);
  assert(/An illustration, not a scan\. It does not show anyone’s results\./.test(t), 'disclaimer missing');
  assert(/Not everyone needs every test/.test(t), 'closing caveat missing');
  assert(!/\b\d+\s?(bpm|mmHg|mg\/dL|%|SpO2)/i.test(t) && !/\b(score|risk level|diagnos(is|e|tic)|your results|muscular)\b/i.test(t.replace(/does not show anyone’s results/g, '')), 'values, scores or diagnostic wording present');
  assert((await p.locator('#scene-03 img[alt]:not([alt=""])').count()) >= 2, 'meaningful images lack descriptions');
  await p.context().close();
});

await test('E2E-07', 'Resize from desktop to mobile inside Scene 03: no overflow, state stays coherent, copy leaves the pin', async () => {
  const p = await ctx();
  await go(p, '/');
  await s3At(p, 0.96, 600);
  await p.locator('[data-s3-sys="lungs"]').click();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(500);
  assert((await p.locator('.s3__copy').evaluate((e) => getComputedStyle(e).position)) !== 'sticky', 'copy still pinned on mobile');
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForTimeout(400);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow in landscape');
  assert((await s3Read(p)).sel === 'lungs', 'selection lost on resize');
  await p.context().close();
});

await test('SIG-3', 'Connected journey: all six stages, lines and planned details are visible at once, in order, with no script state', async () => {
  // V6: the journey is a static plate. Nothing is tabbed, dimmed or gated behind scroll or JavaScript.
  for (const opts of [{}, { viewport: { width: 390, height: 844 } }, { javaScriptEnabled: false }]) {
    const p = await ctx(opts);
    await go(p, '/#scene-06');
    const names = (await p.locator('.s6__name').allInnerTexts()).map((t) => t.trim().toUpperCase());
    assert(names.join(' ') === 'TEST UNDERSTAND ACT TRACK RETEST IMPROVE', `stage order: ${names.join(' ')}`);
    const stages = await p.locator('.s6__stage').all();
    assert(stages.length === 6, `stages: ${stages.length}`);
    for (const st of stages) {
      await st.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await p.waitForFunction((e) => Number(getComputedStyle(e).opacity) === 1, await st.elementHandle(), { timeout: 3000 });
      for (const sel of ['.s6__name', '.s6__line', '.s6__detail']) assert(await st.locator(sel).isVisible(), `${sel} hidden`);
    }
    assert((await p.locator('#scene-06 .s6__stages button').count()) === 0, 'journey should have no controls');
    assert(/None of it is available today/i.test(await p.locator('#scene-06').innerText()), 'planned qualifier missing');
    await p.context().close();
  }
});

// ---------- Scene 05: the report film (six acts, one scroll-driven timeline) ----------
const s5At = async (p, f, wait = 120) => {
  await p.evaluate((f) => {
    const t = document.querySelector('[data-s5-track]');
    const span = t.offsetHeight - document.querySelector('[data-s5-view]').offsetHeight;
    scrollTo({ top: t.getBoundingClientRect().top + scrollY + span * f, behavior: 'instant' });
  }, f);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  if (wait) await p.waitForTimeout(wait);
};
const s5Read = (p) =>
  p.evaluate(() => {
    const sec = document.querySelector('#scene-05');
    const o = (el) => { let v = 1; for (let n = el; n && n !== sec; n = n.parentElement) v *= Number(getComputedStyle(n).opacity); return v; };
    const q = (s) => sec.querySelector(s);
    const rows = [...sec.querySelectorAll('.s5__piece--row')];
    return {
      p: parseFloat(sec.style.getPropertyValue('--p')),
      act: Number(sec.dataset.s5Act),
      lines: [...sec.querySelectorAll('[data-s5-line]')].map((e) => +o(e).toFixed(2)),
      whole: o(q('[data-s5-whole]')),
      pieces: o(q('[data-s5-pieces]')),
      macro: o(q('[data-s5-macro]')),
      paper: rows.map((r) => +o(r.querySelector('img')).toFixed(2)),
      glass: rows.map((r) => +o(r.querySelector('.s5__glass')).toFixed(2)),
      planes: [...sec.querySelectorAll('[data-s5-plane]')].map((e) => +o(e).toFixed(2)),
      moved: rows.map((r) => { const m = new DOMMatrix(getComputedStyle(r).transform); return Math.round(Math.hypot(m.m41, m.m42, m.m43)); }),
      scale: new DOMMatrix(getComputedStyle(q('[data-s5-cam]')).transform).a,
      skipHidden: q('[data-s5-skip]').hidden,
      goInert: q('[data-s5-go]').inert,
    };
  });
const S5_VIEWS = [{}, { viewport: { width: 390, height: 844 } }];

await test('S5-ASSEMBLY', 'Scene 05: the eight slices sit exactly on the founders’ geometry, share one scale and rebuild the report before anything moves', async () => {
  const GEO = { header: [0, 529], cardiovascular: [529, 110], metabolic: [639, 112], hormonal: [751, 116], nutritional: [867, 116], 'clinical-context': [983, 110], 'follow-up': [1093, 111], footer: [1204, 244] };
  for (const opts of S5_VIEWS) {
    const p = await ctx(opts);
    await go(p, '/');
    await s5At(p, 0.08, 400);
    const m = await p.evaluate(() => {
      const doc = document.querySelector('[data-s5-doc]');
      return { H: doc.offsetHeight, W: doc.offsetWidth, pieces: [...document.querySelectorAll('[data-s5-piece]')].map((e) => ({ k: e.dataset.s5Piece, top: e.offsetTop, h: e.offsetHeight, w: e.offsetWidth, left: e.offsetLeft, t: (() => { const m = new DOMMatrix(getComputedStyle(e).transform); return [Math.hypot(m.m41, m.m42, m.m43), m.a]; })(), nat: [e.querySelector('img').naturalWidth, e.querySelector('img').naturalHeight] })) };
    });
    assert(m.pieces.length === 8, `pieces: ${m.pieces.length}`);
    assert(Math.abs(m.W / m.H - 1086 / 1448) < 0.004, `document aspect ${m.W}/${m.H}`);
    for (const pc of m.pieces) {
      const [y, h] = GEO[pc.k];
      assert(Math.abs(pc.top - (y / 1448) * m.H) <= 1 && Math.abs(pc.h - (h / 1448) * m.H) <= 1, `${pc.k} is off its recorded position: top ${pc.top}, height ${pc.h}`);
      assert(pc.left === 0 && Math.abs(pc.w - m.W) <= 1, `${pc.k} is not full width`);
      assert(pc.nat[0] === 1086 && pc.nat[1] === h, `${pc.k} image was resized: ${pc.nat}`);
      assert(pc.t[0] < 0.5 && Math.abs(pc.t[1] - 1) < 0.001, `${pc.k} has moved before the deconstruction`);
    }
    const r = await s5Read(p);
    assert(r.whole === 1 && r.pieces === 0, 'the whole report should be the one on screen before separation');
    await p.context().close();
  }
});

await test('S5-FILM', 'Scene 05: six acts in order, one statement at a time, one picture of the report at a time, and it plays backwards', async () => {
  for (const opts of S5_VIEWS) {
    const p = await ctx(opts);
    const wideView = !opts.viewport;
    await go(p, '/');
    assert((await p.locator('[data-s5-view]').evaluate((e) => getComputedStyle(e).position)) === 'sticky', 'stage is not pinned');
    const [vw, vh, w] = await p.evaluate(() => { const v = document.querySelector('[data-s5-view]'); return [v.clientWidth, v.clientHeight, innerWidth]; });
    assert(vw === w && vh >= (await p.evaluate(() => innerHeight)) - 1, 'stage is not full-viewport');
    const want = { 0.05: 1, 0.35: 2, 0.5: 3, 0.64: 4, 0.76: 5, 0.95: 6 };
    const seen = {};
    for (let f = 0; f <= 1.0001; f += 0.0125) {
      await s5At(p, f, 0);
      const r = await s5Read(p);
      const up = r.lines.filter((v) => v > 0.6).length;
      assert(up <= 1, `two statements readable at ${f.toFixed(3)}: ${r.lines}`);
      assert(r.lines.filter((v) => v > 0.25).length <= 2, `three statements at ${f.toFixed(3)}`);
      // one picture of the report at a time
      assert(!(r.whole > 0.02 && r.pieces > 0.02), `whole report and slices together at ${f.toFixed(3)}`);
      if (r.macro > 0.5) assert(r.whole * 1 < 0.05 || (await p.evaluate(() => Number(getComputedStyle(document.querySelector('[data-s5-cam]')).opacity))) < 0.05, `macro plate and report together at ${f.toFixed(3)}`);
      if (Math.max(...r.planes) > 0.05) assert(r.macro === 0 && r.whole === 0 && Math.max(...r.paper) < 0.05, `paper or macro behind the final planes at ${f.toFixed(3)}`);
      if (Math.max(...r.planes) > 0.95) assert(Math.max(...r.glass) < 0.05, `six planes and three planes together at ${f.toFixed(3)}`);
      for (let i = 0; i < 6; i++) assert(r.paper[i] + r.glass[i] <= 1.02, `row ${i}: paper and glass both strong at ${f.toFixed(3)}`);
      seen[f.toFixed(2)] = r;
    }
    for (const [f, act] of Object.entries(want)) {
      await s5At(p, Number(f), 60);
      const r = await s5Read(p);
      assert(r.act === act, `act at ${f}: ${r.act}`);
      assert(r.lines[act - 1] > 0.9, `statement ${act} not shown at ${f}: ${r.lines}`);
    }
    await s5At(p, 0.26, 60);
    assert((await s5Read(p)).scale > 1.8, 'the camera approach is too small to feel like entering the page');
    if (wideView) { await s5At(p, 0.35, 60); assert((await s5Read(p)).macro === 1, 'macro plate missing on a wide screen'); }
    await s5At(p, 0.535, 60);
    let r = await s5Read(p);
    assert(r.pieces === 1 && Math.min(...r.moved) > 6 && new Set(r.moved).size >= 5 && Math.min(...r.paper) > 0.9, `rows did not separate independently: ${JSON.stringify(r.moved)}`);
    await s5At(p, 0.706, 60);
    r = await s5Read(p);
    assert(Math.min(...r.glass) > 0.9 && Math.max(...r.paper) < 0.1, `paper did not become glass: ${JSON.stringify([r.paper, r.glass])}`);
    await s5At(p, 0.82, 60);
    r = await s5Read(p);
    assert(r.planes.length === 3 && Math.min(...r.planes) > 0.95, `three planes missing: ${r.planes}`);
    assert((await p.locator('[data-s5-plane] .s5__plane-label').allInnerTexts()).map((t) => t.trim().toUpperCase()).join() === 'CONTEXT,QUESTIONS,NEXT STEPS', 'plane labels');
    // backwards: glass returns to paper, paper to the sheet, the sheet to the opening shot
    await s5At(p, 0.535, 60);
    r = await s5Read(p);
    assert(Math.max(...r.planes) === 0 && Math.max(...r.glass) < 0.05 && Math.min(...r.paper) > 0.9, `did not return to paper: ${JSON.stringify(r)}`);
    await s5At(p, 0.05, 60);
    r = await s5Read(p);
    assert(r.whole === 1 && r.pieces === 0 && Math.max(...r.moved) === 0 && r.macro === 0 && r.lines[0] > 0.9 && Math.abs(r.scale - 1) < 0.02, `did not return to the opening: ${JSON.stringify(r)}`);
    // same scroll position, same picture
    await s5At(p, 0.6, 60);
    const a = JSON.stringify(await s5Read(p));
    await s5At(p, 0.9, 30);
    await s5At(p, 0.6, 60);
    assert(a === JSON.stringify(await s5Read(p)), 'the film is not deterministic');
    // disclosure always there; never trapped; no overflow; no errors
    assert(await p.locator('.s5__view .s5__disclosure').isVisible(), 'disclosure hidden');
    await p.evaluate(() => document.querySelector('#scene-06').scrollIntoView({ behavior: 'instant' }));
    assert(await p.locator('#s6-title').isVisible(), 'cannot reach Scene 06');
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
    assert(p.consoleErrors.length === 0, `console: ${p.consoleErrors[0]}`);
    await p.context().close();
  }
});

await test('S5-SKIP', 'Scene 05: Skip animation jumps to the closing shot; the continue link works only when shown; resize keeps the film coherent', async () => {
  const p = await ctx();
  await go(p, '/');
  await s5At(p, 0.1, 200);
  let r = await s5Read(p);
  assert(!r.skipHidden && r.goInert, `controls at the start: ${JSON.stringify([r.skipHidden, r.goInert])}`);
  await p.locator('[data-s5-skip]').focus();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(400);
  r = await s5Read(p);
  assert(r.p > 0.95 && r.act === 6 && r.lines[5] > 0.9 && r.skipHidden && !r.goInert, `after skip: ${JSON.stringify(r)}`);
  assert(await p.evaluate(() => document.activeElement?.matches('[data-s5-go]')), 'focus not moved to the continue link');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(900);
  assert((await p.evaluate(() => location.hash)) === '#scene-06', 'continue link did not go to Scene 06');
  await s5At(p, 0.5, 100);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(500);
  r = await s5Read(p);
  // the track is shorter on a phone, so the same pixel offset lands later in the film; what matters is a coherent frame
  assert(r.lines.filter((v) => v > 0.6).length <= 1 && !(r.whole > 0.02 && r.pieces > 0.02) && !(Math.max(...r.planes) > 0.05 && Math.max(...r.paper) > 0.05), `incoherent after resize: ${JSON.stringify(r)}`);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow after resize');
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForTimeout(400);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow in landscape');
  await p.context().close();
});

await test('S5-FALLBACK', 'Scene 05 with reduced motion or without JavaScript: a still (report, three ideas, closing line, link), no pinned film', async () => {
  for (const opts of [{ reducedMotion: 'reduce' }, { javaScriptEnabled: false }, { reducedMotion: 'reduce', viewport: { width: 390, height: 844 } }]) {
    const p = await ctx(opts);
    await go(p, '/');
    await p.locator('#scene-05').scrollIntoViewIfNeeded();
    assert(!(await p.locator('[data-s5-track]').isVisible()), 'film shown');
    assert(await p.locator('.s5__still').isVisible(), 'still missing');
    assert((await p.locator('#scene-05').evaluate((e) => e.offsetHeight)) < 2200, 'long scroll track without the film');
    const t = await p.locator('.s5__still').innerText();
    for (const w of ['CONTEXT', 'What matters?', 'QUESTIONS', 'What should I ask?', 'NEXT STEPS', 'What happens next?', 'Illustrative report. No patient results.']) assert(t.toUpperCase().includes(w.toUpperCase()), `still is missing: ${w}`);
    assert(await p.locator('.s5__still-report').isVisible(), 'report image missing in the still');
    assert((await p.locator('.s5__still a[href="#scene-06"]').count()) === 1, 'link to Scene 06 missing');
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow');
    await p.context().close();
  }
});

await test('S5-HONEST', 'Scene 05 adds no values, scores or findings, shows no anatomy, and keeps its disclosure and a text equivalent', async () => {
  const p = await ctx();
  await go(p, '/');
  const t = await p.locator('#scene-05').evaluate((e) => e.textContent);
  assert(/Illustrative report\. No patient results\./.test(t), 'disclosure missing');
  assert(!/\d\s?(mg|mmol|bpm|%|\/)/i.test(t) && !/\b(score|abnormal|high risk|diagnos|your results?)\b/i.test(t), 'values or diagnostic wording in code-rendered text');
  assert((await p.locator('#s5-title').innerText()).includes('Getting tested is only the beginning'), 'heading text equivalent missing');
  const imgs = await p.locator('#scene-05 img').evaluateAll((els) => els.map((e) => e.currentSrc || e.src));
  assert(imgs.every((u) => /human-s05-/.test(u)), `unexpected image in Scene 05: ${imgs.find((u) => !/human-s05-/.test(u))}`);
  assert((await p.locator('#scene-05 [data-s5-piece] img[alt=""]').count()) === 8, 'decorative slices are announced');
  assert((await p.locator('#scene-05 button, #scene-05 a').count()) <= 3, 'unexpected controls');
  await p.context().close();
});

await test('E2E-08', 'Keyboard: every homepage link/button is reachable and shows a focus indicator', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/');
  const total = await p.locator('main a[href], main button, header a[href]:visible, footer a[href]').count();
  let seen = 0;
  for (let i = 0; i < total + 12; i++) {
    await p.keyboard.press('Tab');
    const ok = await p.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return null;
      const s = getComputedStyle(a);
      return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
    });
    if (ok === null) break;
    assert(ok, 'no focus ring on ' + (await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80))));
    seen++;
  }
  assert(seen >= 20, `only ${seen} focus stops`);
  await p.context().close();
});

await test('E2E-09', 'Reduced motion: every route fully visible, no sticky pin, no hidden reveal states (V3-QA-04)', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  for (const r of ROUTES) {
    await go(p, r);
    const hidden = await p.evaluate(
      () => [...document.querySelectorAll('[data-reveal]')].filter((e) => getComputedStyle(e).opacity === '0').length,
    );
    assert(hidden === 0, `${r}: ${hidden} hidden reveal elements`);
  }
  await p.context().close();
});

await test('E2E-10/11', 'Portals navigate to /women and /men (mouse and keyboard); garnet and teal worlds applied', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/');
  await p.locator('a.portal--her').click();
  await p.waitForURL('**/women');
  const her = await p.locator('.seg__one').evaluate((e) => getComputedStyle(e).backgroundColor);
  assert(her === 'rgb(36, 16, 24)', 'her bg ' + her);
  await go(p, '/');
  await p.locator('a.portal--him').focus();
  await p.keyboard.press('Enter');
  await p.waitForURL('**/men');
  const him = await p.locator('.seg__one').evaluate((e) => getComputedStyle(e).backgroundColor);
  assert(him === 'rgb(9, 29, 31)', 'him bg ' + him);
  await p.context().close();
});

await test('HER-01', 'HUMAN for Her: six sections with the approved copy word for word, in plain language; old sections gone', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/women');
  const heads = await p.evaluate(() => [...document.querySelectorAll('main h1, main h2')].map((h) => [...h.querySelectorAll('.mask > span')].map((s) => s.textContent.trim()).join(' / ')));
  const want = ['Preventive health. / Designed for women.', 'Women’s bodies / work differently.', 'The health issues / that matter to women.', 'More than / a routine blood test.', 'Know your health. / Stay informed.', 'Be among / the first.'];
  assert(JSON.stringify(heads) === JSON.stringify(want), 'headlines: ' + JSON.stringify(heads));
  assert((await p.locator('main > section').count()) === 6, 'section count');
  const text = (await p.locator('main').evaluate((e) => e.textContent)).replace(/\s+/g, ' ');
  for (const t of [
    'HUMAN for Her',
    'HUMAN is building a preventive health platform in India that focuses on women’s hormones, health markers and conditions that are often overlooked in routine health checkups.',
    'From periods and hormonal changes to energy levels and metabolism, women have different health needs.',
    'We believe health checkups should take these differences into account.',
    'Hormonal imbalances, PCOS and irregular periods.', 'Thyroid-related changes in energy, mood and weight.', 'Iron deficiency, vitamin deficiencies and anaemia.', 'Blood sugar, cholesterol and weight management.', 'Menstrual health, fertility and menopause.', 'Energy levels, physical performance and recovery.',
    'We are designing an experience that helps women:', 'Understand which health tests are relevant to them.', 'Make sense of their blood test results.', 'Understand potential health risks.', 'Take informed steps towards better health.', 'Track changes in their health over time.',
    'The aim is to make health information easier to understand and act on.',
    'Understand what’s happening inside your body.', 'Make sense of your results.', 'Take informed steps with professional guidance.', 'Follow changes in your health.', 'Check relevant health markers when needed.', 'Use what you learn to make better health decisions.',
    'We’re building HUMAN for Her to make preventive healthcare more relevant and accessible to women in India.',
    'Currently in development. Testing and medical services are not yet available.',
  ]) assert(text.includes(t), 'missing copy: ' + t);
  const areas = await p.locator('.sg-areas__list h3').allTextContents();
  assert(areas.join('|') === 'Hormonal health|Thyroid health|Nutritional health|Metabolic health|Reproductive health|Fitness and wellbeing', areas.join('|'));
  const steps = await p.locator('.sg-journey .seg__stages h3').allTextContents();
  assert(steps.join('|') === 'Test|Understand|Act|Track|Retest|Improve', steps.join('|'));
  for (const gone of ['A more thoughtful way', 'one-size-fits-all', 'Three themes', 'design intentions', 'We’re developing', 'India’s first', 'India\'s first']) assert(!text.includes(gone), 'obsolete or unverified copy still present: ' + gone);
  assert(/planned areas of focus/i.test(text), 'areas not labelled as planned');
  assert(/Delhi NCR/.test(text) && /across India/.test(text) && /not medical advice|is medical advice/.test(text), 'eligibility, pilot or medical note missing');
  assert((await p.locator('main .status-pill').count()) === 1 && (text.match(/in development/gi) || []).length <= 3, 'development notice should appear once, not throughout');
  await p.context().close();
});

await test('HER-02', 'HUMAN for Her: site typography reused, links work, mobile layout holds', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/404'); // reference page for the site's display heading
  const ref = await p.evaluate(() => { const h = getComputedStyle(document.querySelector('main .display')); const e = getComputedStyle(document.querySelector('main .display em')); return [h.fontFamily, h.fontWeight, h.textTransform, e.fontFamily, e.fontStyle].join('|'); });
  await go(p, '/women');
  const all = await p.evaluate(() => [...document.querySelectorAll('main h1, main h2')].map((h) => { const c = getComputedStyle(h); const e = getComputedStyle(h.querySelector('em')); return [c.fontFamily, c.fontWeight, c.textTransform, e.fontFamily, e.fontStyle].join('|'); }));
  assert(all.every((v) => v === ref), 'heading typography differs from the site: ' + all.find((v) => v !== ref));
  const fams = await p.evaluate(() => [...new Set([...document.querySelectorAll('main *')].map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/"/g, '').trim()))]);
  assert(fams.every((f) => /Hanken Grotesk Variable|Instrument Serif/.test(f)), 'font families: ' + fams.join(', '));
  const links = await p.evaluate(() => [...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')));
  assert(links.filter((h) => h === '/waitlist').length === 2 && links.includes('#understanding') && links.includes('/#scene-06') && links.includes('/faq') && links.includes('/men'), 'links: ' + links.join(', '));
  assert((await p.locator('#understanding').count()) === 1, 'Explore further target missing');
  await p.locator('main .seg__cta a.btn').click();
  await p.waitForURL('**/waitlist');
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  for (const w of [360, 390, 768]) {
    const m = await ctx({ viewport: { width: w, height: 800 }, reducedMotion: 'reduce' });
    await go(m, '/women');
    assert((await m.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, w + 'px overflow');
    assert(!(await m.evaluate(() => [...document.querySelectorAll('main h1, main h2')].some((h) => h.scrollWidth > h.clientWidth + 1))), w + 'px headline clipped');
    await m.context().close();
  }
  await p.context().close();
});

await test('HIM-01', 'HUMAN for Him: six sections with the approved copy word for word; indicators, numbering and microcopy as specified; old sections gone', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/men');
  const heads = await p.evaluate(() => [...document.querySelectorAll('main h1, main h2')].map((h) => [...h.querySelectorAll('.mask > span')].map((s) => s.textContent.trim()).join(' / ')));
  const want = ['Preventive health. / Designed for men.', 'Feeling healthy / isn’t the whole picture.', 'The health issues / that matter to men.', 'More than / a routine blood test.', 'Know your health. / Stay informed.', 'Be among / the first.'];
  assert(JSON.stringify(heads) === JSON.stringify(want), 'headlines: ' + JSON.stringify(heads));
  assert((await p.locator('main > section').count()) === 6, 'section count');
  const text = (await p.locator('main').evaluate((e) => e.textContent)).replace(/\s+/g, ' ');
  for (const t of [
    'HUMAN for Him',
    'HUMAN is building a preventive health platform in India with a focus on men’s hormones, health markers, physical wellbeing and common health risks.',
    'High cholesterol, high blood pressure and diabetes can develop without noticeable symptoms.',
    'Regular health checkups can help you identify potential health risks early and make more informed decisions about your health.',
    'Testosterone levels and hormonal imbalances.', 'Cholesterol, blood pressure and heart disease risk.', 'Blood sugar, diabetes and weight management.', 'Vitamin deficiencies, iron levels and nutrition.', 'Fertility, sexual health and prostate health.', 'Muscle health, strength, energy and recovery.',
    'Our planned areas of focus.',
    'We’re building an experience that helps men understand their health beyond a standard blood test report.',
    'Know which health tests are relevant to you.', 'Understand your hormones and blood test results.', 'Identify potential health risks early.', 'Make informed decisions about your health.', 'Track your health and physical wellbeing over time.',
    'Our goal is to make health information easier to understand and act on.',
    'Get relevant health tests.', 'Make sense of your results.', 'Take informed steps with professional guidance.', 'Follow changes in your health over time.', 'Check relevant health markers when needed.', 'Use what you learn to make better health decisions.',
    'Explore the complete HUMAN approach', 'Our planned approach to preventive healthcare.',
    'We’re building HUMAN for Him to make preventive healthcare more relevant, accessible and easier to understand for men in India.',
    'Open to people across India. First pilot planned for Delhi NCR.',
    'Currently in development. Testing and medical services are not yet available.',
    'does not provide medical advice', 'qualified healthcare professional',
  ]) assert(text.includes(t), 'missing copy: ' + t);
  const labels = await p.evaluate(() => [...document.querySelectorAll('main > section:not(.seg__hero) .eyebrow')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  assert(labels.join('|') === '01Understanding men’s health|02What we’re focusing on|03Our approach|04The HUMAN approach|05Join HUMAN', 'section indicators: ' + labels.join('|'));
  assert((await p.locator('.sg-areas__list h3').allTextContents()).join('|') === 'Hormonal health|Heart health|Metabolic health|Nutritional health|Reproductive health|Fitness and recovery', 'areas order');
  assert((await p.locator('.sg-areas__list li.is-lead h3').allTextContents()).join('|') === 'Hormonal health|Heart health|Fitness and recovery', 'emphasised areas');
  assert((await p.locator('.sg-approach__list--num li').count()) === 5 && (await p.locator('.sg-approach__n').allTextContents()).join() === '01,02,03,04,05', 'numbered points');
  assert((await p.locator('.sg-journey .seg__stages h3').allTextContents()).join('|') === 'Test|Understand|Act|Track|Retest|Improve' && (await p.locator('.seg__stage-n').allTextContents()).join() === '01,02,03,04,05,06', 'journey steps');
  for (const gone of ['Go beyond', 'what you can see', 'than how you feel', 'Three themes', 'design intentions', 'We’re developing', 'India’s first', 'scare tactics']) assert(!text.includes(gone), 'obsolete or unverified copy still present: ' + gone);
  assert((await p.locator('main .status-pill').count()) === 1 && (text.match(/in development/gi) || []).length <= 3, 'development notice should appear once');
  await p.context().close();
});

await test('HIM-02', 'HUMAN for Him and for Her: same structure and hierarchy, site typography, working links, layouts hold at phone, tablet and desktop', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const shape = async (r) => { await go(p, r); return p.evaluate(() => [...document.querySelectorAll('main > section')].map((s) => [s.className.replace(/\s+/g, ' '), s.querySelectorAll('h1, h2').length, s.querySelectorAll('h3').length, s.querySelectorAll('a.btn').length].join(':')).join(' | ')); };
  const [a, b] = [await shape('/women'), await shape('/men')];
  assert(a === b, `structure differs:\n${a}\n${b}`);
  await go(p, '/404'); // reference page for the site's display heading
  const ref = await p.evaluate(() => { const h = getComputedStyle(document.querySelector('main .display')); const e = getComputedStyle(document.querySelector('main .display em')); return [h.fontFamily, h.fontWeight, h.letterSpacing === 'normal' ? 0 : (parseFloat(h.letterSpacing) / parseFloat(h.fontSize)).toFixed(3), h.textTransform, e.fontFamily, e.fontStyle, e.fontWeight].join('|'); });
  await go(p, '/men');
  const all = await p.evaluate(() => [...document.querySelectorAll('main h1, main h2')].map((h) => { const c = getComputedStyle(h); const e = getComputedStyle(h.querySelector('em')); return [c.fontFamily, c.fontWeight, (parseFloat(c.letterSpacing) / parseFloat(c.fontSize)).toFixed(3), c.textTransform, e.fontFamily, e.fontStyle, e.fontWeight].join('|'); }));
  assert(all.every((v) => v === ref), 'heading typography differs from the site: ' + all.find((v) => v !== ref) + ' vs ' + ref);
  const fams = await p.evaluate(() => [...new Set([...document.querySelectorAll('main *')].map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/"/g, '').trim()))]);
  assert(fams.every((f) => /Hanken Grotesk Variable|Instrument Serif/.test(f)), 'font families: ' + fams.join(', '));
  assert(await p.evaluate(() => document.fonts.check('700 20px "Hanken Grotesk Variable"') && document.fonts.check('italic 400 20px "Instrument Serif"')), 'site fonts not actually loaded');
  const links = await p.evaluate(() => [...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')));
  assert(links.filter((h) => h === '/waitlist').length === 2 && links.includes('#understanding') && links.includes('/#scene-06') && links.includes('/faq') && links.includes('/women'), 'links: ' + links.join(', '));
  assert(await p.locator('.seg__hero-photo img').first().evaluate((i) => i.complete && i.naturalWidth > 0), 'hero photograph missing');
  await p.locator('main .sg-journey a.link').click();
  await p.waitForURL('**/#scene-06');
  await go(p, '/men');
  await p.locator('main .sg-micro a').click();
  await p.waitForURL('**/faq');
  await go(p, '/men');
  await p.locator('main .seg__hero a.btn').click();
  await p.waitForURL('**/waitlist');
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  for (const [w, h] of [[360, 640], [390, 844], [768, 1024], [1440, 900]]) {
    const m = await ctx({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
    await go(m, '/men');
    assert((await m.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, w + 'px overflow');
    assert(!(await m.evaluate(() => [...document.querySelectorAll('main h1, main h2')].some((x) => x.scrollWidth > x.clientWidth + 1))), w + 'px headline clipped');
    await m.context().close();
  }
  // entrance motion still runs with motion allowed
  const q = await ctx();
  await go(q, '/men');
  // reveals fire as each element enters the viewport, so walk the section the way a reader would
  const hiddenBefore = await q.evaluate(() => [...document.querySelectorAll('.sg-areas__list [data-reveal]')].filter((e) => Number(getComputedStyle(e).opacity) < 0.5).length);
  assert(hiddenBefore > 0, 'entrance motion is not armed (nothing waits to be revealed)');
  for (let i = 0; i < 6; i++) {
    await q.evaluate((i) => document.querySelectorAll('.sg-areas__list li')[i].scrollIntoView({ block: 'center' }), i);
    await q.waitForTimeout(350);
  }
  await q.waitForTimeout(1200);
  const left = await q.evaluate(() => [...document.querySelectorAll('.sg-areas [data-reveal]')].filter((e) => Number(getComputedStyle(e).opacity) < 0.95).length);
  assert(left === 0, left + ' elements in the areas section never finished revealing');
  await q.context().close();
  await p.context().close();
});

await test('E2E-12', 'Mobile menu: opens as modal, focus trapped, ESC closes, focus returns, page does not scroll', async () => {
  const p = await ctx({ viewport: { width: 390, height: 844 } });
  await go(p, '/');
  assert(!(await p.locator('[data-menu-open]').isVisible()), 'menu button visible on the opening screen');
  await pastHero(p);
  await p.locator('[data-menu-open]').click();
  assert(await p.locator('dialog.mobile-menu[open]').isVisible(), 'menu not open');
  assert(await p.evaluate(() => document.querySelector('dialog').matches(':modal')), 'not modal');
  for (let i = 0; i < 12; i++) {
    await p.keyboard.press('Tab');
    const inside = await p.evaluate(() => !!document.activeElement.closest('dialog') || document.activeElement === document.body);
    assert(inside, 'focus escaped the menu');
  }
  const y0 = await p.evaluate(() => scrollY);
  await p.mouse.wheel(0, 600);
  assert((await p.evaluate(() => scrollY)) === y0, 'background scrolled');
  await p.keyboard.press('Escape');
  assert(!(await p.locator('dialog.mobile-menu').isVisible()), 'menu still open');
  assert(await p.evaluate(() => document.activeElement.hasAttribute('data-menu-open')), 'focus not returned');
  await p.locator('[data-menu-open]').click();
  await p.locator('dialog a[href="/explore-plans"]').click();
  await p.waitForURL('**/explore-plans');
  await p.context().close();
});

await test('E2E-13', 'The planned experience: honest status that matches the showcase below it (a prototype in development, example screens shown below, the service not yet available), still a schematic with no media, and no direct link to the prototype’s host anywhere on the homepage', async () => {
  const p = await ctx();
  await go(p, '/');
  const t = (await p.locator('#app').innerText()).replace(/\s+/g, ' ');
  assert(/We’re prototyping an app to carry the connected journey\. Explore an interactive prototype below\./.test(t), 'introduction: ' + t.slice(0, 200));
  assert(/A prototype is in development\./i.test(t) && /Example app screens are shown below\./i.test(t) && /The service is not yet available for purchase or use\./i.test(t) && /A schematic of the planned journey — not a screen from the app\./i.test(t), 'status copy: ' + t);
  assert(!/None are shown yet|No screens are shown yet|once they’re ready to share/i.test(t), 'obsolete "no screens yet" copy remains');
  assert((await p.locator('#app img, #app iframe, #app video').count()) === 0, 'media present in the schematic');
  assert((await p.locator('a[href*="edgeone"]').count()) === 0, 'the homepage links straight to the prototype host');
  const app = await p.evaluate(() => [...document.querySelectorAll('main a[href^="/app"]')].map((a) => a.getAttribute('href') + '@' + a.closest('section')?.id));
  assert(app.join() === '/app-preview@app-showcase', 'links to the app page from the homepage: ' + app.join());
  await p.context().close();
});

await test('E2E-43', 'Final homepage CTA and header CTA both go to /waitlist', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/');
  await p.locator('#join a.btn').click();
  await p.waitForURL('**/waitlist');
  await go(p, '/about');
  await p.locator('header .nav a.btn').click();
  await p.waitForURL('**/waitlist');
  await p.context().close();
});

// ---------- interior ----------
await test('E2E-02', 'Logo from an interior page returns home', async () => {
  const p = await ctx();
  await go(p, '/faq');
  await p.locator('header a.wordmark').click();
  await p.waitForURL(BASE + '/');
  await p.context().close();
});

await test('E2E-47', 'Unknown route returns the branded 404 with working recovery links', async () => {
  const p = await ctx();
  const res = await p.goto(BASE + '/definitely-not-a-page');
  assert(res.status() === 404, 'status ' + res.status());
  assert(/isn’t here/.test(await p.locator('h1').innerText()), '404 copy');
  await p.locator('main a[href="/"]').click();
  await p.waitForURL(BASE + '/');
  await p.context().close();
});

await test('E2E-38/39', 'Every core route loads directly with one h1, a <main>, no console errors; Back/Forward works', async () => {
  const p = await ctx();
  for (const r of ROUTES) {
    await go(p, r);
    assert((await p.locator('h1:visible').count()) === 1, r + ' h1 count');
    assert((await p.locator('main').count()) === 1, r + ' main');
    assert((await p.title()).length > 8, r + ' title');
  }
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await go(p, '/');
  await go(p, '/women');
  await p.goBack();
  assert(p.url() === BASE + '/', 'back');
  await p.goForward();
  assert(p.url().endsWith('/women'), 'forward');
  await p.context().close();
});

await test('OVERFLOW', 'No horizontal overflow on any core route at 320, 360, 390, 768, 1024, 1280, 1440, 1920', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const bad = [];
  for (const w of [320, 360, 390, 768, 1024, 1280, 1440, 1920]) {
    await p.setViewportSize({ width: w, height: w < 500 ? 740 : 900 });
    for (const r of ROUTES) {
      await go(p, r);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) bad.push(`${r}@${w} +${over}px`);
    }
  }
  assert(bad.length === 0, bad.join(', '));
  await p.context().close();
});

await test('E2E-37', 'JavaScript off: homepage story, headline, nav and CTAs all present and visible (V3-QA-01)', async () => {
  const p = await ctx({ javaScriptEnabled: false });
  await go(p, '/');
  assert(await p.locator('h1').isVisible(), 'h1');
  for (const id of ['s1-title', 's3-title', 's6-title', 's8-title', 'join-title']) assert(await p.locator('#' + id).isVisible(), id + ' hidden');
  assert((await p.locator('.s6__detail:visible').count()) === 6, 'stage copy hidden');
  assert(await p.locator('[data-ih-go]').isVisible(), 'arrow');
  assert(await p.locator('.site-header a.btn[href="/waitlist"]').first().isVisible(), 'waitlist CTA in the header');
  await go(p, '/waitlist');
  assert(/needs JavaScript/.test(await p.locator('main').innerText()), 'no-JS waitlist notice');
  await p.context().close();
});

await test('E2E-15/44', 'Images blocked: hero headline and arrow still readable; wordmark still drawn as solid letters (V3-QA-02)', async () => {
  const p = await ctx();
  await p.route('**/*.{webp,png,jpg,jpeg,avif}', (r) => r.abort());
  await go(p, '/');
  assert(await p.locator('h1').isVisible(), 'h1');
  const bg = await p.locator('.hero').evaluate((e) => getComputedStyle(e).backgroundColor);
  assert(bg === 'rgb(242, 238, 230)', 'hero bg ' + bg);
  const ink = await p.locator('.hero h1').evaluate((e) => getComputedStyle(e).color);
  assert(ink.match(/\d+/g).slice(0, 3).reduce((a, v) => a + Number(v), 0) < 200, 'headline not dark on ivory: ' + ink);
  assert((await p.locator('[data-ih-letter] rect').count()) === 5, 'letters have no solid fallback fill');
  assert(await p.locator('[data-ih-go]').isVisible(), 'arrow');
  await p.context().close();
});

await test('CLAIMS', 'No invented counters, prices, testimonials, partners or live-service claims on any route', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const banned = /10,?000\+|₹\s?\d|Rs\.?\s?\d|testimonial|trusted by|our doctors|our partners|book (a|your) (test|consultation)|limited spots|reserve your (spot|place)\b|now available|live now/i;
  for (const r of ROUTES) {
    await go(p, r);
    const t = await p.locator('body').innerText();
    const m = t.match(banned);
    assert(!m, `${r}: "${m && m[0]}"`);
  }
  await p.context().close();
});

await test('NO-TRACKERS', 'No third-party requests on any core route (no analytics, pixels, remote fonts) (V3-QA-19). /app-preview embeds the separately hosted prototype: its one permitted host is checked in APP-01', async () => {
  const p = await ctx();
  for (const r of ROUTES) await go(p, r);
  const ext = p.requests.filter((q) => !q.url.startsWith(BASE) && !q.url.startsWith('data:'));
  assert(ext.length === 0, ext.map((q) => q.url).join(', '));
  await p.context().close();
});

// ---------- HUMAN Portal (/waitlist) ----------
const FIX = '/__test_fixture__/waitlist';
const ch = (p) => p.locator('[data-hp]').getAttribute('data-chapter');
const visibleChapters = (p) => p.evaluate(() => [...document.querySelectorAll('[data-ch]')].filter((c) => !c.hidden).map((c) => c.dataset.ch).join());
const settleTo = async (p, n, ms = 6000) => {
  await p.waitForFunction((n) => document.querySelector('[data-hp]').dataset.chapter === String(n) && document.querySelector('[data-fx]').hidden, n, { timeout: ms });
  await p.waitForTimeout(150);
};
const begin = async (p) => { await p.locator('[data-begin]').click(); await settleTo(p, 2); };
const toCh3 = async (p, name = 'Asha') => { await begin(p); await p.fill('[name=firstName]', name); await p.locator('[data-form="2"] .hp-btn').click(); await settleTo(p, 3); };
const toCh4 = async (p, name = 'Asha') => { await toCh3(p, name); await p.locator('[data-form="3"] .hp-btn').click(); await settleTo(p, 4); };
const fillCh4 = async (p) => { await p.fill('[name=email]', 'asha@example.com'); await p.check('#hp-consent', { force: true }); };
const useFixture = (p) => p.evaluate((f) => (document.querySelector('[data-hp]').dataset.endpoint = f), FIX);

await test('HP-01', 'Portal: five approved two-line headlines, unchanged; one chapter visible at a time; counter and five-segment progress', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  const heads = await p.evaluate(() => [...document.querySelectorAll('[data-ch] h1')].map((h) => [h.querySelector('.hp__l1').textContent, h.querySelector('.hp__l2').textContent, getComputedStyle(h.querySelector('.hp__l1')).textTransform, getComputedStyle(h.querySelector('.hp__l2')).fontStyle, getComputedStyle(h.querySelector('.hp__l1')).fontFamily, getComputedStyle(h.querySelector('.hp__l2')).fontFamily]));
  const want = [['Welcome', 'to Human.'], ['Let’s get to', 'know you.'], ['What matters', 'to you?'], ['Be among', 'the first.'], ['You’re on', 'the list.']];
  assert(heads.length === 5, 'chapters: ' + heads.length);
  heads.forEach((h, i) => {
    assert(h[0] === want[i][0] && h[1] === want[i][1], `chapter ${i + 1} headline: ${h[0]} / ${h[1]}`);
    assert(h[2] === 'uppercase' && h[3] === 'italic' && /Hanken Grotesk/.test(h[4]) && /Instrument Serif/.test(h[5]), `chapter ${i + 1} type: ${h.slice(2)}`);
  });
  assert((await visibleChapters(p)) === '1', 'visible at start: ' + (await visibleChapters(p)));
  assert((await p.locator('[data-count]').innerText()) === '01' && (await p.locator('[data-seg]').count()) === 5 && (await p.locator('[data-seg].is-done').count()) === 1, 'progress at start');
  for (const t of ['A deeper understanding of your health begins here.', 'Begin your journey', 'A little about you. A new perspective on health.']) assert((await p.locator('.hp1').innerText()).includes(t), 'missing: ' + t);
  await begin(p);
  assert((await visibleChapters(p)) === '2' && (await p.locator('[data-count]').innerText()) === '02' && (await p.locator('[data-seg].is-done').count()) === 2, 'chapter 2 state');
  assert(await p.evaluate(() => document.activeElement.id === 'hp-h-2'), 'focus not moved to the new chapter heading');
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('HP-02', 'Portal assets: every image comes from the supplied library; nothing is enlarged past its source; all load', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, '/waitlist');
  const m = await p.evaluate(() => JSON.parse(document.querySelector('[data-hp]').dataset.manifest));
  assert(Object.keys(m.images).length === 14, 'library size ' + Object.keys(m.images).length);
  const srcs = await p.evaluate(() => [...document.querySelectorAll('.hp img[src]')].map((i) => i.getAttribute('src')));
  const known = Object.values(m.images).map((i) => i.src);
  const base = (u) => u.split('/').pop().split('.')[0].split('_')[0];
  for (const s of srcs) assert(known.some((k) => base(k) === base(s)), 'image outside the library: ' + s);
  for (const [id, i] of Object.entries(m.images)) {
    const r = await p.evaluate((src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth); im.onerror = () => res(0); im.src = src; }), i.src);
    assert(r > 0 && r <= i.w, `${id} served at ${r}px from a ${i.w}px source`);
  }
  assert(failed.length === 0, 'failed requests: ' + failed.join(', '));
  await p.context().close();
});

await test('HP-03', 'Portal signature transition: tube → macro → cells play in order over the page, then hand over to Chapter 02; controls are never trapped', async () => {
  const p = await ctx();
  await go(p, '/waitlist');
  await p.waitForTimeout(900);
  await p.locator('[data-begin]').click();
  const seen = [];
  for (let i = 0; i < 26; i++) {
    seen.push(await p.evaluate(() => {
      const fx = document.querySelector('[data-fx]');
      const o = (k) => { const e = fx.querySelector(`[data-fx-img="${k}"]`); const c = getComputedStyle(e); return c.visibility === 'hidden' ? 0 : Number(c.opacity); };
      return { fx: !fx.hidden, a: o('a'), b: o('b'), c: o('c'), ch: document.querySelector('[data-hp]').dataset.chapter, src: ['a', 'b', 'c'].map((k) => (fx.querySelector(`[data-fx-img="${k}"]`).getAttribute('src') || '').split('/').pop().slice(0, 3)).join() };
    }));
    await p.waitForTimeout(90);
  }
  const first = (f) => seen.findIndex(f);
  const [ia, ib, ic, i2] = [first((s) => s.fx && s.a > 0.9), first((s) => s.b > 0.5), first((s) => s.c > 0.5), first((s) => s.ch === '2')];
  assert(ia >= 0 && ib > ia && ic > ib && i2 >= ic, `order tube/macro/cells/chapter: ${ia}/${ib}/${ic}/${i2}`);
  assert(seen[ia].src === 'A01,A02,A03', 'layers are not A01, A02, A03: ' + seen[ia].src);
  await settleTo(p, 2);
  assert((await visibleChapters(p)) === '2', 'after the film: ' + (await visibleChapters(p)));
  assert(await p.locator('[name=firstName]').isEditable(), 'form not usable after the film');
  // reduced motion: no film layer at all
  const q = await ctx({ reducedMotion: 'reduce' });
  await go(q, '/waitlist');
  await q.locator('[data-begin]').click();
  await q.waitForTimeout(120);
  assert((await ch(q)) === '2' && (await q.evaluate(() => document.querySelector('[data-fx]').hidden)), 'reduced motion should switch at once with no film');
  await q.context().close();
  await p.context().close();
});

await test('HP-04', 'Chapter 02: first name required (error, focus, no advance); age and gender optional; self-describe field appears only on request', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  await begin(p);
  await p.locator('[data-form="2"] .hp-btn').click();
  assert((await ch(p)) === '2', 'advanced without a name');
  assert((await p.locator('#hp-first-err').innerText()) === 'Enter your first name.', 'error text');
  assert(await p.evaluate(() => document.activeElement.id === 'hp-first' && document.activeElement.getAttribute('aria-invalid') === 'true'), 'focus/invalid state');
  assert(!(await p.locator('[data-self-field]').isVisible()), 'self-describe shown by default');
  assert((await p.locator('[name=ageGroup]').count()) === 6 && (await p.locator('[name=gender]').count()) === 4, 'option counts');
  assert((await p.locator('[name=ageGroup]:checked, [name=gender]:checked').count()) === 0, 'something preselected');
  await p.check('#hp-gen-2', { force: true });
  assert(await p.locator('[data-self-field]').isVisible(), 'self-describe not shown');
  await p.check('#hp-gen-0', { force: true });
  assert(!(await p.locator('[data-self-field]').isVisible()), 'self-describe still shown');
  await p.fill('[name=firstName]', 'Asha');
  assert((await p.locator('#hp-first-err').innerText()) === '', 'error not cleared');
  await p.locator('[name=firstName]').press('Enter');
  await settleTo(p, 3);
  await p.context().close();
});

await test('HP-05', 'Chapter 03: ten optional interests, none preselected, independent multi-select; picture follows the active topic; deselecting keeps the rest', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  await toCh3(p);
  const boxes = p.locator('[name=interests]');
  assert((await boxes.count()) === 10 && (await p.locator('[name=interests]:checked').count()) === 0, 'interests / preselection');
  const labels = await p.locator('.hp3 .hp-chip span').allInnerTexts();
  assert(labels.join('|') === 'Preventive health|Fitness & performance|Hormonal health|Heart health|Energy & metabolism|Women’s health|Men’s health|Longevity|Sleep & recovery|Overall wellbeing', labels.join('|'));
  assert((await p.locator('.hp3').innerText()).includes('Select as many as you like.'), 'microcopy');
  const now = () => p.evaluate(() => { const s = document.querySelector('.hp3__slot.is-on .hp3__pic'); return { img: (s.getAttribute('src') || '').split('/').pop().slice(0, 3), label: document.querySelector('[data-topic-label]').textContent, alt: s.alt }; });
  await p.waitForTimeout(500);
  assert((await now()).img === 'A02', 'neutral default: ' + JSON.stringify(await now()));
  const expect = { preventive: 'A01', hormonal: 'A09', heart: 'A03', energy: 'A12', womens: 'A06', mens: 'A10', longevity: 'A11', sleep: 'A07', wellbeing: 'A04' };
  for (const [k, id] of Object.entries(expect)) {
    await p.check('#hp-int-' + k, { force: true });
    await p.mouse.move(2, 2);
    await p.waitForTimeout(450);
    const n = await now();
    assert(n.img === id && n.alt.length > 10, `${k} shows ${n.img}, wanted ${id}`);
  }
  await p.check('#hp-int-fitness', { force: true });
  await p.mouse.move(2, 2);
  await p.waitForTimeout(450);
  assert((await now()).img === 'A05', 'fitness starts on the runners: ' + (await now()).img);
  await p.waitForTimeout(2300);
  assert((await now()).img === 'A08', 'fitness did not move on to the anatomy: ' + (await now()).img);
  assert((await p.locator('[name=interests]:checked').count()) === 10, 'selections lost while pictures changed');
  await p.uncheck('#hp-int-fitness', { force: true });
  await p.uncheck('#hp-int-heart', { force: true });
  assert((await p.locator('[name=interests]:checked').count()) === 8, 'deselecting removed more than one');
  await p.waitForTimeout(450);
  assert((await now()).img === 'A04', 'after deselecting the active topic the picture should fall back to the last chosen: ' + (await now()).img);
  const txt = await p.locator('.hp3__panel').innerText();
  assert(/Illustrative visuals\. Not a personal health assessment\./.test(txt), 'disclaimer missing');
  assert(!/\d+\s?(%|bpm|mg|mmol|ng|score)/i.test(txt), 'a number that looks like a measurement: ' + txt);
  // hover previews without selecting
  await p.uncheck('#hp-int-longevity', { force: true });
  await p.mouse.move(2, 2);
  await p.waitForTimeout(300);
  await p.locator('[data-topic="longevity"]').hover();
  await p.waitForTimeout(450);
  assert((await now()).img === 'A11' && !(await p.locator('#hp-int-longevity').isChecked()), 'hover should preview without selecting');
  await p.context().close();
});

await test('HP-06', 'Chapter 03 under rapid changes: the last request wins, no errors; continuing with nothing selected is allowed', async () => {
  const p = await ctx();
  await go(p, '/waitlist');
  await toCh3(p);
  for (const k of ['heart', 'longevity', 'energy', 'wellbeing', 'hormonal', 'mens']) await p.check('#hp-int-' + k, { force: true });
  await p.mouse.move(2, 2);
  await p.waitForTimeout(1300);
  const img = await p.evaluate(() => (document.querySelector('.hp3__slot.is-on .hp3__pic').getAttribute('src') || '').split('/').pop().slice(0, 3));
  assert(img === 'A10' && (await p.locator('.hp3__slot.is-on').count()) === 1, 'after rapid changes: ' + img);
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  const q = await ctx({ reducedMotion: 'reduce' });
  await go(q, '/waitlist');
  await toCh4(q);
  assert((await ch(q)) === '4', 'could not continue with no interests');
  await q.context().close();
  await p.context().close();
});

await test('HP-07', 'Back keeps everything: name, age, gender, interests and contact details survive going back and forward; browser Back works too', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  await begin(p);
  await p.fill('[name=firstName]', 'Asha');
  await p.check('#hp-age-1', { force: true });
  await p.check('#hp-gen-2', { force: true });
  await p.fill('[name=genderSelf]', 'non-binary');
  await p.locator('[data-form="2"] .hp-btn').click();
  await settleTo(p, 3);
  await p.check('#hp-int-heart', { force: true });
  await p.check('#hp-int-sleep', { force: true });
  await p.locator('[data-form="3"] .hp-btn').click();
  await settleTo(p, 4);
  await p.fill('[name=email]', 'asha@example.com');
  await p.fill('[name=mobile]', '98765 43210');
  await p.fill('[name=city]', 'Jaipur');
  await p.check('#hp-consent', { force: true });
  await p.locator('.hp4 [data-back]').click();
  await settleTo(p, 3);
  assert((await p.locator('[name=interests]:checked').count()) === 2, 'interests lost');
  await p.locator('.hp3 [data-back]').click();
  await settleTo(p, 2);
  assert((await p.inputValue('[name=firstName]')) === 'Asha' && (await p.isChecked('#hp-age-1')) && (await p.isChecked('#hp-gen-2')) && (await p.inputValue('[name=genderSelf]')) === 'non-binary', 'chapter 2 values lost');
  assert((await p.locator('.hp2 [data-back]').count()) === 1 && (await p.locator('.hp1 [data-back]').count()) === 0 && (await p.locator('.hp5 [data-back]').count()) === 0, 'Back should exist on chapters 2–4 only');
  await p.locator('[data-form="2"] .hp-btn').click();
  await settleTo(p, 3);
  await p.locator('[data-form="3"] .hp-btn').click();
  await settleTo(p, 4);
  assert((await p.inputValue('[name=email]')) === 'asha@example.com' && (await p.inputValue('[name=mobile]')) === '98765 43210' && (await p.inputValue('[name=city]')) === 'Jaipur' && (await p.isChecked('#hp-consent')), 'chapter 4 values lost');
  await p.goBack();
  await settleTo(p, 3);
  await p.goForward();
  await settleTo(p, 4);
  assert((await p.inputValue('[name=email]')) === 'asha@example.com', 'history navigation lost the draft');
  await p.context().close();
});

await test('HP-08', 'Chapter 04 validation: email required and checked; mobile and city optional; international numbers accepted; consent required and unchecked by default', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  await toCh4(p);
  assert(!(await p.isChecked('#hp-consent')), 'consent pre-checked');
  assert((await p.inputValue('[name=countryCode]')) === '+91', 'default country code');
  await p.locator('[data-submit]').click();
  assert((await p.locator('#hp-email-err').innerText()) === 'Enter your email address.', 'blank email error');
  assert(/please agree/i.test(await p.locator('#hp-consent-err').innerText()), 'consent error');
  assert(await p.evaluate(() => document.activeElement.id === 'hp-email'), 'focus on first invalid field');
  await p.fill('[name=email]', 'not-an-email');
  await p.locator('[data-submit]').click();
  assert(/like you@example\.com/.test(await p.locator('#hp-email-err').innerText()), 'invalid email error');
  await p.fill('[name=email]', 'asha@example.com');
  await p.check('#hp-consent', { force: true });
  await p.fill('[name=mobile]', '12');
  await p.locator('[data-submit]').click();
  assert(/country code, or leave this blank/.test(await p.locator('#hp-phone-err').innerText()), 'short number accepted');
  // each valid number clears the error left by an invalid one (a valid submit would leave the chapter)
  for (const [cc, n] of [['+91', '98765 43210'], ['+971', '50 123 4567'], ['+44', '7700 900123'], ['+91', '+1 415 555 0132']]) {
    await p.fill('[name=mobile]', '12');
    await p.locator('[data-submit]').click();
    assert((await p.locator('#hp-phone-err').innerText()) !== '' && (await ch(p)) === '4', 'short number accepted');
    await p.fill('[name=countryCode]', cc);
    await p.fill('[name=mobile]', n);
    assert((await p.locator('#hp-phone-err').innerText()) === '', `rejected a valid number ${cc} ${n}`);
  }
  assert((await p.locator('.hp4 a[href="/privacy"]').count()) === 1, 'privacy link');
  // mobile and city are optional: with them empty the form is complete (the demonstration then moves on)
  await p.fill('[name=mobile]', '');
  await p.locator('[data-submit]').click();
  await settleTo(p, 5);
  assert(await p.locator('[data-preview-flag]').isVisible(), 'optional fields blocked the form, or the closing chapter is unlabelled');
  await p.context().close();
});

await test('HP-09', 'Demonstration mode: labelled on every chapter, validation still applies, a valid submit sends and stores NOTHING and shows the personalised closing chapter marked as a demonstration', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  const label = () => p.locator('.hp__mode').innerText();
  assert(/Demonstration — nothing you enter is sent or stored/i.test(await label()) && (await p.locator('.hp__mode').isVisible()), 'demonstration label on chapter 1: ' + (await label()));
  assert((await p.locator('[data-hp]').getAttribute('data-endpoint')) === '', 'an endpoint is configured in the investor build');
  await begin(p);
  assert(await p.locator('.hp__mode').isVisible(), 'label hidden on chapter 2');
  await p.fill('[name=firstName]', 'Asha');
  await p.locator('#hp-gen-0').check({ force: true });
  await p.locator('[data-form="2"] .hp-btn').click();
  await settleTo(p, 3);
  await p.locator('#hp-int-sleep').check({ force: true });
  await p.locator('[data-form="3"] .hp-btn').click();
  await settleTo(p, 4);
  // the standing notice is there before anything is typed
  let n = await p.locator('[data-notice]').innerText();
  assert((await p.locator('[data-notice]').isVisible()) && /This is a demonstration\./.test(n) && /fictional details/.test(n) && /Nothing you enter is sent or stored/.test(n) && /does not register you/.test(n), 'standing notice: ' + n);
  const consent = (await p.locator('.hp__consent').innerText()).replace(/\s+/g, ' ');
  assert(/acknowledge the Privacy Policy/.test(consent) && !/Privacy Notice|draft/i.test(consent), 'consent wording: ' + consent);
  assert((await p.locator('.hp__consent a').getAttribute('href')) === '/privacy', 'consent link');
  // validation is unchanged: an empty submit goes nowhere
  const before = p.requests.length;
  await p.locator('[data-submit]').click();
  await p.waitForTimeout(350);
  assert((await ch(p)) === '4' && (await p.locator('#hp-email-err').innerText()).length > 5 && (await p.locator('#hp-consent-err').innerText()).length > 5, 'validation skipped in the demonstration');
  await fillCh4(p);
  await p.locator('[data-submit]').click();
  await settleTo(p, 5);
  const fin = (await p.locator('.hp5').innerText()).replace(/\s+/g, ' ');
  assert((await p.locator('[data-preview-flag]').isVisible()) && /Demonstration — no registration was made/i.test(fin), 'closing chapter is not marked as a demonstration: ' + fin);
  assert(/Thank you, Asha\./.test(fin) && /Demonstration — nothing you enter is sent or stored/i.test(await label()), 'personalised closing chapter: ' + fin);
  assert(p.requests.slice(before).filter((r) => r.method !== 'GET').length === 0, 'the demonstration made a non-GET request');
  const kept = await p.evaluate(() => ({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, url: location.href, idb: 'databases' in indexedDB ? null : 0 }));
  assert(kept.ls === 0 && kept.ss === 0 && kept.ck === '' && !/asha|example\.com/i.test(kept.url), 'the demonstration kept something: ' + JSON.stringify(kept));
  // back from the closing chapter clears nothing it should not, and the notice is still standing
  await p.goBack();
  await p.waitForTimeout(700);
  assert((await ch(p)) === '4' && /This is a demonstration\./.test(await p.locator('[data-notice]').innerText()), 'notice after Back');
  await p.reload({ waitUntil: 'networkidle' });
  await begin(p);
  assert((await p.inputValue('[name=firstName]')) === '', 'details survived a reload');
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('HP-10', 'No form value reaches the URL, localStorage, sessionStorage, cookies or the console', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const logs = [];
  p.on('console', (m) => logs.push(m.text()));
  await go(p, '/waitlist');
  await toCh4(p, 'Zephyrine');
  await p.fill('[name=email]', 'zephyrine.q@example.com');
  await p.fill('[name=city]', 'Udaipur');
  await p.check('#hp-consent', { force: true });
  await p.locator('[data-submit]').click();
  await p.waitForTimeout(300);
  const dump = await p.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }, document.cookie, history.state]));
  for (const v of ['Zephyrine', 'zephyrine.q', 'Udaipur']) assert(!dump.includes(v) && !logs.join(' ').includes(v), 'leaked: ' + v);
  await p.context().close();
});

await test('HP-11', 'Reload or a forged URL never shows the closing chapter, and the draft is not retained', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  for (const u of ['/waitlist#5', '/waitlist?chapter=5', '/waitlist?success=true', '/waitlist#finale']) {
    await go(p, u);
    assert((await visibleChapters(p)) === '1', u + ' shows chapter ' + (await visibleChapters(p)));
  }
  await go(p, '/waitlist');
  await toCh4(p);
  await p.evaluate(() => history.pushState({ hp: 5 }, '', location.pathname));
  await p.goBack();
  await p.goForward();
  await p.waitForTimeout(500);
  assert((await ch(p)) !== '5', 'history state alone reached the closing chapter');
  await p.reload({ waitUntil: 'networkidle' });
  assert((await visibleChapters(p)) === '1', 'after reload');
  await p.locator('[data-begin]').click();
  await settleTo(p, 2);
  assert((await p.inputValue('[name=firstName]')) === '', 'draft retained across reload');
  await p.context().close();
});

await test('HP-12', '[TEST FIXTURE] Accepted response → closing chapter with the first name; double press sends once; payload carries consent time and notice version', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  let hits = 0;
  let body = null;
  let key = '';
  await p.route('**' + FIX, async (route) => {
    hits++;
    body = JSON.parse(route.request().postData());
    key = route.request().headers()['idempotency-key'];
    await new Promise((r) => setTimeout(r, 350));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'accepted' }) });
  });
  await go(p, '/waitlist');
  await begin(p);
  await p.fill('[name=firstName]', 'Asha');
  await p.check('#hp-age-1', { force: true });
  await p.locator('[data-form="2"] .hp-btn').click();
  await settleTo(p, 3);
  await p.check('#hp-int-heart', { force: true });
  await p.locator('[data-form="3"] .hp-btn').click();
  await settleTo(p, 4);
  await useFixture(p);
  await fillCh4(p);
  await p.locator('[data-submit]').dblclick();
  await p.waitForTimeout(120);
  assert((await ch(p)) === '4' && (await p.locator('[data-submit]').isDisabled()), 'should wait for the server before moving on');
  await settleTo(p, 5);
  assert(hits === 1, 'requests sent: ' + hits);
  assert(body.firstName === 'Asha' && body.ageGroup === '25–34' && body.gender === null && body.interests.join() === 'heart' && body.email === 'asha@example.com' && body.mobile === null && body.city === null && body.waitlistConsent === true, 'payload ' + JSON.stringify(body));
  assert(!Number.isNaN(Date.parse(body.consentAt)) && body.privacyNoticeVersion && key.length > 20, 'consent metadata / idempotency key');
  const t = await p.locator('.hp5').innerText();
  assert(/Thank you, Asha\./.test(t) && /We’ll be in touch as HUMAN takes shape\./.test(t) && /More life\.\s+More moments that matter\./.test(t), 'closing copy: ' + t);
  assert(!(await p.locator('[data-preview-flag]').isVisible()), 'preview label on a real confirmation');
  assert(await p.locator('.hp5 a[href="/"]').isVisible(), 'Return to HUMAN');
  assert((await p.inputValue('[name=email]')) === '', 'details kept in the page after acceptance');
  await p.goBack();
  await p.waitForTimeout(400);
  assert((await ch(p)) === '5', 'Back left the confirmation');
  await p.context().close();
});

await test('HP-13', '[TEST FIXTURE] Server error and network failure → recoverable message, every value kept, retry possible, no closing chapter', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  let mode = '500';
  await p.route('**' + FIX, (route) => (mode === '500' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : mode === 'net' ? route.abort() : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'accepted' }) })));
  await go(p, '/waitlist');
  await toCh4(p);
  await useFixture(p);
  await fillCh4(p);
  await p.fill('[name=city]', 'Jaipur');
  for (const [m, rx] of [['500', /couldn’t complete your registration/i], ['net', /couldn’t reach the server/i]]) {
    mode = m;
    await p.locator('[data-submit]').click();
    await p.waitForTimeout(500);
    assert(rx.test(await p.locator('[data-notice]').innerText()), m + ' notice: ' + (await p.locator('[data-notice]').innerText()));
    assert((await ch(p)) === '4', m + ' left chapter 4');
    assert((await p.inputValue('[name=email]')) === 'asha@example.com' && (await p.inputValue('[name=city]')) === 'Jaipur' && (await p.isChecked('#hp-consent')), m + ' lost values');
    assert(!(await p.locator('[data-submit]').isDisabled()), m + ' cannot retry');
  }
  mode = 'ok';
  await p.locator('[data-submit]').click();
  await settleTo(p, 5);
  await p.context().close();
});

await test('HP-14', '[TEST FIXTURE] Duplicate response shows neutral wording, no closing chapter, no account enumeration', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await p.route('**' + FIX, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'duplicate' }) }));
  await go(p, '/waitlist');
  await toCh4(p);
  await useFixture(p);
  await fillCh4(p);
  await p.locator('[data-submit]').click();
  await p.waitForTimeout(500);
  const n = await p.locator('[data-notice]').innerText();
  assert(/If this is a new registration, it has been recorded/.test(n) && !/already|exists|registered before/i.test(n), 'duplicate wording: ' + n);
  assert((await ch(p)) === '4', 'duplicate reached the closing chapter');
  await p.context().close();
});

await test('HP-15', 'Portal layout at 360, 390, 768, 1024, 1440 and 1920: no horizontal overflow on any chapter; primary action reachable; picture change keeps scroll position', async () => {
  for (const [w, h] of [[360, 640], [390, 844], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]]) {
    const p = await ctx({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
    await go(p, '/waitlist');
    const check = async (n, sel) => {
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(over <= 0, `${w}px chapter ${n} overflows by ${over}px`);
      if (sel) {
        await p.locator(sel).scrollIntoViewIfNeeded();
        const b = await p.locator(sel).boundingBox();
        assert(b && b.x >= 0 && b.x + b.width <= w + 0.5 && b.y >= 0 && b.y + b.height <= h + 0.5 && b.height >= 44, `${w}px chapter ${n}: primary action not reachable`);
      }
      const h1 = await p.locator(`[data-ch="${n}"] h1`).evaluate((e) => e.scrollWidth > e.clientWidth + 1);
      assert(!h1, `${w}px chapter ${n}: headline clipped`);
    };
    await check(1, '[data-begin]');
    if (w >= 900) { const b = await p.locator('[data-begin]').boundingBox(); assert(b.y + b.height <= h, `${w}px: Begin below the fold`); }
    await begin(p);
    await p.fill('[name=firstName]', 'Asha');
    await check(2, '[data-form="2"] .hp-btn');
    await p.locator('[data-form="2"] .hp-btn').click();
    await settleTo(p, 3);
    await check(3, '[data-form="3"] .hp-btn');
    if (w < 900) {
      await p.locator('#hp-int-wellbeing').scrollIntoViewIfNeeded();
      const y0 = await p.evaluate(() => scrollY);
      await p.check('#hp-int-wellbeing', { force: true });
      await p.waitForTimeout(500);
      assert(Math.abs((await p.evaluate(() => scrollY)) - y0) < 2, `${w}px: choosing an interest moved the page`);
      const panel = await p.locator('.hp3__panel').boundingBox();
      assert(panel.y >= 0 && panel.y < h * 0.4, `${w}px: the picture is not in view while choosing`);
    }
    await p.locator('[data-form="3"] .hp-btn').click();
    await settleTo(p, 4);
    await check(4, '[data-submit]');
    assert((await p.locator('.hp__acts').first().evaluate((e) => getComputedStyle(e).position)) === 'static', 'action row is fixed (would cover the keyboard)');
    await fillCh4(p);
    await p.locator('[data-submit]').click();
    await settleTo(p, 5);
    await check(5, '.hp5__return');
    await p.context().close();
  }
});

await test('HP-16', 'Portal accessibility: every input labelled with an autocomplete purpose; targets ≥ 44px; focus ring; status regions; meaningful alt text', async () => {
  const p = await ctx({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  const issues = await p.evaluate(() => {
    const out = [];
    document.querySelectorAll('.hp input').forEach((el) => {
      const named = (el.labels && el.labels.length) || el.getAttribute('aria-label');
      if (!named) out.push('no label: ' + (el.id || el.name));
      if (!['checkbox', 'radio'].includes(el.type) && !el.autocomplete) out.push('no autocomplete: ' + el.id);
    });
    document.querySelectorAll('.hp fieldset').forEach((f) => !f.querySelector('legend') && out.push('fieldset without legend'));
    document.querySelectorAll('.hp [data-ch] img, .hp3__pic').forEach((i) => { if (!i.hasAttribute('alt')) out.push('img without alt'); });
    ['A01', 'A06', 'A10', 'A14', 'A13'].forEach(() => 0);
    document.querySelectorAll('.hp1 img, .hp2 img, .hp4 img, .hp5 img').forEach((i) => i.alt.length < 20 && out.push('thin alt: ' + i.alt));
    if (!document.querySelector('[data-announce][aria-live]') || !document.querySelector('[data-notice][aria-live]')) out.push('live regions missing');
    if (document.querySelectorAll('.hp [tabindex]:not([tabindex="-1"])').length) out.push('positive tabindex');
    return out;
  });
  assert(issues.length === 0, issues.join('; '));
  const small = [];
  const measure = async (n) => small.push(...(await p.evaluate((n) => [...document.querySelectorAll(`[data-ch="${n}"] button, [data-ch="${n}"] .hp-chip span, .hp__top a, [data-ch="${n}"] .hp5__return, [data-ch="${n}"] .hp-check`)].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().height < 44).map((e) => `ch${n} ${Math.round(e.getBoundingClientRect().height)}px ${e.textContent.trim().slice(0, 18)}`), n)));
  await measure(1);
  await begin(p);
  await measure(2);
  await p.fill('[name=firstName]', 'Asha');
  await p.locator('[name=firstName]').focus();
  const ring = await p.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
  assert(ring !== 'none', 'no focus indication on a text field');
  await p.locator('[data-form="2"] .hp-btn').click();
  await settleTo(p, 3);
  await measure(3);
  await p.locator('[data-form="3"] .hp-btn').click();
  await settleTo(p, 4);
  await measure(4);
  assert(small.length === 0, 'small targets: ' + small.join('; '));
  // keyboard only, start to submit
  const k = await ctx({ reducedMotion: 'reduce' });
  await go(k, '/waitlist');
  await k.locator('[data-begin]').focus();
  await k.keyboard.press('Enter');
  await settleTo(k, 2);
  await k.locator('[name=firstName]').focus();
  await k.keyboard.type('Asha');
  await k.keyboard.press('Enter');
  await settleTo(k, 3);
  await k.locator('#hp-int-heart').focus();
  await k.keyboard.press('Space');
  assert(await k.isChecked('#hp-int-heart'), 'Space did not select an interest');
  await k.locator('[data-form="3"] .hp-btn').focus();
  await k.keyboard.press('Enter');
  await settleTo(k, 4);
  await k.context().close();
  await p.context().close();
});

await test('HP-17', 'Portal honesty: no fabricated claims, measurements, testimonials or patient framing anywhere in the five chapters', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  await go(p, '/waitlist');
  const text = await p.evaluate(() => [...document.querySelectorAll('[data-ch]')].map((c) => c.textContent).join(' ').replace(/\s+/g, ' '));
  for (const rx of [/\d[\d,]*\+?\s*(members|people|users|patients|customers|doctors|labs)/i, /₹|\$\s?\d|per month|free trial/i, /our (doctors|clinicians|patients|customers|members)/i, /diagnos|your (results|score|risk)|biomarker/i, /book (a|your) (test|appointment)/i, /“[^”]{20,}”\s*—/]) {
    assert(!rx.test(text), 'claim-like text: ' + (text.match(rx) || [''])[0]);
  }
  assert(/Illustrative visuals\. Not a personal health assessment\./.test(text), 'illustrative disclaimer');
  await p.context().close();
});

await test('HP-18', 'Portal typography is the main site’s: same families, weights, tracking, proportions, colours, wordmark and button text as the site’s own headings', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const pick = (sel, props) => p.evaluate(([sel, props]) => { const e = document.querySelector(sel); const c = getComputedStyle(e); const fs = parseFloat(c.fontSize); return Object.fromEntries(props.map((k) => [k, k === 'letterSpacing' ? (parseFloat(c.letterSpacing) / fs).toFixed(3) : k === 'lineHeight' ? (parseFloat(c.lineHeight) / fs).toFixed(2) : c[k]])); }, [sel, props]);
  const T = ['fontFamily', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'color'];
  await go(p, '/404'); // reference page for the site's display heading
  const site = {
    h: await pick('main .display', T), em: await pick('main .display em', T), emRatio: await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('main .display em')).fontSize) / parseFloat(getComputedStyle(document.querySelector('main .display')).fontSize)),
    mark: await pick('.site-header .wordmark', ['fontFamily', 'fontWeight', 'letterSpacing', 'fontSize']), btn: await pick('main a.btn', ['fontFamily', 'fontWeight', 'letterSpacing', 'fontSize']),
    body: await pick('body', ['fontFamily', 'fontSize']), light: await p.evaluate(() => { const c = getComputedStyle(document.documentElement); return [c.getPropertyValue('--text-on-light').trim(), c.getPropertyValue('--muted-on-light').trim()]; }),
  };
  await go(p, '/waitlist');
  const fonts = await p.evaluate(() => [...document.fonts].map((f) => f.family.replace(/"/g, '')).filter((v, i, a) => a.indexOf(v) === i));
  assert(!fonts.some((f) => /Manrope|Bodoni/i.test(f)), 'portal still declares its own fonts: ' + fonts.join(', '));
  const used = await p.evaluate(() => [...new Set([...document.querySelectorAll('.hp *')].map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/"/g, '').trim()))]);
  assert(used.every((f) => /Hanken Grotesk Variable|Instrument Serif/.test(f)), 'families in use: ' + used.join(' | '));
  const hex = (c) => '#' + c.match(/\d+/g).slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  for (let n = 1; n <= 5; n++) {
    const l1 = await pick(`[data-ch="${n}"] .hp__l1`, T);
    const l2 = await pick(`[data-ch="${n}"] .hp__l2`, T);
    for (const k of ['fontFamily', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform']) assert(l1[k] === site.h[k], `chapter ${n} line 1 ${k}: ${l1[k]} vs site ${site.h[k]}`);
    for (const k of ['fontFamily', 'fontWeight', 'fontStyle', 'letterSpacing', 'textTransform']) assert(l2[k] === site.em[k], `chapter ${n} line 2 ${k}: ${l2[k]} vs site ${site.em[k]}`);
    const ratio = await p.evaluate((n) => parseFloat(getComputedStyle(document.querySelector(`[data-ch="${n}"] .hp__l2`)).fontSize) / parseFloat(getComputedStyle(document.querySelector(`[data-ch="${n}"] .hp__l1`)).fontSize), n);
    assert(Math.abs(ratio - site.emRatio) < 0.01, `chapter ${n} italic/uppercase ratio ${ratio.toFixed(3)} vs site ${site.emRatio.toFixed(3)}`);
    if (n < 5) assert(hex(l1.color) === site.light[0], `chapter ${n} headline colour ${hex(l1.color)}`);
  }
  const mark = await pick('.hp__mark', ['fontFamily', 'fontWeight', 'letterSpacing', 'fontSize']);
  assert(JSON.stringify(mark) === JSON.stringify(site.mark), 'wordmark ' + JSON.stringify(mark) + ' vs ' + JSON.stringify(site.mark));
  const btn = await pick('.hp-btn', ['fontFamily', 'fontWeight', 'letterSpacing', 'fontSize']);
  assert(JSON.stringify(btn) === JSON.stringify(site.btn), 'button text ' + JSON.stringify(btn) + ' vs ' + JSON.stringify(site.btn));
  const body = await pick('.hp', ['fontFamily', 'fontSize']);
  assert(JSON.stringify(body) === JSON.stringify(site.body), 'body text ' + JSON.stringify(body));
  assert(hex((await pick('.hp1 .hp__lede', ['color'])).color) === site.light[1], 'supporting copy colour');
  await p.context().close();
});

await test('GLASS-01', 'Clear glass: navigation capsule and every button share one translucent material (no solid fills) on every route', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  for (const r of ['/', '/women', '/men', '/explore-plans', '/about', '/faq', '/waitlist', '/404']) {
    await go(p, r);
    const bad = await p.evaluate(() => {
      const out = [];
      const alpha = (c) => { const m = c.match(/[\d.]+/g).map(Number); return m.length > 3 ? m[3] : 1; };
      for (const e of document.querySelectorAll('.btn, .site-header__shell, .menu-btn, .ih__arrow')) {
        const c = getComputedStyle(e);
        if (e.matches('[aria-busy="true"]')) continue;
        const bf = c.backdropFilter || c.webkitBackdropFilter || '';
        if (!e.matches('.menu-btn') && !/blur\(/.test(bf)) out.push(e.className + ': no backdrop blur');
        if (alpha(c.backgroundColor) > 0.62) out.push(e.className + ': fill too solid ' + c.backgroundColor);
        if (/rgb\(217, 166, 72\)|rgb\(232, 165, 35\)/.test(c.backgroundColor)) out.push(e.className + ': solid amber');
        if (parseFloat(c.borderTopWidth) < 1 || alpha(c.borderTopColor) < 0.15) out.push(e.className + ': edge missing');
        if (!/inset/.test(c.boxShadow)) out.push(e.className + ': no top light');
        if (parseFloat(c.borderRadius) < 20) out.push(e.className + ': radius ' + c.borderRadius);
      }
      return out;
    });
    assert(bad.length === 0, r + ' → ' + bad.slice(0, 4).join(' | '));
  }
  await p.context().close();
});

await test('GLASS-02', 'Clear glass: capsule text follows the ground (dark on light sections, light on dark), text contrast on buttons ≥ 4.5:1', async () => {
  const p = await ctx();
  await go(p, '/');
  const toneOver = async (sel, extra = 200) => {
    await p.evaluate(([sel, extra]) => { const n = document.querySelector(sel); scrollTo({ top: n.getBoundingClientRect().top + scrollY + extra, behavior: 'instant' }); }, [sel, extra]);
    await p.waitForTimeout(500);
    return p.evaluate(() => { const h = document.querySelector('[data-header]'); const c = getComputedStyle(h.querySelector('.wordmark')).color.match(/\d+/g).map(Number); return { tone: h.dataset.tone, sum: c[0] + c[1] + c[2] }; });
  };
  const light = await toneOver('#scene-01');
  assert(light.tone === 'light' && light.sum < 200, 'over a light section: ' + JSON.stringify(light));
  const dark = await toneOver('#scene-06');
  assert(dark.tone === 'dark' && dark.sum > 600, 'over a dark section: ' + JSON.stringify(dark));
  const back = await toneOver('#scene-04');
  assert(back.tone === 'light', 'did not switch back: ' + JSON.stringify(back));
  // button text against the ground it sits on (the glass adds at most a light veil over that ground)
  const lumOf = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const r of ['/', '/faq', '/about']) {
    await go(p, r);
    const pairs = await p.evaluate(() => [...document.querySelectorAll('main .btn')].map((e) => {
      let bg = 'rgb(11, 13, 15)';
      for (let n = e.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; const m = c.match(/[\d.]+/g).map(Number); if (m.length < 4 || m[3] > 0.9) { bg = c; break; } }
      return [getComputedStyle(e).color, bg, e.textContent.trim()];
    }));
    for (const [fg, bg, name] of pairs) {
      const [a, b] = [lumOf(fg), lumOf(bg)];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert(ratio >= 4.5, `${r} "${name}" contrast ${ratio.toFixed(2)}`);
    }
  }
  await p.context().close();
});

await test('GLASS-03', 'Clear glass: visible keyboard focus on buttons and capsule links; no-JS capsule stays legible', async () => {
  const p = await ctx();
  await go(p, '/faq');
  const f = await p.evaluate(() => { const b = document.querySelector('main a.btn'); b.focus(); const matches = b.matches(':focus-visible'); const c = getComputedStyle(b); return { w: c.outlineWidth, s: c.outlineStyle, matches }; });
  await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
  const o = await p.evaluate(() => { const c = getComputedStyle(document.activeElement); return { w: parseFloat(c.outlineWidth), s: c.outlineStyle, tag: document.activeElement.tagName }; });
  assert(o.w >= 2 && o.s !== 'none', 'focus ring on ' + o.tag + ': ' + JSON.stringify(o) + JSON.stringify(f));
  await p.context().close();
  const q = await ctx({ javaScriptEnabled: false });
  await go(q, '/');
  const a = await q.evaluate(() => Number(getComputedStyle(document.querySelector('.site-header__shell')).backgroundColor.match(/[\d.]+/g)[3] ?? 1));
  assert(a >= 0.8, 'no-JS capsule too clear to guarantee legibility: ' + a);
  await q.context().close();
});

// ---------- V1.1: the company introduction, the 3D tube, the pathway, scroll restoration ----------
await test('V11-01', 'Opening H holds the HUMAN blood tube photograph, turned inside the letter; the other four letters keep their photographs', async () => {
  const p = await ctx();
  await go(p, '/');
  const d = await p.evaluate(() => [...document.querySelectorAll('[data-ih-letter] image')].map((i) => [i.closest('[data-ih-letter]').dataset.ihLetter, i.getAttribute('href').split('/').pop().split('.')[0], i.getAttribute('transform')]));
  assert(d[0][0] === 'h' && /^A01-blood-tube/.test(d[0][1]) && /^rotate\(/.test(d[0][2] || ''), 'H: ' + JSON.stringify(d[0]));
  assert(/u-female|A06/.test(d[1][1]) && /m-eye/.test(d[2][1]) && /a-couple/.test(d[3][1]) && /n-mature-man/.test(d[4][1]), 'other letters changed: ' + JSON.stringify(d));
  const ok = await p.evaluate(() => new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth); im.onerror = () => res(0); im.src = document.querySelector('[data-ih-letter="h"] image').getAttribute('href'); }));
  assert(ok > 0, 'H image did not load');
  await p.context().close();
});

await test('V11-02', 'Company introduction: approved copy, headline far larger than before, full-viewport black chapter, the blood sample photograph sharp and undistorted, nothing overlaps at eight sizes', async () => {
  for (const [w, h] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [1024, 768], [768, 1024], [390, 844], [360, 640]]) {
    const p = await ctx({ viewport: { width: w, height: h } });
    await go(p, '/');
    await p.evaluate(() => { const n = document.querySelector('#what-is-human'); scrollTo({ top: n.getBoundingClientRect().top + scrollY, behavior: 'instant' }); });
    await p.waitForFunction(() => document.querySelector('.brief__photo').complete && document.querySelector('.brief__photo').naturalWidth > 0, null, { timeout: 20000 }).catch(() => {});
    const d = await p.evaluate(() => {
      const sec = document.querySelector('#what-is-human');
      const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const text = sec.innerText.replace(/\s+/g, ' ');
      return {
        text, h: sec.offsetHeight, bg: getComputedStyle(sec).backgroundColor, fs: parseFloat(getComputedStyle(document.querySelector('#brief-title')).fontSize),
        copy: box('.brief__copy'), tube: box('[data-tube]'), path: box('[data-pathway]'),
        photo: (() => {
          const im = document.querySelector('.brief__photo'); const r = im.getBoundingClientRect();
          // the real pixel width of the file the browser chose, from its srcset descriptor
          const file = im.currentSrc.split('/').pop();
          const hit = im.srcset.split(',').map((x) => x.trim().split(/\s+/)).find(([u]) => u.split('/').pop() === file);
          return { nw: hit ? parseInt(hit[1], 10) : im.naturalWidth, ratio: r.width / r.height, w: r.width, dpr: devicePixelRatio, src: im.currentSrc };
        })(),
        canvas: !!document.querySelector('#what-is-human canvas'), over: document.documentElement.scrollWidth - innerWidth,
        clipped: [...sec.querySelectorAll('h2, p')].some((e) => e.scrollWidth > e.clientWidth + 1),
      };
    });
    for (const t of ['What HUMAN is', 'A preventive healthcare company.', 'Being built in India.', 'HUMAN is building a preventive health membership designed to help you better understand your health through relevant bloodwork, clear health insights and tracking over time.', 'first pilot is planned for Delhi NCR', 'See how it is designed to work']) assert(d.text.toLowerCase().includes(t.toLowerCase()), `${w}: missing "${t}"`);
    assert(d.bg === 'rgb(11, 13, 15)', `${w}: background ${d.bg}`);
    assert(d.h >= h - 1, `${w}: introduction ${d.h}px is shorter than the viewport`);
    // the old headline was 36px at most; on desktop it is now at least ~1.4× that, even on short laptop screens
    assert(d.fs >= (w >= 1024 ? 50 : 33), `${w}: headline only ${d.fs}px`);
    assert(!d.canvas, `${w}: the old 3D canvas is still on the page`);
    assert(/human-tube-premium/.test(d.photo.src) && d.photo.nw > 0, `${w}: photograph not loaded ${JSON.stringify(d.photo)}`);
    assert(Math.abs(d.photo.ratio - 1122 / 1402) < 0.01, `${w}: photograph distorted (ratio ${d.photo.ratio.toFixed(3)})`);
    assert(d.photo.nw >= Math.min(1122, d.photo.w * d.photo.dpr) - 2, `${w}: photograph served smaller than it is shown (${d.photo.nw}px for ${Math.round(d.photo.w)}px)`);
    assert(d.over <= 0 && !d.clipped, `${w}: overflow or clipped text`);
    const apart = (a, b) => a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1;
    assert(apart(d.copy, d.tube) && apart(d.copy, d.path) && apart(d.tube, d.path), `${w}: copy, tube and pathway overlap ${JSON.stringify([d.copy, d.tube, d.path])}`);
    if (w >= 1280 && h >= 900) assert(d.path.b <= h + 1, `${w}x${h}: pathway below the fold`);
    assert(p.consoleErrors.length === 0, `${w}: console ${p.consoleErrors.join(' | ')}`);
    await p.context().close();
  }
});

await test('V11-03', 'Living Amber Pathway: six stages in order, one accessible list, drifts right-to-left at ~15–25 px/s, seamless loop distance, pulse runs, pause and keyboard focus stop it', async () => {
  const p = await ctx();
  await go(p, '/');
  await p.evaluate(() => { const n = document.querySelector('[data-pathway]'); scrollTo({ top: n.getBoundingClientRect().top + scrollY - 200, behavior: 'instant' }); });
  await p.waitForTimeout(800);
  const a11y = await p.evaluate(() => {
    const pw = document.querySelector('[data-pathway]');
    const visible = [...pw.querySelectorAll('ol')].filter((o) => !o.closest('[aria-hidden="true"]'));
    return { lists: visible.length, names: visible[0] ? [...visible[0].querySelectorAll('li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()) : [], echoFocusable: [...pw.querySelectorAll('[aria-hidden="true"] a, [aria-hidden="true"] button')].length };
  });
  assert(a11y.lists === 1 && a11y.names.length === 6, 'accessible list: ' + JSON.stringify(a11y));
  ['TEST', 'UNDERSTAND', 'ACT', 'TRACK', 'RETEST', 'IMPROVE'].forEach((n, i) => assert(a11y.names[i].toUpperCase().includes(n) && a11y.names[i].includes(String(i + 1).padStart(2, '0')), `stage ${i + 1}: ${a11y.names[i]}`));
  const x = () => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.pathway__track')).transform).m41);
  // speed measured inside the page against its own clock (the test driver's timing is not reliable under load)
  const speed = await p.evaluate(() => new Promise((res) => {
    const read = () => [new DOMMatrix(getComputedStyle(document.querySelector('.pathway__track')).transform).m41, performance.now()];
    const [a, t] = read();
    setTimeout(() => { const [b, u] = read(); res(((a - b) / (u - t)) * 1000); }, 2000);
  }));
  assert(speed >= 12 && speed <= 28, 'drift speed ' + speed.toFixed(1) + ' px/s (must move right-to-left)');
  const loop = await p.evaluate(() => { const c = document.querySelectorAll('.pathway__copy'); return [c.length, c[0].getBoundingClientRect().width, c[1].getBoundingClientRect().width, c[1].getBoundingClientRect().left - c[0].getBoundingClientRect().left, innerWidth]; });
  assert(loop[0] === 2 && Math.abs(loop[1] - loop[2]) < 0.5 && Math.abs(loop[3] - loop[1]) < 0.5 && loop[1] >= loop[4] - 1, 'loop copies: ' + JSON.stringify(loop));
  await p.locator('.pathway__toggle').click();
  const y0 = await x(); await p.waitForTimeout(1200); const y1 = await x();
  assert(Math.abs(y1 - y0) < 0.5 && (await p.locator('.pathway__toggle').getAttribute('aria-pressed')) === 'true', 'pause button did not stop the drift');
  await p.locator('.pathway__toggle').click();
  const z0 = await x(); await p.waitForTimeout(1000); assert((await x()) < z0 - 5, 'play did not resume');
  assert(p.consoleErrors.length === 0, 'console: ' + p.consoleErrors.join(' | '));
  await p.context().close();
  const q = await ctx({ reducedMotion: 'reduce' });
  await go(q, '/');
  const t0 = await q.evaluate(() => getComputedStyle(document.querySelector('.pathway__track')).transform);
  await q.waitForTimeout(1200);
  assert(t0 === (await q.evaluate(() => getComputedStyle(document.querySelector('.pathway__track')).transform)), 'pathway moves under reduced motion');
  await q.context().close();
});

await test('V11-04', 'Scroll restoration: reload, a window resize and a phone rotation never push the reader forward (the old 2520px jump past the introduction)', async () => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const p = await ctx({ viewport: vp });
    await go(p, '/');
    for (const y of [1200, 2400]) {
      await p.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
      await p.waitForTimeout(300);
      await p.reload({ waitUntil: 'load', timeout: 90000 });
      await p.waitForTimeout(800);
      const after = await p.evaluate(() => scrollY);
      assert(Math.abs(after - y) < 40, `${vp.width}: reload at ${y} came back at ${after}`);
    }
    // rotating a phone mid-film and back returns to the same place (sizes are in viewport heights)
    if (vp.width < 900) {
      await p.evaluate(() => scrollTo({ top: document.querySelector('#what-is-human').getBoundingClientRect().top + scrollY, behavior: 'instant' }));
      await p.waitForTimeout(400);
      await p.setViewportSize({ width: vp.height, height: vp.width });
      await p.waitForTimeout(700);
      const land = await p.evaluate(() => document.querySelector('#what-is-human').getBoundingClientRect().top);
      assert(Math.abs(land) < vp.width * 0.25, 'after rotating, the introduction is ' + Math.round(land) + 'px away');
      await p.setViewportSize(vp);
      await p.waitForTimeout(700);
      const back = await p.evaluate(() => document.querySelector('#what-is-human').getBoundingClientRect().top);
      assert(Math.abs(back) < 10, 'after rotating back, the introduction is ' + Math.round(back) + 'px away');
    }
    await p.evaluate(() => scrollTo({ top: 6000, behavior: 'instant' }));
    await p.waitForTimeout(300);
    await p.setViewportSize({ width: vp.width - 1, height: vp.height });
    await p.waitForTimeout(600);
    const r = await p.evaluate(() => scrollY);
    assert(Math.abs(r - 6000) < 60, `${vp.width}: resize moved the page from 6000 to ${r}`);
    await p.context().close();
  }
});

await test('V11-05', 'Opening arrow: travels through the film without rushing, settles on the introduction with the headline in view, and then nothing scrolls on its own', async () => {
  const p = await ctx();
  await go(p, '/');
  // record the travel inside the page, every frame, against the page's own clock
  await p.evaluate(() => { window.__trace = []; const rec = (t) => { window.__trace.push([t, scrollY]); if (window.__trace.length < 2000) requestAnimationFrame(rec); }; requestAnimationFrame(rec); });
  await p.locator('[data-ih-go]').click();
  await p.waitForFunction(() => document.activeElement === document.querySelector('#what-is-human'), null, { timeout: 90000 });
  const trace = await p.evaluate(() => window.__trace);
  let peak = 0;
  for (let i = 0, j = 0; i < trace.length; i++) {
    while (trace[i][0] - trace[j][0] > 200) j++;
    const dt = trace[i][0] - trace[j][0];
    if (dt >= 100) peak = Math.max(peak, ((trace[i][1] - trace[j][1]) / dt) * 1000);
  }
  assert(peak < 2600, 'peak travel speed ' + Math.round(peak) + ' px/s');
  const d = await p.evaluate(() => { const s = document.querySelector('#what-is-human'); const t = document.querySelector('#brief-title').getBoundingClientRect(); return { top: s.getBoundingClientRect().top, tt: t.top, tb: t.bottom, op: getComputedStyle(document.querySelector('#brief-title .mask > span')).opacity }; });
  assert(Math.abs(d.top) < 3, 'did not settle on the introduction: ' + d.top);
  assert(d.tt >= 80 && d.tb <= 900 && Number(d.op) > 0.95, 'headline not in view on arrival ' + JSON.stringify(d));
  const y0 = await p.evaluate(() => scrollY); await p.waitForTimeout(1500);
  assert((await p.evaluate(() => scrollY)) === y0, 'page kept moving after arrival');
  assert((await p.evaluate(() => getComputedStyle(document.querySelector('#what-is-human')).outlineStyle)) === 'none', 'focus ring drawn round the whole introduction');
  const q = await ctx();
  await go(q, '/#what-is-human');
  await q.waitForTimeout(1200);
  const top = await q.evaluate(() => document.querySelector('#what-is-human').getBoundingClientRect().top);
  assert(Math.abs(top) < 3, 'a link to the introduction lands ' + Math.round(top) + 'px off');
  await q.context().close();
  await p.context().close();
});

await test('V11-06', 'Blood sample photograph: gentle float and slight parallax only, paused off screen, perfectly still under reduced motion; shows without JavaScript; no 3D code shipped', async () => {
  const p = await ctx();
  const js = [];
  p.on('response', (r) => /\.js(\?|$)/.test(r.url()) && js.push(r.url()));
  await go(p, '/');
  assert(!js.some((u) => /tube3d|three/i.test(u)), '3D code still loaded: ' + js.filter((u) => /tube3d|three/i.test(u)).join(', '));
  await p.evaluate(() => { const n = document.querySelector('#what-is-human'); scrollTo({ top: n.getBoundingClientRect().top + scrollY - 300, behavior: 'instant' }); });
  await p.waitForTimeout(500);
  const a = await p.evaluate(() => ({ anim: getComputedStyle(document.querySelector('.brief__photo')).animationName, par: getComputedStyle(document.querySelector('[data-tube]')).getPropertyValue('--parallax') }));
  await p.evaluate(() => scrollBy({ top: 300, behavior: 'instant' }));
  await p.waitForTimeout(400);
  const b = await p.evaluate(() => getComputedStyle(document.querySelector('[data-tube]')).getPropertyValue('--parallax'));
  assert(a.anim === 'brief-float', 'no float: ' + a.anim);
  const pa = parseFloat(a.par), pb = parseFloat(b);
  assert(Number.isFinite(pa) && Number.isFinite(pb) && pb !== pa && Math.abs(pb - pa) < 12, `parallax ${a.par} → ${b}`);
  // the float is a few pixels at most
  const amp = await p.evaluate(() => new Promise((res) => { const im = document.querySelector('.brief__photo'); const ys = []; const t0 = performance.now(); const tick = () => { ys.push(new DOMMatrix(getComputedStyle(im).transform).m42); performance.now() - t0 < 2500 ? requestAnimationFrame(tick) : res(Math.max(...ys) - Math.min(...ys)); }; tick(); }));
  assert(amp > 0.2 && amp <= 12, 'float amplitude ' + amp.toFixed(2) + 'px');
  await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await p.waitForTimeout(500);
  assert((await p.evaluate(() => getComputedStyle(document.querySelector('.brief__photo')).animationPlayState)) === 'paused', 'float keeps running off screen');
  await p.context().close();
  const q = await ctx({ reducedMotion: 'reduce' });
  await go(q, '/');
  await q.evaluate(() => { const n = document.querySelector('#what-is-human'); scrollTo({ top: n.getBoundingClientRect().top + scrollY, behavior: 'instant' }); });
  await q.waitForTimeout(400);
  const r = await q.evaluate(() => ({ anim: getComputedStyle(document.querySelector('.brief__photo')).animationName, par: getComputedStyle(document.querySelector('[data-tube]')).getPropertyValue('--parallax').trim() }));
  assert(r.anim === 'none' && (r.par === '' || parseFloat(r.par) === 0), 'moves under reduced motion: ' + JSON.stringify(r));
  await q.context().close();
  const n = await ctx({ javaScriptEnabled: false });
  await go(n, '/');
  // the float is pure CSS, so without JavaScript it keeps moving: scroll by hand rather than wait for it to settle
  await n.evaluate(() => document.querySelector('.brief__photo').scrollIntoView({ block: 'center' }));
  await n.waitForTimeout(800);
  assert(await n.locator('.brief__photo').evaluate((i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().height > 200), 'no-JS photograph');
  assert((await n.locator('[data-pathway] ol').first().locator('li').count()) === 6 && (await n.locator('[data-pathway] li').first().isVisible()), 'no-JS pathway');
  await n.context().close();
});

await test('V11-07', 'Blood sample photograph blends into the section: the fade is zero all round the frame, the tube (cap to base) is fully opaque, and no colour step shows at the frame edges', async () => {
  for (const [w, h] of [[1920, 1080], [1440, 900], [1024, 768], [768, 1024], [390, 844]]) {
    const p = await ctx({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
    await go(p, '/');
    // 1) render the mask itself: the same element with a plain white picture, on pure black, colour field off
    await p.evaluate(() => {
      const im = document.querySelector('.brief__photo'); im.scrollIntoView({ block: 'center' });
      const c = document.createElement('canvas'); c.width = 1122; c.height = 1402; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1122, 1402);
      im.removeAttribute('srcset'); im.src = c.toDataURL();
      const st = document.createElement('style'); st.textContent = '#what-is-human{background:#000!important}.brief__float::before,.brief__light,.brief__copy,[data-pathway]{visibility:hidden!important}'; document.head.append(st);
    });
    await p.waitForTimeout(400);
    const res = await p.evaluate(async () => {
      const r = document.querySelector('.brief__photo').getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const shot = await p.screenshot({ clip: { x: Math.max(0, res.x), y: Math.max(0, res.y), width: Math.min(w - Math.max(0, res.x), res.w), height: res.h } });
    const a = await p.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; const at = (x, y) => d[(Math.round(y) * c.width + Math.round(x)) * 4];
      const W = c.width, H = c.height; let edge = 0;
      for (let x = 1; x < W - 1; x++) edge = Math.max(edge, at(x, 1), at(x, H - 2));
      for (let y = 1; y < H - 1; y++) edge = Math.max(edge, at(1, y), at(W - 2, y));
      // the tube's axis, measured on the photograph: centre (556, 689) of 1122 × 1402, 75.28°, ±600px along, ±60px across
      const k = W / 1122, ux = Math.cos((75.28 * Math.PI) / 180), uy = Math.sin((75.28 * Math.PI) / 180);
      let tube = 255;
      for (let t = -600; t <= 600; t += 50) for (const s of [-60, 0, 60]) {
        const px = (556 + t * ux - s * uy) * k, py = (689 + t * uy + s * ux) * k;
        if (px >= 0 && px < W && py >= 0 && py < H) tube = Math.min(tube, at(px, py));
      }
      return { edge, tube };
    }, shot.toString('base64'));
    assert(a.edge <= 6, `${w}: the photograph is still visible at its frame edge (mask ${a.edge}/255)`);
    assert(a.tube >= 250, `${w}: part of the tube is faded (mask ${a.tube}/255)`);
    await p.context().close();
    // 2) with the real picture: no colour step across the frame edges, away from the tube
    const q = await ctx({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
    await go(q, '/');
    // the copy is hidden for this pass: on phones the photograph's faded top margin runs under the status line,
    // and its text would read as a step that the picture did not make
    await q.evaluate(() => {
      document.querySelector('.brief__photo').scrollIntoView({ block: 'center' });
      const st = document.createElement('style'); st.textContent = '.brief__copy,[data-pathway]{visibility:hidden!important}'; document.head.append(st);
    });
    await q.waitForFunction(() => { const i = document.querySelector('.brief__photo'); return i.complete && i.naturalWidth > 0; });
    await q.waitForTimeout(400);
    const r = await q.evaluate(() => { const r = document.querySelector('.brief__photo').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const full = await q.screenshot();
    const step = await q.evaluate(async ([b64, r]) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; const px = (x, y) => { const i = (Math.round(y) * c.width + Math.round(x)) * 4; return [d[i], d[i + 1], d[i + 2]]; };
      const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
      const ok = (x, y) => x > 0 && y > 0 && x < c.width - 1 && y < c.height - 1 && (x < r.x + r.w * 0.2 || x > r.x + r.w * 0.75 || y < r.y + r.h * 0.03 || y > r.y + r.h * 0.95);
      let m = 0;
      for (let y = r.y + 4; y < r.y + r.h - 4; y += 3) for (const xe of [r.x, r.x + r.w]) if (ok(xe - 3, y) && ok(xe + 3, y)) { const a = px(xe - 3, y), b = px(xe + 3, y); if (a[0] + a[1] + a[2] < 90) m = Math.max(m, diff(a, b)); }
      for (let x = r.x + 4; x < r.x + r.w - 4; x += 3) for (const ye of [r.y, r.y + r.h]) if (ok(x, ye - 3) && ok(x, ye + 3)) { const a = px(x, ye - 3), b = px(x, ye + 3); if (a[0] + a[1] + a[2] < 90) m = Math.max(m, diff(a, b)); }
      return m;
    }, [full.toString('base64'), r]);
    assert(step <= 4, `${w}: a colour step of ${step}/255 shows across the photograph's edge`);
    await q.context().close();
  }
});

// ---------- Explore Plans (/explore-plans) ----------
const XP = '/explore-plans';
const XP_PLANS = {
  him: ['for Him.', ['Overall Health', 'Energy & Hormones', 'Weight & Blood Sugar', 'Sexual & Fertility Health', 'Healthy Ageing']],
  her: ['for Her.', ['Overall Health', 'Periods & Hormones', 'Energy & Nutrition', 'Weight & Blood Sugar', 'Menopause & Healthy Ageing']],
  athletes: ['for Athletes.', ['HYROX & Hybrid Athletes', 'Runners & Endurance Athletes', 'Strength & Physique Athletes', 'Cyclists & Triathletes', 'Competitive & Team Sports', 'Everyday Fitness']],
  seniors: ['for Seniors.', ['Active Ageing', 'Comprehensive Senior Health', 'Strength & Independence', 'Assisted Health Monitoring']],
  families: ['for Families.', ['Family Essential', 'Extended Family', 'Parents’ Health', 'Build Your Family Plan']],
  professionals: ['for Professionals.', ['Workplace Health', 'Executive Health', 'Shift Worker Health', 'Frequent Traveller Health', 'Corporate Membership']],
  'young-adults': ['for Young Adults.', ['Student Health', 'Early Career Health', 'Active Lifestyle', 'First Health Check']],
  kids: ['for Kids.', ['Early Childhood', 'School-Age Health', 'Adolescent Health', 'Young Sportspeople']],
  couples: ['for Couples.', ['Everyday Couples', 'Active Couples', 'Preparing for Parenthood', 'Healthy Ageing Together']],
};
const XP_IDS = Object.keys(XP_PLANS);
const xoState = (p) => p.locator('[data-plans-overlay]').getAttribute('data-state');
const xoWait = (p, s, ms = 8000) => p.waitForFunction((s) => document.querySelector('[data-plans-overlay]').dataset.state === s, s, { timeout: ms });
const xpReady = async (p) => { await p.waitForFunction(() => document.querySelector('[data-rail]').classList.contains('is-in') || !document.documentElement.classList.contains('js-motion')); await p.waitForTimeout(1300); };
const xoOpen = async (p, id) => { await p.locator(`[data-plan-open="${id}"]`).click(); await xoWait(p, 'open'); };
const xoClose = async (p) => { await p.locator('[data-xo-close]').click(); await xoWait(p, 'closed'); };
const rail = (p) => p.evaluate(() => { const s = document.querySelector('[data-rail-scroller]'); return { left: s.scrollLeft, max: s.scrollWidth - s.clientWidth, client: s.clientWidth, width: s.scrollWidth, y: scrollY }; });
const railSettle = async (p) => { let last = -1; for (let i = 0; i < 40; i++) { const l = (await rail(p)).left; if (Math.abs(l - last) < 0.5) return l; last = l; await p.waitForTimeout(120); } return last; };

await test('XP-01', 'Explore Plans in the navigation: exact label, desktop and mobile menu, opens /explore-plans, active state, other items untouched, capsule still fits', async () => {
  const p = await ctx();
  await go(p, '/about');
  const labels = await p.locator('.site-header .nav a:not(.btn)').allInnerTexts();
  assert(labels.join('|') === 'How it works|Explore Plans|For Her|For Him|HUMAN App', 'desktop nav: ' + labels.join('|'));
  assert((await p.locator('.site-header .nav [aria-haspopup], .site-header .nav ul').count()) === 0, 'no dropdown');
  await p.locator('.site-header .nav a', { hasText: 'Explore Plans' }).click();
  await p.waitForURL('**/explore-plans**');
  await p.waitForLoadState('networkidle');
  const cur = await p.locator('.site-header .nav a[aria-current="page"]').allInnerTexts();
  assert(cur.join() === 'Explore Plans', 'active item: ' + cur.join());
  for (const w of [1024, 1100, 1280, 1920]) {
    await p.setViewportSize({ width: w, height: 800 });
    await p.waitForTimeout(120);
    const fit = await p.evaluate(() => {
      const shell = document.querySelector('.site-header__shell').getBoundingClientRect();
      const kids = [...document.querySelectorAll('.site-header__shell > *')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect());
      const overlap = kids.some((a, i) => kids.some((b, j) => j > i && a.right > b.left + 1 && b.right > a.left + 1));
      const links = [...document.querySelectorAll('.site-header .nav a')].map((e) => e.getBoundingClientRect().height);
      return { inside: kids.every((k) => k.left >= shell.left - 1 && k.right <= shell.right + 1), overlap, oneLine: links.every((h) => h < 60) };
    });
    assert(fit.inside && !fit.overlap && fit.oneLine, `capsule at ${w}: ${JSON.stringify(fit)}`);
  }
  await p.context().close();
  const m = await ctx({ viewport: { width: 390, height: 844 } });
  await go(m, '/faq');
  await m.locator('[data-menu-open]').click();
  const ml = await m.locator('#mobile-menu nav a:not(.btn)').allInnerTexts();
  assert(ml.join('|') === 'How it works|Explore Plans|For Her|For Him|HUMAN App', 'mobile menu: ' + ml.join('|'));
  await m.locator('#mobile-menu nav a', { hasText: 'Explore Plans' }).click();
  await m.waitForURL('**/explore-plans**');
  await m.waitForLoadState('networkidle');
  await m.locator('[data-menu-open]').click();
  assert((await m.locator('#mobile-menu nav a[aria-current="page"]').innerText()) === 'Explore Plans', 'mobile active state');
  assert(m.consoleErrors.length === 0, m.consoleErrors.join(' | '));
  await m.context().close();
});

await test('XP-02', 'Explore Plans page: exactly two sections, approved copy word for word, the site’s own typography, no hero, one waitlist action', async () => {
  const p = await ctx();
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, XP);
  await xpReady(p);
  const d = await p.evaluate(() => {
    const cs = (s) => getComputedStyle(document.querySelector(s));
    const t = (s) => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim();
    return {
      sections: document.querySelectorAll('main > section').length,
      hero: document.querySelectorAll('main .page-hero').length,
      eyebrow: t('.xp__eyebrow'), h1: t('h1'), lede: t('.xp__lede'),
      ctaEyebrow: t('.xpc__eyebrow'), ctaH: t('.xpc__title'), ctaP: t('.xpc__lede'), ctaBtn: t('.xpc .btn').replace(/\s*→$/, ''), // the arrow glyph is drawn as an icon
     
      h1Font: cs('h1').fontFamily + '|' + cs('h1').fontStyle, ctaFont: cs('.xpc__title').fontFamily + '|' + cs('.xpc__title').fontStyle,
      ledeFont: cs('.xp__lede').fontFamily, eyebrowCase: cs('.xp__eyebrow').textTransform + '|' + parseFloat(cs('.xp__eyebrow').letterSpacing),
      introTop: document.querySelector('.xp__track').getBoundingClientRect().top,
      links: [...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')),
      forms: document.querySelectorAll('main form, main input, main select').length,
      ground: getComputedStyle(document.querySelector('.xp')).backgroundColor,
    };
  });
  assert(d.sections === 2 && d.hero === 0, `sections ${d.sections}, hero ${d.hero}`);
  assert(d.eyebrow === 'HUMAN' && d.h1 === 'Our preventive health plans.', `heading: ${d.eyebrow} / ${d.h1}`);
  assert(d.lede === 'Explore the different health plans we are developing for individuals, families and different stages of life.', 'lede: ' + d.lede);
  assert(d.ctaH === 'Take the first step towards understanding your health.' && d.ctaP === 'Be among the first to experience HUMAN.' && d.ctaBtn === 'Join the waitlist', `cta: ${d.ctaH} / ${d.ctaP} / ${d.ctaBtn}`);
  assert(/Instrument Serif/.test(d.h1Font) && /italic/.test(d.h1Font) && /Instrument Serif/.test(d.ctaFont) && /italic/.test(d.ctaFont), 'serif italic headings: ' + d.h1Font);
  assert(/Hanken Grotesk/.test(d.ledeFont) && /^uppercase\|/.test(d.eyebrowCase) && Number(d.eyebrowCase.split('|')[1]) > 2, 'body and label type');
  assert(d.introTop < 520, `photographs start at ${d.introTop}px: too far down`);
  assert(d.links.join() === '/waitlist' && d.forms === 0, 'only action is the waitlist: ' + d.links.join());
  assert(d.ground === 'rgb(246, 243, 236)', 'ground ' + d.ground);
  await p.locator('.xpc .btn').click();
  await p.waitForURL('**/waitlist**');
  assert((await p.locator('[data-hp]').count()) === 1, 'existing waitlist opened');
  assert(failed.length === 0 && p.consoleErrors.length === 0, [...failed, ...p.consoleErrors].join(' | '));
  await p.context().close();
});

await test('XP-03', 'Nine cards in the approved order, each with its own supplied photograph (loaded, 3:4, undistorted), code-set titles that clear the arrow', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  await p.evaluate(() => document.querySelectorAll('.xp-card img').forEach((i) => (i.loading = 'eager')));
  await p.waitForFunction(() => [...document.querySelectorAll('.xp-card img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  const cards = await p.evaluate(() =>
    [...document.querySelectorAll('.xp-card')].map((c) => {
      const b = c.querySelector('button'), img = c.querySelector('img'), r = b.getBoundingClientRect();
      const cap = c.querySelector('.xp-card__cap').getBoundingClientRect(), go = c.querySelector('.xp-card__go').getBoundingClientRect(), ti = c.querySelector('.xp-card__title');
      const tr = ti.getBoundingClientRect(), tcs = getComputedStyle(ti);
      const range = document.createRange(); range.selectNodeContents(ti); const ink = range.getBoundingClientRect();
      return {
        id: b.dataset.planOpen, brand: c.querySelector('.xp-card__brand').textContent, title: ti.textContent, src: img.currentSrc, w: r.width, h: r.height,
        fit: getComputedStyle(img).objectFit, nat: img.naturalWidth / img.naturalHeight, font: tcs.fontFamily + '|' + tcs.fontStyle, size: parseFloat(tcs.fontSize),
        clear: ink.right <= go.left - 4 && cap.left >= r.left && ink.bottom <= r.bottom && ink.left >= r.left, lines: Math.round(tr.height / parseFloat(tcs.lineHeight)),
        nested: b.querySelectorAll('a, button, [tabindex]').length, name: b.innerText.replace(/\s+/g, ' ').trim(), badge: c.querySelectorAll('.status-pill, [class*=badge]').length,
      };
    }),
  );
  assert(cards.length === 9 && cards.map((c) => c.id).join() === XP_IDS.join(), 'order: ' + cards.map((c) => c.id).join());
  for (const c of cards) {
    assert(c.brand === 'HUMAN' && c.title === XP_PLANS[c.id][0], `${c.id}: title "${c.title}"`);
    assert(new RegExp(`human-for-${c.id}\\.`).test(c.src), `${c.id}: photograph ${c.src}`);
    assert(Math.abs(c.w / c.h - 0.75) < 0.01 && Math.abs(c.w - cards[0].w) < 0.6, `${c.id}: card ${c.w}x${c.h}`);
    assert(c.fit === 'cover' && Math.abs(c.nat - 0.75) < 0.01, `${c.id}: image fit ${c.fit} ${c.nat}`);
    assert(/Instrument Serif/.test(c.font) && /italic/.test(c.font) && c.size >= 26, `${c.id}: title type ${c.font} ${c.size}`);
    assert(c.clear && c.lines <= 2, `${c.id}: title overflows or meets the arrow (${c.lines} lines)`);
    assert(c.nested === 0 && c.badge === 0, `${c.id}: nested controls or badges`);
  }
  await p.context().close();
});

await test('XP-04', 'Explorer layout: about four cards on desktop, two to three on tablet, one large card and a slice of the next on phones; one row; no page overflow', async () => {
  const p = await ctx();
  for (const [w, h, lo, hi] of [[1920, 1080, 4, 4], [1440, 900, 4, 4], [1280, 720, 4, 4], [1024, 768, 2, 3], [768, 1024, 2, 3], [430, 932, 1, 1], [390, 844, 1, 1], [360, 740, 1, 1]]) {
    await p.setViewportSize({ width: w, height: h });
    await go(p, XP);
    await xpReady(p);
    const d = await p.evaluate(() => {
      const rs = [...document.querySelectorAll('.xp-card')].map((c) => c.getBoundingClientRect());
      const full = rs.filter((r) => r.left >= -0.5 && r.right <= innerWidth + 0.5).length;
      const nxt = rs[full];
      const first = rs[0], wrap = document.querySelector('.xp__intro .xp__title').getBoundingClientRect();
      return { full, peek: nxt ? Math.max(0, innerWidth - nxt.left) : 0, cardW: first.width, rows: new Set(rs.map((r) => Math.round(r.top))).size, over: document.documentElement.scrollWidth - innerWidth, align: Math.abs(first.left - wrap.left), order: rs.every((r, i) => !i || r.left > rs[i - 1].left) };
    });
    assert(d.full >= lo && d.full <= hi, `${w}: ${d.full} whole cards`);
    assert(d.peek >= 24 && d.peek < d.cardW * 0.6, `${w}: next card shows ${Math.round(d.peek)}px of ${Math.round(d.cardW)}`);
    assert(d.rows === 1 && d.order && d.over <= 0 && d.align < 1.5, `${w}: ${JSON.stringify(d)}`);
    if (w <= 430) assert(d.cardW >= w * 0.68, `${w}: phone card only ${Math.round(d.cardW)}px wide`);
    if (w >= 1280) assert(d.cardW >= 250, `${w}: desktop card only ${Math.round(d.cardW)}px wide`);
  }
  await p.context().close();
});

await test('XP-05', 'Explorer controls: arrows land on card edges and disable at the ends, the progress line mirrors the real scroll position, keyboard works, nothing autoplays, the wheel still scrolls the page', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  const state = () => p.evaluate(() => {
    const s = document.querySelector('[data-rail-scroller]'), th = document.querySelector('[data-rail-thumb]').getBoundingClientRect(), tr = document.querySelector('.xp__progress').getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(s).scrollPaddingLeft), max = s.scrollWidth - s.clientWidth;
    const stops = [...document.querySelectorAll('.xp-card')].map((c) => Math.min(max, c.offsetLeft - pad));
    const last = document.querySelector('.xp-card:last-child').getBoundingClientRect();
    return { left: s.scrollLeft, max, onStop: Math.min(...stops.map((v) => Math.abs(v - s.scrollLeft))), thumbW: th.width / tr.width, thumbX: (th.left - tr.left) / tr.width, vis: s.clientWidth / s.scrollWidth,
      prev: document.querySelector('[data-rail-prev]').getAttribute('aria-disabled'), next: document.querySelector('[data-rail-next]').getAttribute('aria-disabled'), lastIn: last.right <= innerWidth - pad + 1 && last.left >= 0 };
  });
  let s = await state();
  assert(s.left === 0 && s.prev === 'true' && s.next === 'false', 'start: ' + JSON.stringify(s));
  assert(Math.abs(s.thumbW - s.vis) < 0.01 && Math.abs(s.thumbX) < 0.005, `progress at start ${s.thumbW} vs ${s.vis}`);
  await p.waitForTimeout(2600);
  assert((await rail(p)).left === 0, 'the row moved on its own');
  const seen = [];
  for (let i = 0; i < 6 && s.next === 'false'; i++) {
    await p.locator('[data-rail-next]').click();
    await railSettle(p);
    s = await state();
    seen.push(Math.round(s.left));
    assert(s.onStop < 1.5, `next landed off a card edge by ${s.onStop}px`);
    assert(Math.abs(s.thumbX - (s.left / s.max) * (1 - s.vis)) < 0.01 && Math.abs(s.thumbW - s.vis) < 0.01, 'progress line out of step with the scroll position');
  }
  assert(s.next === 'true' && s.prev === 'false' && Math.abs(s.left - s.max) < 1.5 && s.lastIn, 'end: ' + JSON.stringify(s) + ' via ' + seen.join());
  assert(Math.abs(s.thumbX + s.thumbW - 1) < 0.01, 'progress line does not reach the end');
  await p.locator('[data-rail-next]').click({ force: true });
  await p.waitForTimeout(300);
  assert(Math.abs((await rail(p)).left - s.max) < 1.5, 'disabled next still moved');
  for (let i = 0; i < 6 && s.prev === 'false'; i++) {
    await p.locator('[data-rail-prev]').click();
    await railSettle(p);
    s = await state();
    assert(s.onStop < 1.5, `prev landed off a card edge by ${s.onStop}px`);
  }
  assert(s.left === 0 && s.prev === 'true', 'back at the start');
  // keyboard
  await p.locator('[data-plan-open="him"]').focus();
  await p.keyboard.press('ArrowRight');
  assert((await p.evaluate(() => document.activeElement.dataset.planOpen)) === 'her', 'ArrowRight');
  await p.keyboard.press('End');
  await railSettle(p);
  s = await state();
  assert((await p.evaluate(() => document.activeElement.dataset.planOpen)) === 'couples' && s.lastIn, 'End reaches the last card');
  await p.keyboard.press('Home');
  await railSettle(p);
  assert((await rail(p)).left === 0, 'Home returns');
  const ring = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + parseFloat(getComputedStyle(document.activeElement).outlineWidth));
  assert(/solid[2-9]/.test(ring), 'focus ring on a card: ' + ring);
  // the wheel over the row scrolls the page, never the row
  await p.mouse.move(700, 560);
  await p.mouse.wheel(0, 500);
  await p.waitForTimeout(700);
  const after = await rail(p);
  assert(after.y > 200 && after.left === 0, `wheel: page ${after.y}, row ${after.left}`);
  // resize keeps the line true
  await p.setViewportSize({ width: 820, height: 900 });
  await p.waitForTimeout(400);
  s = await state();
  assert(Math.abs(s.thumbW - s.vis) < 0.01, 'progress line after resize');
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('XP-06', 'Mouse dragging: the row follows the hand and rests on a card edge; a drag never opens a card; a plain click still does; touch keeps native scrolling', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  const box = await p.locator('[data-plan-open="athletes"]').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  for (let i = 1; i <= 12; i++) { await p.mouse.move(x - i * 30, y); await p.waitForTimeout(16); }
  const mid = await rail(p);
  assert(mid.left > 300, `row did not follow the drag (${mid.left})`);
  await p.mouse.up();
  await p.waitForTimeout(900);
  await railSettle(p);
  assert((await xoState(p)) === 'closed', 'a drag opened a card');
  const onStop = await p.evaluate(() => { const s = document.querySelector('[data-rail-scroller]'); const pad = parseFloat(getComputedStyle(s).scrollPaddingLeft), max = s.scrollWidth - s.clientWidth; return Math.min(...[...document.querySelectorAll('.xp-card')].map((c) => Math.abs(Math.min(max, c.offsetLeft - pad) - s.scrollLeft))); });
  assert(onStop < 1.5, `after a drag the row rests ${onStop}px off a card edge`);
  assert(!(await p.evaluate(() => document.querySelector('[data-rail]').classList.contains('is-dragging'))), 'drag state left on');
  // 3px of wobble is still a click
  const b2 = await p.locator('[data-plan-open="families"]').boundingBox();
  await p.mouse.move(b2.x + 60, b2.y + 80);
  await p.mouse.down();
  await p.mouse.move(b2.x + 63, b2.y + 81);
  await p.mouse.up();
  await xoWait(p, 'open');
  assert((await p.locator('.xo__panel:not([hidden]) .xo__title').innerText()).replace(/\s+/g, ' ').trim() === 'HUMAN for Families.', 'click opened the wrong category');
  await xoClose(p);
  const touch = await p.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-rail-scroller]')); return c.overflowX + '|' + c.touchAction + '|' + c.scrollSnapType; });
  assert(/^auto\|auto\|x( proximity)?$/.test(touch), 'native scrolling: ' + touch);
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('XP-07', 'Every card opens its own overlay: the same photograph, the right title, all 41 plan names in order as static text, the development note; nothing else', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  let total = 0;
  for (const id of XP_IDS) {
    const cardSrc = await p.locator(`[data-plan-open="${id}"] img`).evaluate((i) => i.currentSrc);
    await p.locator(`[data-plan-open="${id}"]`).scrollIntoViewIfNeeded();
    await railSettle(p);
    await p.locator(`[data-plan-open="${id}"]`).click();
    // at the moment of opening the overlay shows the very file the card was showing
    const firstSrc = await p.locator('[data-xo-img]').evaluate((i) => i.src);
    await xoWait(p, 'open');
    const d = await p.evaluate(() => {
      const dlg = document.querySelector('[data-plans-overlay]'), panel = dlg.querySelector('.xo__panel:not([hidden])');
      const t = (e) => e.textContent.replace(/\s+/g, ' ').trim();
      return {
        open: dlg.open, panels: dlg.querySelectorAll('.xo__panel:not([hidden])').length, name: t(document.getElementById(dlg.getAttribute('aria-labelledby'))),
        brand: t(panel.querySelector('.xo__brand')), label: t(panel.querySelector('.xo__label')), status: t(panel.querySelector('.xo__status')),
        plans: [...panel.querySelectorAll('.xo__list li .xo__plan')].map(t), nums: [...panel.querySelectorAll('.xo__list li .xo__n')].map(t),
        listTag: panel.querySelector('.xo__list').tagName, interactive: [...dlg.querySelectorAll('a, button, input, [role=button], summary, [onclick]')].map((e) => e.getAttribute('aria-label') || t(e)),
        cursor: [...panel.querySelectorAll('.xo__list li')].map((li) => getComputedStyle(li).cursor).join(), img: dlg.querySelector('[data-xo-img]').currentSrc, alt: dlg.querySelector('[data-xo-img]').alt,
        imgOk: dlg.querySelector('[data-xo-img]').naturalWidth > 0, font: getComputedStyle(panel.querySelector('.xo__title')).fontFamily + getComputedStyle(panel.querySelector('.xo__title')).fontStyle, planFont: getComputedStyle(panel.querySelector('.xo__plan')).fontFamily,
        capGone: getComputedStyle(dlg.querySelector('[data-xo-cap]')).opacity, extra: panel.querySelectorAll('svg, img, details').length,
      };
    });
    const [title, plans] = XP_PLANS[id];
    assert(d.open && d.panels === 1 && d.name === `HUMAN ${title}`, `${id}: dialog name "${d.name}"`);
    assert(d.brand === 'HUMAN' && d.label === 'Memberships' && d.status === 'Memberships currently in development.', `${id}: labels ${d.brand}/${d.label}/${d.status}`);
    assert(d.plans.join('|') === plans.join('|'), `${id}: plans ${d.plans.join('|')}`);
    assert(d.nums.join() === plans.map((_, i) => String(i + 1).padStart(2, '0')).join() && d.listTag === 'OL', `${id}: numbering ${d.nums.join()}`);
    assert(d.interactive.join() === 'Close' && !/pointer/.test(d.cursor) && d.extra === 0, `${id}: controls in the overlay: ${d.interactive.join()}`);
    assert(firstSrc === cardSrc && new RegExp(`human-for-${id}\\.`).test(d.img) && d.imgOk && d.alt.length > 20 && d.capGone === '0', `${id}: photograph ${firstSrc} vs ${cardSrc}`);
    assert(/Instrument Serif.*italic/.test(d.font) && /Hanken Grotesk/.test(d.planFont), `${id}: type`);
    total += d.plans.length;
    await xoClose(p);
  }
  assert(total === 41, `plan names shown: ${total}`);
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('XP-08', 'Overlay behaviour: focus moves in and is held, Escape / close / backdrop all close it, a click inside does not, focus and both scroll positions return exactly, the page cannot scroll behind it', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  // far end of the row, page nudged down: the hardest position to preserve
  await p.evaluate(() => { document.querySelector('[data-rail-scroller]').scrollTo({ left: 99999, behavior: 'instant' }); scrollTo({ top: 140, behavior: 'instant' }); });
  await railSettle(p);
  const before = await rail(p);
  const cardBefore = await p.locator('[data-plan-open="couples"]').boundingBox();
  for (const how of ['escape', 'button', 'backdrop']) {
    await p.locator('[data-plan-open="couples"]').focus();
    await p.keyboard.press('Enter');
    await xoWait(p, 'open');
    const o = await p.evaluate(() => ({ focus: document.activeElement.getAttribute('aria-label'), lock: getComputedStyle(document.documentElement).overflowY, src: document.querySelector('.xp-card.is-source button')?.dataset.planOpen, modal: document.querySelector('[data-plans-overlay]').matches(':modal') }));
    assert(o.focus === 'Close' && o.lock === 'hidden' && o.src === 'couples' && o.modal, `${how}: open state ${JSON.stringify(o)}`);
    await p.keyboard.press('Tab');
    await p.keyboard.press('Tab');
    assert(await p.evaluate(() => !!document.activeElement.closest('[data-plans-overlay]')), `${how}: focus left the dialog`);
    await p.mouse.wheel(0, 600);
    await p.waitForTimeout(250);
    assert(Math.abs((await rail(p)).y - before.y) < 1, `${how}: page scrolled behind the overlay`);
    const shell = await p.locator('[data-xo-shell]').boundingBox();
    await p.mouse.click(shell.x + shell.width * 0.7, shell.y + shell.height * 0.5);
    await p.waitForTimeout(200);
    assert((await xoState(p)) === 'open', `${how}: a click inside closed it`);
    if (how === 'escape') await p.keyboard.press('Escape');
    else if (how === 'button') await p.locator('[data-xo-close]').click();
    else await p.mouse.click(8, 450);
    await xoWait(p, 'closed');
    const a = await rail(p);
    const c = await p.evaluate(() => ({ focus: document.activeElement.dataset.planOpen, lock: document.documentElement.style.overflow + document.documentElement.style.paddingRight, src: document.querySelectorAll('.is-source').length, open: document.querySelector('[data-plans-overlay]').open, vis: getComputedStyle(document.querySelector('[data-plan-open="couples"]')).visibility }));
    assert(Math.abs(a.left - before.left) < 1 && Math.abs(a.y - before.y) < 1, `${how}: position moved (row ${before.left}→${a.left}, page ${before.y}→${a.y})`);
    assert(c.focus === 'couples' && c.lock === '' && c.src === 0 && !c.open && c.vis === 'visible', `${how}: after close ${JSON.stringify(c)}`);
    const cardAfter = await p.locator('[data-plan-open="couples"]').boundingBox();
    assert(Math.abs(cardAfter.x - cardBefore.x) < 1 && Math.abs(cardAfter.y - cardBefore.y) < 1, `${how}: the card moved`);
  }
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('XP-09', 'Signature expansion: the panel starts exactly on the card and lands centred with the photograph beside the list; returns to the card; rapid and interrupted presses leave one clean state', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  for (const id of ['him', 'seniors']) {
    const start = await p.evaluate((id) => {
      const btn = document.querySelector(`[data-plan-open="${id}"]`), card = btn.getBoundingClientRect();
      btn.click();
      const sh = document.querySelector('[data-xo-shell]'), r = sh.getBoundingClientRect(), ph = document.querySelector('[data-xo-photo]').getBoundingClientRect();
      const an = sh.getAnimations()[0];
      return { d: Math.max(Math.abs(r.left - card.left), Math.abs(r.top - card.top), Math.abs(r.width - card.width), Math.abs(r.height - card.height)), photo: Math.max(Math.abs(ph.width - card.width), Math.abs(ph.height - card.height), Math.abs(ph.left - card.left)), ms: an?.effect.getTiming().duration, flights: document.querySelector('[data-plans-overlay]').getAnimations({ subtree: true }).length, cap: getComputedStyle(document.querySelector('[data-xo-cap]')).opacity, capTitle: document.querySelector('[data-xo-cap-title]').textContent };
    }, id);
    assert(start.d < 1 && start.photo < 1, `${id}: expansion does not start on the card (${start.d}px, photo ${start.photo}px)`);
    assert(start.ms >= 400 && start.ms <= 600 && start.flights >= 4 && Number(start.cap) > 0.9 && start.capTitle === XP_PLANS[id][0], `${id}: flight ${JSON.stringify(start)}`);
    await xoWait(p, 'open');
    await p.waitForTimeout(900);
    const rest = await p.evaluate(() => {
      const r = document.querySelector('[data-xo-shell]').getBoundingClientRect(), ph = document.querySelector('[data-xo-photo]').getBoundingClientRect(), img = document.querySelector('[data-xo-img]');
      const rows = [...document.querySelectorAll('.xo__panel:not([hidden]) .xo__list li')].map((li) => Number(getComputedStyle(li).opacity));
      return { cx: Math.abs(r.left + r.width / 2 - innerWidth / 2), cy: Math.abs(r.top + r.height / 2 - innerHeight / 2), w: r.width / innerWidth, h: r.height / innerHeight, split: ph.width / r.width, photoH: ph.height / r.height, ratio: ph.width / ph.height, fit: getComputedStyle(img).objectFit, rows: Math.min(...rows), flying: document.querySelector('[data-xo-shell]').className, radius: parseFloat(getComputedStyle(document.querySelector('[data-xo-shell]')).borderTopLeftRadius), scrim: getComputedStyle(document.querySelector('[data-xo-scrim]')).backdropFilter };
    });
    assert(rest.cx < 1.5 && rest.cy < 1.5 && rest.w > 0.78 && rest.w <= 0.9 && rest.h <= 0.9, `${id}: resting panel ${JSON.stringify(rest)}`);
    assert(Math.abs(rest.split - 0.4) < 0.02 && rest.photoH > 0.99 && Math.abs(rest.ratio - 0.75) < 0.06 && rest.fit === 'cover', `${id}: photograph side ${JSON.stringify(rest)}`);
    assert(rest.rows === 1 && !/is-flying/.test(rest.flying) && rest.radius >= 28 && /blur/.test(rest.scrim), `${id}: settled state ${JSON.stringify(rest)}`);
    // return: ends on the card
    const end = await p.evaluate(async () => {
      document.querySelector('[data-xo-close]').click();
      const sh = document.querySelector('[data-xo-shell]');
      const an = sh.getAnimations()[0];
      const kf = an.effect.getKeyframes().at(-1);
      const card = document.querySelector('.xp-card.is-source button').getBoundingClientRect();
      return { d: Math.max(Math.abs(parseFloat(kf.left) - card.left), Math.abs(parseFloat(kf.top) - card.top), Math.abs(parseFloat(kf.width) - card.width), Math.abs(parseFloat(kf.height) - card.height)), ms: an.effect.getTiming().duration };
    });
    assert(end.d < 1 && end.ms >= 350 && end.ms <= 550, `${id}: return does not end on the card (${JSON.stringify(end)})`);
    await xoWait(p, 'closed');
  }
  // rapid presses: one overlay, never two
  await p.evaluate(() => { const b = document.querySelector('[data-plan-open="her"]'); b.click(); b.click(); document.querySelector('[data-plan-open="him"]').click(); });
  await xoWait(p, 'open');
  assert((await p.locator('.xo__panel:not([hidden])').count()) === 1 && (await p.locator('.xo__panel:not([hidden]) .xo__title').innerText()).includes('for Her.'), 'rapid presses');
  // close while still opening, then reopen at once, several times
  await xoClose(p);
  for (let i = 0; i < 4; i++) {
    await p.locator('[data-plan-open="athletes"]').click();
    await p.waitForTimeout(90 + i * 60);
    await p.keyboard.press('Escape');
    await xoWait(p, 'closed');
    const c = await p.evaluate(() => ({ open: document.querySelector('[data-plans-overlay]').open, src: document.querySelectorAll('.is-source').length, lock: document.documentElement.style.overflow, anim: document.querySelector('[data-plans-overlay]').getAnimations({ subtree: true }).length, fly: document.querySelector('[data-xo-shell]').classList.contains('is-flying') }));
    assert(!c.open && c.src === 0 && c.lock === '' && c.anim === 0 && !c.fly, `interrupted ${i}: ${JSON.stringify(c)}`);
  }
  await xoOpen(p, 'athletes');
  assert((await p.locator('.xo__panel:not([hidden]) .xo__list li').count()) === 6, 'reopens normally afterwards');
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('XP-10', 'Overlay at phone, tablet, desktop and landscape sizes: inside the screen, close control reachable, every plan name and the note visible or scrollable, text never clipped', async () => {
  for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 720], [1024, 768], [768, 1024], [430, 932], [390, 844], [360, 640], [844, 390], [667, 375]]) {
    const p = await ctx({ viewport: { width: w, height: h }, hasTouch: w < 900 });
    await go(p, XP);
    await xpReady(p);
    for (const id of ['athletes', 'professionals']) {
      await p.locator(`[data-plan-open="${id}"]`).scrollIntoViewIfNeeded();
      await railSettle(p);
      await xoOpen(p, id);
      await p.waitForTimeout(700);
      const d = await p.evaluate(async () => {
        const sh = document.querySelector('[data-xo-shell]').getBoundingClientRect(), cl = document.querySelector('[data-xo-close]').getBoundingClientRect(), body = document.querySelector('[data-xo-body]'), ph = document.querySelector('[data-xo-photo]').getBoundingClientRect();
        const panel = document.querySelector('.xo__panel:not([hidden])'), status = panel.querySelector('.xo__status'), tr = document.createRange();
        tr.selectNodeContents(panel.querySelector('.xo__title'));
        const title = tr.getBoundingClientRect(); // the words themselves, not the heading's box
        const clipped = [...panel.querySelectorAll('.xo__plan, .xo__title')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > sh.right - 8).length;
        const scrolls = body.scrollHeight > body.clientHeight + 1;
        body.scrollTop = body.scrollHeight;
        await new Promise((r) => requestAnimationFrame(r));
        const st = status.getBoundingClientRect(), b = body.getBoundingClientRect();
        const atEnd = st.bottom <= b.bottom + 1 && st.bottom <= sh.bottom + 1;
        body.scrollTop = 0;
        return { in: sh.left >= 0 && sh.top >= 0 && sh.right <= innerWidth && sh.bottom <= innerHeight, close: cl.left >= sh.left && cl.right <= sh.right && cl.top >= sh.top && cl.bottom <= innerHeight && cl.width >= 44 && cl.height >= 44, clipped, scrolls, atEnd, tab: body.tabIndex, split: ph.height > sh.height * 0.98, photo: [Math.round(ph.width), Math.round(ph.height)], titleUnderClose: title.right > cl.left - 2 && title.top < cl.bottom && title.bottom > cl.top, over: document.documentElement.scrollWidth - innerWidth, planSize: parseFloat(getComputedStyle(panel.querySelector('.xo__plan')).fontSize) };
      });
      assert(d.in && d.close && d.over <= 0, `${w}x${h} ${id}: panel or close control off screen ${JSON.stringify(d)}`);
      assert(d.clipped === 0 && d.atEnd && !d.titleUnderClose && d.planSize >= 16, `${w}x${h} ${id}: content ${JSON.stringify(d)}`);
      assert(!d.scrolls || d.tab === 0, `${w}x${h} ${id}: scrolling list is not keyboard reachable`);
      assert(d.photo[0] >= 150 && d.photo[1] >= 150, `${w}x${h} ${id}: photograph ${d.photo}`);
      if (w >= 900) assert(d.split, `${w}x${h}: expected the split composition`);
      if (w < 600) assert(!d.split, `${w}x${h}: expected the vertical composition`);
      await xoClose(p);
    }
    assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
    await p.context().close();
  }
});

await test('XP-11', 'Reduced motion, no JavaScript and a missing photograph: everything still readable and usable', async () => {
  const r = await ctx({ reducedMotion: 'reduce' });
  await go(r, XP);
  const vis = await r.evaluate(() => [...document.querySelectorAll('.xp-card, .xp__controls')].every((e) => getComputedStyle(e).opacity === '1' && getComputedStyle(e).transform === 'none'));
  assert(vis, 'reduced motion: cards hidden or offset');
  const flights = await r.evaluate(() => { document.querySelector('[data-plan-open="kids"]').click(); const d = document.querySelector('[data-plans-overlay]'); return { state: d.dataset.state, shell: document.querySelector('[data-xo-shell]').getAnimations().length, rows: getComputedStyle(d.querySelector('.xo__panel:not([hidden]) .xo__list li')).animationName }; });
  assert(flights.state === 'open' && flights.shell === 0 && flights.rows === 'none', 'reduced motion: ' + JSON.stringify(flights));
  assert((await r.locator('.xo__panel:not([hidden]) .xo__plan').allInnerTexts()).join('|') === XP_PLANS.kids[1].join('|'), 'reduced motion: plans');
  await r.keyboard.press('Escape');
  await xoWait(r, 'closed');
  assert((await r.evaluate(() => document.activeElement.dataset.planOpen)) === 'kids', 'reduced motion: focus return');
  const hov = await r.evaluate(() => getComputedStyle(document.querySelector('.xp-card__media img')).transitionDuration);
  assert(/^0s/.test(hov), 'reduced motion: image zoom still animated');
  await r.context().close();

  const n = await ctx({ javaScriptEnabled: false });
  await go(n, XP);
  const t = await n.locator('main').innerText();
  const all = Object.values(XP_PLANS).flatMap((v) => v[1]);
  assert(all.every((name) => t.includes(name)) && t.includes('Memberships currently in development.'), 'no JS: plan names missing');
  assert((await n.locator('.xp-card').count()) === 9 && (await n.locator('.xp__controls').isHidden()), 'no JS: cards present, dead controls hidden');
  assert(await n.locator('.xp-card').first().evaluate((e) => getComputedStyle(e).opacity === '1'), 'no JS: cards visible');
  assert((await n.locator('.xpc .btn').getAttribute('href')) === '/waitlist', 'no JS: waitlist link');
  await n.context().close();

  const m = await ctx();
  await m.route(/human-for-seniors/, (rt) => rt.abort());
  await go(m, XP);
  await xpReady(m);
  const miss = await m.evaluate(() => { const c = document.querySelector('[data-plan-open="seniors"]').closest('.xp-card'); return { cls: c.classList.contains('is-missing'), img: getComputedStyle(c.querySelector('img')).visibility, bg: getComputedStyle(c.querySelector('.xp-card__media')).backgroundColor, title: c.querySelector('.xp-card__title').getBoundingClientRect().height > 20 }; });
  assert(miss.cls && miss.img === 'hidden' && miss.bg !== 'rgba(0, 0, 0, 0)' && miss.title, 'missing photograph: ' + JSON.stringify(miss));
  await xoOpen(m, 'seniors');
  assert((await m.locator('.xo__panel:not([hidden]) .xo__plan').count()) === 4 && (await m.locator('[data-xo-img]').isHidden()), 'missing photograph: overlay');
  await m.context().close();
});

await test('XP-12', 'Explore Plans honesty: no prices, counts, panels, frequencies, outcomes, availability or partnership claims, no purchase path; images load only from the supplied set', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  const text = await p.evaluate(() => document.querySelector('main').textContent + ' ' + document.querySelector('[data-plans-overlay]').textContent);
  const banned = /₹|\bRs\b|\$\s?\d|\bprice|pricing|per (month|year)|\/mo\b|discount|\boffer\b|biomarker|\b\d+\s*(\+\s*)?(tests|markers|parameters)|every \d+ (months|weeks)|consultation|doctor|diagnos|treat|cure|guarantee|testimonial|best[- ]seller|most popular|recommended|limited|exclusive|available now|buy|checkout|subscribe|add to cart|partner|sponsor|official|leading|launch(es|ing)? (on|in) /i;
  const hit = text.match(banned);
  assert(!hit, `claim on the page: "${hit && hit[0]}"`);
  const imgs = await p.evaluate(() => [...document.querySelectorAll('main img, [data-plans-overlay] img')].map((i) => i.currentSrc || i.src).filter(Boolean));
  assert(imgs.length >= 9 && imgs.every((s) => /\/_astro\/human-for-(him|her|athletes|seniors|families|professionals|young-adults|kids|couples)\./.test(s)), 'image sources: ' + imgs.join(', '));
  const ext = p.requests.filter((q) => !q.url.startsWith(BASE) && !q.url.startsWith('data:'));
  assert(ext.length === 0 && p.requests.every((q) => q.method === 'GET'), 'requests: ' + ext.map((q) => q.url).join());
  await p.context().close();
});

// ---------- informational pages: About, FAQ, Privacy & Terms, Medical Disclaimer ----------
const norm = (s) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const pageText = async (p, sel = 'main') => norm(await p.locator(sel).evaluate((e) => e.textContent));
const CTA_COPY = ['Take the first step towards understanding your health.', 'Be among the first to experience HUMAN.', 'Join the waitlist'];

await test('ABOUT-01', 'About: the approved story in six parts, word for word, in the site’s type; approved photographs only; closing invitation opens the existing waitlist', async () => {
  const p = await ctx();
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, '/about');
  const t = await pageText(p);
  const must = [
    'About HUMAN', 'You deserve to understand your health.',
    'We spend so much of our lives taking care of the things that matter to us. Yet when it comes to our own health, we often wait until something feels wrong.',
    "We believe understanding your health should be a part of life, not something you think about only when you're unwell.",
    'Making health easier to understand.',
    'HUMAN is a preventive health platform being developed to help you better understand your body through blood tests and personalised health insights.',
    'We want to make it easier for you to understand what your blood test results mean, what changes over time and what may need attention.',
    'Because receiving a health report is one thing. Understanding it is another.',
    'No two humans are the same.',
    'Our bodies are different. Our lifestyles are different. Our health needs change as we grow older.',
    'A woman in her twenties may have very different health concerns from a man in his forties. An athlete may have different needs from someone working long hours at a desk.',
    "That's why we're developing different preventive health plans around different people and different stages of life.",
    'A clearer picture of your health.', "We're building HUMAN around three simple ideas.",
    'Understand your body.', 'Make sense of your blood test results in language you can understand.',
    'Understand what changes.', 'Follow how your health markers change over time, rather than looking at a single report in isolation.',
    'Make informed decisions.', 'Have clearer information to guide your health decisions and conversations with your doctor.',
    'Understanding your health should be for everyone.',
    "We want to build a future where preventive health is easier to access, easier to understand and a natural part of people's lives.",
    "HUMAN is currently in development. We're working towards creating a health experience that is personal, meaningful and built around you.",
    ...CTA_COPY,
  ];
  for (const m of must) assert(t.includes(m), `missing: "${m.slice(0, 60)}"`);
  const d = await p.evaluate(() => {
    const cs = (e) => getComputedStyle(e);
    const eyebrows = [...document.querySelectorAll('main .ab__eyebrow')].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
    return {
      h1: document.querySelectorAll('h1').length, h2: [...document.querySelectorAll('main h2')].map((e) => e.textContent.trim()), h3: document.querySelectorAll('main .ab-build__list h3').length,
      eyebrows, h1Font: cs(document.querySelector('h1')).fontFamily + cs(document.querySelector('h1')).fontStyle, h2Font: cs(document.querySelector('main h2')).fontFamily + cs(document.querySelector('main h2')).fontStyle,
      body: cs(document.querySelector('.ab__body p')).fontFamily, ground: cs(document.querySelector('main section')).backgroundColor,
      line: cs(document.querySelector('.ab-what__line')).fontFamily + cs(document.querySelector('.ab-what__line')).fontStyle,
      lineCount: (document.querySelector('main').textContent.match(/Understanding it is another\./g) || []).length,
      imgs: [...document.querySelectorAll('main img')].map((i) => ({ src: i.currentSrc || i.src, ok: i.complete && i.naturalWidth > 0, alt: i.alt.length, ratio: Math.abs(i.naturalWidth / i.naturalHeight - i.width / i.height) < 5 })),
      links: [...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')), measure: Math.max(...[...document.querySelectorAll('main .ab__body p')].map((e) => e.getBoundingClientRect().width / parseFloat(cs(e).fontSize))),
      cards: document.querySelectorAll('main .xp-card, main details, main form').length, dark: document.querySelectorAll('main .on-dark').length,
    };
  });
  assert(d.h1 === 1 && d.h2.length === 5 && d.h3 === 3, `headings h1 ${d.h1}, h2 ${d.h2.length}, principles ${d.h3}`);
  assert(d.eyebrows.join('|') === 'About HUMAN|01 — What is HUMAN|02 — Our belief|03 — What we are building|04 — Our vision', 'labels: ' + d.eyebrows.join('|'));
  assert(/Instrument Serif.*italic/.test(d.h1Font) && /Instrument Serif.*italic/.test(d.h2Font) && /Instrument Serif.*italic/.test(d.line) && /Hanken Grotesk/.test(d.body), 'type: ' + d.h1Font + ' / ' + d.body);
  assert(d.ground === 'rgb(246, 243, 236)' && d.dark === 0 && d.lineCount === 1, `ground ${d.ground}, emphasis line shown ${d.lineCount}x`);
  assert(d.imgs.length >= 2 && d.imgs.every((i) => i.ok && i.alt > 10 && /\/_astro\/(care-meal|journey-professional|journey-elder|A05-female-runners)\./.test(i.src)), 'photographs: ' + JSON.stringify(d.imgs));
  assert(t.includes('Images, where shown, are of models. They are not HUMAN members.'), 'model disclosure missing');
  assert(d.links.join() === 'mailto:hello@humanforlife.in,/waitlist' && d.cards === 0 && t.includes('To get in touch, write to hello@humanforlife.in.'), 'actions and contact: ' + d.links.join());
  assert(d.measure <= 42, `body lines run to about ${Math.round(d.measure * 2)} characters`);
  assert(!/Abdanshi|Hana|founder|testimonial|India's first|leading|revolution|empower|unlock|reimagin|cutting-edge|world-class/i.test(t), 'unapproved claim or founder detail');
  await p.locator('.xpc .btn').click();
  await p.waitForURL('**/waitlist**');
  assert((await p.locator('[data-hp]').count()) === 1, 'existing waitlist opened');
  assert(failed.length === 0 && p.consoleErrors.length === 0, [...failed, ...p.consoleErrors].join(' | '));
  await p.context().close();
  const q = await ctx({ reducedMotion: 'reduce' });
  for (const w of [1920, 1440, 1280, 1024, 768, 430, 390, 360]) {
    await q.setViewportSize({ width: w, height: w < 500 ? 780 : 900 });
    await go(q, '/about');
    const r = await q.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, clip: [...document.querySelectorAll('main h1, main h2, main h3, main p')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 0.5).length, h1: parseFloat(getComputedStyle(document.querySelector('h1')).fontSize), cols: new Set([...document.querySelectorAll('.ab-build__list li')].map((li) => Math.round(li.getBoundingClientRect().left))).size }));
    assert(r.over <= 0 && r.clip === 0, `${w}: overflow ${r.over}, clipped ${r.clip}`);
    assert(r.h1 >= 40 && r.h1 <= 90 && r.cols === (w >= 900 ? 3 : 1), `${w}: h1 ${r.h1}px, principle columns ${r.cols}`);
  }
  await q.context().close();
});

const FAQ_Q = {
  'Understanding HUMAN': ['What is HUMAN?', 'What is preventive health?', 'Why was HUMAN created?', 'How is HUMAN different from a regular health check-up?', 'Is HUMAN available right now?'],
  'Health Plans & Memberships': ['Who is HUMAN for?', 'What health plans does HUMAN offer?', 'Are the plans for men and women different?', 'How much will a HUMAN membership cost?', 'Can I choose a plan based on my health concerns?'],
  'Blood Tests & Health Insights': ['What is a biomarker?', 'What can blood tests tell me about my health?', 'Which blood tests will be included?', 'How will my blood samples be collected?', 'How often will I need to get tested?', 'Will HUMAN help me understand my results?', 'Will I be able to track my health over time?'],
  'Medical Care & Safety': ['Can HUMAN replace my doctor?', 'Can HUMAN detect every health condition?', 'What if something is abnormal in my blood test results?', 'Can I use HUMAN if I already have a medical condition?', 'Should I wait for HUMAN if I am experiencing symptoms?'],
  'Waitlist & Availability': ['What happens when I join the waitlist?', 'Does joining the waitlist mean I have purchased a membership?', 'When will HUMAN launch?', 'Where will HUMAN be available?'],
};

await test('FAQ-01', 'FAQ content: approved introduction, five categories in order, exactly 26 questions with their answers, links on existing words, closing invitation', async () => {
  const p = await ctx({ javaScriptEnabled: false }); // the full content must be in the page itself
  await go(p, '/faq');
  const t = await pageText(p);
  for (const m of ['HUMAN', 'Your questions, answered.', "Everything you need to know about HUMAN, what we're building and how we want to help you understand your health.", ...CTA_COPY]) assert(t.includes(m), `missing: "${m}"`);
  const cats = await p.evaluate(() => [...document.querySelectorAll('.fq__panel')].map((s) => ({ name: s.querySelector('h2').textContent.trim(), qs: [...s.querySelectorAll('.fq__q button > span:first-child')].map((e) => e.textContent.trim()), as: [...s.querySelectorAll('.fq__a p')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), vis: [...s.querySelectorAll('.fq__a p')].every((e) => e.getBoundingClientRect().height > 10 && getComputedStyle(e).visibility === 'visible') })));
  assert(cats.map((c) => c.name).join('|') === Object.keys(FAQ_Q).join('|'), 'categories: ' + cats.map((c) => c.name).join('|'));
  let n = 0;
  for (const c of cats) {
    assert(c.qs.join('|') === FAQ_Q[c.name].join('|'), `${c.name}: ${c.qs.join('|')}`);
    assert(c.as.length === c.qs.length && c.as.every((a) => a.length > 60) && c.vis, `${c.name}: answers missing or hidden without scripts`);
    n += c.qs.length;
  }
  assert(n === 26, `questions: ${n}`);
  const spot = [
    'HUMAN is a preventive health platform being developed to help you understand your body through blood tests, personalised health insights and tracking changes in your health over time.',
    'We are developing plans for men, women, athletes, seniors, families, professionals, young adults, children and couples. You can discover these upcoming plans on our Explore Plans page.',
    'We are currently working on our membership structure and pricing. We will share confirmed details before memberships become available.',
    'A biomarker is something we can measure in your body that gives us information about your health. For example, your blood sugar, cholesterol and iron levels are biomarkers.',
    'We are currently evaluating blood collection methods and diagnostic partners. We will explain the confirmed collection process before memberships become available.',
    'No. HUMAN is intended to help you understand your health information. It is not a replacement for a qualified medical professional, medical diagnosis or treatment.',
    'No. If you are experiencing symptoms or have concerns about your health, please seek appropriate medical advice. Do not wait for HUMAN to become available.',
    'No. Joining the waitlist does not purchase a membership or commit you to buying one.',
    'HUMAN is being developed for India. Our initial service locations will be announced once our operational arrangements are confirmed.',
  ];
  for (const s of spot) assert(t.includes(s), `answer changed: "${s.slice(0, 50)}"`);
  const links = await p.evaluate(() => [...document.querySelectorAll('.fq__a a')].map((a) => a.textContent.trim() + '→' + a.getAttribute('href')));
  assert(links.join('|') === 'join our waitlist→/waitlist|Explore Plans page→/explore-plans', 'answer links: ' + links.join('|'));
  assert((await p.locator('.fq__more a').getAttribute('href')) === 'mailto:hello@humanforlife.in' && t.includes('Have another question? Write to hello@humanforlife.in.'), 'contact line for further questions');
  assert((await p.locator('main img, main picture, main video').count()) === 0, 'FAQ carries imagery');
  assert((await p.locator('.xpc .btn').getAttribute('href')) === '/waitlist' && (await p.locator('.fq__cats').isHidden()), 'no-JS: waitlist link, switcher hidden');
  assert(!/₹|\bRs\b|per (month|year)|\b\d+\s*\+?\s*(biomarkers|tests|markers)\b|launch(es|ing)? (on|in) \d|guarantee/i.test(t), 'unapproved claim');
  await p.context().close();
});

await test('FAQ-02', 'FAQ interaction: one category at a time, first question open, questions expand independently with mouse and keyboard, category change resets, phone tabs scroll', async () => {
  const p = await ctx();
  await go(p, '/faq');
  const state = () => p.evaluate(() => ({
    tab: [...document.querySelectorAll('[data-faq-tab]')].filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.textContent.trim()).join(),
    panels: [...document.querySelectorAll('.fq__panel')].filter((s) => getComputedStyle(s).display !== 'none').map((s) => s.querySelector('h2').textContent.trim()).join(),
    open: [...document.querySelectorAll('.fq__panel.is-active .fq__item')].map((i) => { const b = i.querySelector('button'), a = i.querySelector('.fq__a'); const pr = a.querySelector('p').getBoundingClientRect(); return b.getAttribute('aria-expanded') === 'true' && getComputedStyle(a).visibility === 'visible' && a.getBoundingClientRect().height >= pr.height - 1 ? 1 : b.getAttribute('aria-expanded') === 'false' && getComputedStyle(a).visibility === 'hidden' ? 0 : -1; }).join(''),
    roles: document.querySelector('[data-faq-tabs]').getAttribute('role') + '/' + document.querySelector('.fq__panel.is-active').getAttribute('role'),
    wired: [...document.querySelectorAll('[data-faq-q]')].every((b) => b.tagName === 'BUTTON' && document.getElementById(b.getAttribute('aria-controls'))?.classList.contains('fq__a')),
  }));
  await p.evaluate(() => (window.__same = true));
  let s = await state();
  assert(s.tab === 'Understanding HUMAN' && s.panels === 'Understanding HUMAN' && s.open === '10000' && s.roles === 'tablist/tabpanel' && s.wired, 'initial: ' + JSON.stringify(s));
  // several open at once; each closes on its own
  await p.locator('.fq__panel.is-active [data-faq-q]').nth(2).click();
  await p.locator('.fq__panel.is-active [data-faq-q]').nth(4).click();
  await p.waitForTimeout(500);
  assert((await state()).open === '10101', 'independent expansion: ' + (await state()).open);
  await p.locator('.fq__panel.is-active [data-faq-q]').nth(0).click();
  await p.waitForTimeout(500);
  assert((await state()).open === '00101', 'collapse: ' + (await state()).open);
  // keyboard: Enter and Space
  await p.locator('.fq__panel.is-active [data-faq-q]').nth(1).focus();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(450);
  assert((await state()).open === '01101', 'Enter');
  await p.keyboard.press('Space');
  await p.waitForTimeout(450);
  assert((await state()).open === '00101', 'Space');
  const ring = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + parseFloat(getComputedStyle(document.activeElement).outlineWidth));
  assert(/solid[2-9]/.test(ring), 'focus ring: ' + ring);
  // a collapsed answer's link is not a keyboard stop; an open one's is
  const stops = async () => { const seen = []; await p.locator('.fq__panel.is-active [data-faq-q]').first().focus(); for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab'); seen.push(await p.evaluate(() => document.activeElement.getAttribute('href') || '')); } return seen; };
  let seen = await stops();
  assert(seen.includes('/waitlist') && seen.indexOf('/waitlist') < 6, 'open answer link not reachable: ' + seen.join());
  await p.locator('.fq__panel.is-active [data-faq-q]').nth(4).click();
  await p.waitForTimeout(500);
  seen = await stops();
  assert(seen.slice(0, 4).every((h) => h !== '/waitlist') , 'collapsed answer link still focusable: ' + seen.join());
  // categories (starting away from the one already showing, and ending back on it)
  const order = Object.entries(FAQ_Q);
  for (const [name, qs] of [...order.slice(1), order[0]]) {
    await p.locator('[data-faq-tab]', { hasText: name }).click();
    await p.waitForTimeout(350);
    s = await state();
    assert(s.tab === name && s.panels === name && s.open === '0'.repeat(qs.length), `${name}: ${JSON.stringify(s)}`);
    const shown = await p.locator('.fq__panel.is-active .fq__q button > span:first-child').allInnerTexts();
    assert(shown.join('|') === qs.join('|'), `${name}: wrong questions`);
    for (let i = 0; i < qs.length; i++) await p.locator('.fq__panel.is-active [data-faq-q]').nth(i).click();
    await p.waitForTimeout(450);
    assert((await state()).open === '1'.repeat(qs.length), `${name}: not every question opens`);
  }
  // leaving a category closes it: nothing from another category is found open
  await p.locator('[data-faq-tab]').nth(2).click();
  await p.locator('[data-faq-tab]').first().click();
  await p.waitForTimeout(300);
  assert((await state()).open === '00000', 'state leaked between categories');
  await p.locator('[data-faq-tab]').first().focus();
  await p.keyboard.press('ArrowRight');
  assert((await state()).tab === 'Health Plans & Memberships' && (await p.evaluate(() => document.activeElement.textContent.trim())) === 'Health Plans & Memberships', 'arrow keys on the category row');
  await p.keyboard.press('End');
  assert((await state()).tab === 'Waitlist & Availability', 'End key');
  assert(await p.evaluate(() => window.__same === true), 'the page reloaded');
  await p.locator('[data-faq-tab]', { hasText: 'Health Plans' }).click();
  await p.locator('.fq__panel.is-active [data-faq-q]').nth(1).click();
  await p.locator('.fq__panel.is-active .fq__a a').click();
  await p.waitForURL('**/explore-plans**');
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
  // phones: the category row scrolls inside itself, the page never does; long questions wrap
  for (const w of [430, 390, 360]) {
    const m = await ctx({ viewport: { width: w, height: 800 }, hasTouch: true });
    await go(m, '/faq');
    const r = await m.evaluate(() => { const c = document.querySelector('.fq__cats'); return { scrolls: c.scrollWidth > c.clientWidth + 20, over: document.documentElement.scrollWidth - innerWidth, h: Math.min(...[...document.querySelectorAll('.fq__cat')].map((b) => b.getBoundingClientRect().height)) }; });
    assert(r.scrolls && r.over <= 0 && r.h >= 44, `${w}: ${JSON.stringify(r)}`);
    await m.locator('[data-faq-tab]', { hasText: 'Waitlist & Availability' }).click();
    await m.waitForTimeout(400);
    const v = await m.evaluate(() => { const t = document.querySelector('[data-faq-tab][aria-selected="true"]').getBoundingClientRect(); const qs = [...document.querySelectorAll('.fq__panel.is-active .fq__q button')]; return { tabIn: t.left >= 0 && t.right <= innerWidth + 1, wrap: qs.every((b) => b.scrollWidth <= b.clientWidth + 1), ico: qs.every((b) => { const i = b.querySelector('.fq__ico').getBoundingClientRect(); return i.right <= innerWidth - 12 && i.width === 36; }), hit: Math.min(...qs.map((b) => b.getBoundingClientRect().height)), over: document.documentElement.scrollWidth - innerWidth }; });
    assert(v.tabIn && v.wrap && v.ico && v.hit >= 48 && v.over <= 0, `${w}: ${JSON.stringify(v)}`);
    await m.context().close();
  }
  const rm = await ctx({ reducedMotion: 'reduce' });
  await go(rm, '/faq');
  assert(/^0s/.test(await rm.locator('.fq__a').first().evaluate((e) => getComputedStyle(e).transitionDuration)), 'reduced motion: answers still animate');
  await rm.context().close();
});

const PRIVACY_T = ['About this website', 'The waitlist demonstration', 'What this website processes', 'Your health information', 'Development testing', 'Children', 'Before HUMAN launches', 'Get in touch'];
const TERMS_T = ['What this website is', 'Nothing is available to buy', 'The waitlist demonstration', 'Health information on this website', 'Photographs and illustrations', 'Our content', 'Changes', 'Contact us'];
const docState = (p) => p.evaluate(() => {
  const vis = [...document.querySelectorAll('[data-legal-panel]')].filter((e) => !e.hidden && getComputedStyle(e).display !== 'none');
  const panel = vis[0];
  return { shown: vis.map((e) => e.dataset.legalPanel).join(), tab: [...document.querySelectorAll('[data-legal-tab]')].filter((t) => t.getAttribute('aria-selected') === 'true' || t.getAttribute('aria-current') === 'page').map((t) => t.textContent.trim()).join(), heading: panel.querySelector('.lg__heading').textContent.trim(), titles: [...panel.querySelectorAll('.lg__h')].map((h) => h.textContent.replace(/\s+/g, ' ').replace(/[’]/g, "'").trim()), title: document.title, path: location.pathname.replace(/\/$/, '') };
});

await test('LEGAL-01', 'Privacy & Terms: shared introduction, two working tabs, /privacy and /terms each open their own document, Back/Forward and keyboard behave, no reload', async () => {
  const p = await ctx();
  await go(p, '/privacy');
  const t = await pageText(p);
  for (const m of ['HUMAN', 'Privacy & Terms.', 'Understanding how we handle your information and what you can expect when using HUMAN.']) assert(t.includes(m), 'missing ' + m);
  assert((await p.locator('h1').innerText()).trim() === 'Privacy & Terms.' && (await p.locator('h1').count()) === 1, 'page heading');
  let s = await docState(p);
  assert(s.shown === 'privacy' && s.tab === 'Privacy Policy' && s.heading === 'Your privacy matters.' && s.title === 'Privacy Policy | HUMAN', 'privacy route: ' + JSON.stringify(s));
  assert(s.titles.length === 8 && s.titles.join('|') === PRIVACY_T.map((x, i) => `${String(i + 1).padStart(2, '0')} — ${x}`).join('|'), 'privacy sections: ' + s.titles.join('|'));
  assert((await p.locator('[data-legal-tabs]').getAttribute('role')) === 'tablist' && (await p.locator('[data-legal-panel="privacy"]').getAttribute('role')) === 'tabpanel', 'tab semantics');
  await p.evaluate(() => (window.__same = true));
  await p.locator('[data-legal-tab="terms"]').click();
  await p.waitForTimeout(350);
  s = await docState(p);
  assert(s.shown === 'terms' && s.tab === 'Terms of Use' && s.heading === 'Using HUMAN.' && s.path === '/terms' && s.title === 'Terms of Use | HUMAN', 'after tab: ' + JSON.stringify(s));
  assert(s.titles.length === 8 && s.titles.join('|') === TERMS_T.map((x, i) => `${String(i + 1).padStart(2, '0')} — ${x}`).join('|'), 'terms sections: ' + s.titles.join('|'));
  assert(await p.evaluate(() => window.__same === true), 'switching tabs reloaded the page');
  await p.goBack();
  await p.waitForTimeout(300);
  s = await docState(p);
  assert(s.shown === 'privacy' && s.path === '/privacy', 'Back: ' + JSON.stringify(s));
  await p.goForward();
  await p.waitForTimeout(300);
  assert((await docState(p)).shown === 'terms', 'Forward');
  await p.locator('[data-legal-tab="terms"]').focus();
  await p.keyboard.press('ArrowLeft');
  await p.waitForTimeout(300);
  s = await docState(p);
  assert(s.shown === 'privacy' && (await p.evaluate(() => document.activeElement.dataset.legalTab)) === 'privacy', 'arrow key: ' + JSON.stringify(s));
  const ring = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + parseFloat(getComputedStyle(document.activeElement).outlineWidth));
  assert(/solid[2-9]/.test(ring), 'focus ring: ' + ring);
  // returning from another page through a Terms link shows Terms
  await go(p, '/medical-disclaimer');
  await p.locator('.site-footer a[href="/terms"]').click();
  await p.waitForURL('**/terms**');
  await p.waitForLoadState('networkidle');
  s = await docState(p);
  assert(s.shown === 'terms' && s.tab === 'Terms of Use', 'footer Terms link: ' + JSON.stringify(s));
  await p.locator('.lg__sec a[href="/medical-disclaimer"]').click();
  await p.waitForURL('**/medical-disclaimer**');
  await p.goBack();
  await p.waitForLoadState('networkidle');
  assert((await docState(p)).shown === 'terms', 'Back from the disclaimer lands on Terms');
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
  // without scripts each route still shows its own document, and the tabs are plain links
  const n = await ctx({ javaScriptEnabled: false });
  for (const [r, id, label] of [['/privacy', 'privacy', 'Privacy Policy'], ['/terms', 'terms', 'Terms of Use']]) {
    await go(n, r);
    const s2 = await docState(n);
    assert(s2.shown === id && s2.tab === label, `no JS ${r}: ${JSON.stringify(s2)}`);
  }
  await n.locator('[data-legal-tab="privacy"]').click();
  await n.waitForURL('**/privacy**');
  await n.context().close();
  await go((await ctx()), '/waitlist').catch(() => {});
});

await test('LEGAL-02', 'Privacy & Terms interim notices: concise, accurate about the prototype, nothing collapsed, nothing invented, official contact addresses, labelled interim, no promotion', async () => {
  const p = await ctx();
  await go(p, '/privacy');
  const read = (id) => p.evaluate((id) => {
    const panel = document.querySelector(`[data-legal-panel="${id}"]`);
    const was = panel.hidden; panel.hidden = false;
    const t = panel.textContent.replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
    const ps = [...panel.querySelectorAll('.lg__sec p, .lg__intro p')];
    const out = { text: t, lists: [...panel.querySelectorAll('.lg__sec ul')].map((u) => u.children.length), hiddenBits: panel.querySelectorAll('details, [aria-expanded], [hidden]').length, promo: panel.querySelectorAll('.btn, img, picture, video, form, input').length, placeholders: (t.match(/\[[^\]]{3,}\]/g) || []).length,
      mail: [...panel.querySelectorAll('a[href^="mailto:"]')].map((a) => a.getAttribute('href') + '|' + a.textContent.trim()), updated: panel.querySelector('.lg__updated').textContent.replace(/\s+/g, ' ').trim(), words: t.split(' ').length,
      measure: Math.max(...ps.map((e) => e.getBoundingClientRect().width / parseFloat(getComputedStyle(e).fontSize))), size: Math.min(...ps.map((e) => parseFloat(getComputedStyle(e).fontSize))), font: getComputedStyle(ps[2]).fontFamily, hFont: getComputedStyle(panel.querySelector('.lg__heading')).fontFamily + getComputedStyle(panel.querySelector('.lg__heading')).fontStyle,
      toc: [...panel.querySelectorAll('.lg__toc a')].every((a) => panel.querySelector(a.getAttribute('href'))) };
    panel.hidden = was;
    return out;
  }, id);
  const pv = await read('privacy');
  const tm = await read('terms');
  for (const m of [
    'HUMAN is a preventive health platform currently in development.',
    'This website is a prototype.',
    'It does not provide health services, sell memberships or register members.',
    'The waitlist on this website is a demonstration of how registration is intended to work. Please use fictional details.',
    'A gender, including a self-described option (optional).',
    'It is not sent to HUMAN, it is not saved, and it is cleared when you leave or reload the page.',
    'This website does not set cookies, does not use analytics or advertising tools, and does not load content from third-party services.',
    'the service that hosts it may automatically process standard technical information needed to deliver its pages, such as your IP address',
    'If you write to us by email, we receive your email address',
    'The demonstration on this website is not connected to it.',
    'this notice will be replaced by a full Privacy Policy prepared with professional legal advice',
    'It is an interim notice for a prototype website, not a professionally reviewed legal document.',
  ]) assert(pv.text.includes(m), `privacy missing: "${m.slice(0, 50)}"`);
  for (const m of [
    'This website is a prototype that demonstrates the proposed HUMAN experience',
    'No membership can be purchased through this website, and no medical, testing or other health service is currently available.',
    'Their names, features, tests included, pricing and availability may change before launch, and not every plan shown may be offered.',
    'Does not register you or add you to a list.',
    'It is not a substitute for professional medical advice, diagnosis or treatment.',
    'The people shown are not HUMAN members or customers.',
    'They are an interim notice for a prototype website, not a professionally reviewed legal document.',
  ]) assert(tm.text.includes(m), `terms missing: "${m.slice(0, 50)}"`);
  assert(pv.lists.join() === '8' && tm.lists.join() === '4', `lists privacy ${pv.lists}, terms ${tm.lists}`);
  assert(pv.mail.join() === 'mailto:privacy@humanforlife.in|privacy@humanforlife.in' && tm.mail.join() === 'mailto:hello@humanforlife.in|hello@humanforlife.in', `contact: ${pv.mail} / ${tm.mail}`);
  for (const d of [pv, tm]) {
    assert(d.hiddenBits === 0 && d.promo === 0 && d.placeholders === 0, `collapsed ${d.hiddenBits}, promotional ${d.promo}, placeholders ${d.placeholders}`);
    assert(d.updated === 'Last updated: 20 November 2026' && d.words < 650, `date "${d.updated}", ${d.words} words`);
    assert(d.measure <= 42 && d.size >= 17 && /Hanken Grotesk/.test(d.font) && /Instrument Serif.*italic/.test(d.hFont) && d.toc, 'reading layout');
    assert(!/\b(GDPR|HIPAA|DPDP|Digital Personal Data Protection|ISO ?\d|certified|compliant|Pvt|Private Limited|LLP|registered office|grievance officer|governed by|Supabase|encrypt)/i.test(d.text), 'unverified business, security or compliance claim');
    assert(!/\+?\d[\d\s-]{8,}\d/.test(d.text.replace('20 November 2026', '')), 'a phone number appears');
  }
  assert((await p.locator('.inf__draft').innerText()).trim().toLowerCase() === 'interim prototype notice', 'status label');
  assert((await p.locator('meta[name="robots"]').getAttribute('content')).includes('noindex'), 'page is indexable');
  assert((await p.locator('main .btn, main img').count()) === 0, 'promotion or imagery on the legal page');
  for (const w of [1440, 1024, 768, 390, 360]) {
    await p.setViewportSize({ width: w, height: 900 });
    for (const r of ['/privacy', '/terms']) {
      await go(p, r);
      const v = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, clip: [...document.querySelectorAll('main h1, main h2, main h3, main p, main li, main dd, .lgp__tab')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 0.5)).length, tabs: [...document.querySelectorAll('.lgp__tab')].every((t) => { const b = t.getBoundingClientRect(); return b.height >= 44 && b.left >= 0 && b.right <= innerWidth; }) }));
      assert(v.over <= 0 && v.clip === 0 && v.tabs, `${r}@${w}: ${JSON.stringify(v)}`);
    }
  }
  await p.context().close();
});

await test('MD-01', 'Medical Disclaimer interim notice: in development, informational only, no diagnosis or advice, see a professional, emergency information easy to read, website contact only', async () => {
  const p = await ctx();
  const res = await p.goto(BASE + '/medical-disclaimer', { waitUntil: 'networkidle' });
  assert(res.status() === 200, 'status');
  const t = await pageText(p);
  const titles = ['HUMAN is in development', 'This website is not medical advice', 'About blood tests', 'If you are feeling unwell', 'The waitlist and our health plans', 'Questions about this website'];
  const d = await p.evaluate(() => {
    const cs = (e) => getComputedStyle(e);
    const urgent = document.querySelector('.lg__urgent'), st = document.querySelector('.lg__statement'), body = document.querySelector('.lg__sec p');
    return { h1: [...document.querySelectorAll('h1')].map((e) => e.textContent.trim()), heading: document.querySelector('.lg__heading').textContent.trim(), headingFont: cs(document.querySelector('.lg__heading')).fontFamily + cs(document.querySelector('.lg__heading')).fontStyle, eyebrow: document.querySelector('.inf__eyebrow').textContent.trim(),
      titles: [...document.querySelectorAll('.lg__h')].map((h) => h.textContent.replace(/\s+/g, ' ').replace(/[’]/g, "'").trim()), tags: [...new Set([...document.querySelectorAll('.lg__h')].map((h) => h.tagName))].join(),
      allVisible: [...document.querySelectorAll('.lg__sec p')].every((e) => e.getBoundingClientRect().height > 10 && cs(e).visibility === 'visible'), hidden: document.querySelectorAll('main details, main [aria-expanded], main [hidden]').length, promo: document.querySelectorAll('main .btn, main img, main form, main .xpc').length,
      tel: document.querySelector('.lg__urgent a')?.getAttribute('href'), telText: document.querySelector('.lg__urgent a')?.textContent, urgentSize: parseFloat(cs(urgent.querySelector('p')).fontSize), bodySize: parseFloat(cs(body).fontSize), urgentWeight: Number(cs(urgent.querySelector('p')).fontWeight), urgentBg: cs(urgent).backgroundColor,
      statement: [...st.querySelectorAll('span')].map((s) => s.textContent.trim()), stFont: cs(st).fontFamily + cs(st).fontStyle, mail: [...document.querySelectorAll('main a[href^="mailto:"]')].map((a) => a.getAttribute('href')),
      updated: document.querySelector('.lg__updated').textContent.replace(/\s+/g, ' ').trim(), flag: document.querySelector('.inf__draft').textContent.trim(), measure: Math.max(...[...document.querySelectorAll('.lg__sec p')].map((e) => e.getBoundingClientRect().width / parseFloat(cs(e).fontSize))) };
  });
  assert(d.h1.join() === 'Medical Disclaimer' && d.eyebrow === 'HUMAN' && d.heading === 'Understanding your health starts with the right information.' && /Instrument Serif.*italic/.test(d.headingFont), 'headings: ' + JSON.stringify([d.h1, d.heading]));
  assert(d.titles.join('|') === titles.map((x, i) => `${String(i + 1).padStart(2, '0')} — ${x}`).join('|') && d.tags === 'H2', 'sections: ' + d.titles.join('|'));
  assert(d.allVisible && d.hidden === 0 && d.promo === 0, `visible ${d.allVisible}, collapsed ${d.hidden}, promotional ${d.promo}`);
  for (const m of [
    'HUMAN is a preventive health platform currently in development. No health service is operating yet.',
    'Everything on this website is informational and illustrative.',
    'This website does not provide medical diagnosis, treatment or individual medical advice.',
    'Decisions about your health should be made with a qualified medical professional who knows your history and circumstances.',
    'Do not start, stop or change any medication or treatment because of something you read here.',
    'They cannot detect or rule out every condition',
    'If you are experiencing a medical emergency, seek immediate medical assistance.',
    'In India, you can call the national emergency number, 112.',
    'HUMAN is not an emergency medical service.',
    'Using this website does not establish a doctor-patient relationship, provide medical supervision or enrol you in a health service.',
    'For questions about this website, write to hello@humanforlife.in. We cannot give medical advice by email.',
    'not a professionally reviewed medical or legal document',
  ]) assert(t.includes(m), `missing: "${m.slice(0, 50)}"`);
  assert(d.tel === 'tel:112' && d.telText === '112' && d.urgentSize > d.bodySize && d.urgentWeight >= 500 && d.urgentBg === 'rgba(0, 0, 0, 0)', 'emergency information: ' + JSON.stringify([d.tel, d.urgentSize, d.bodySize]));
  assert(d.statement.join('|') === 'Our purpose is not to replace your doctor.|It is to help you better understand your health.' && /Instrument Serif.*italic/.test(d.stFont), 'closing statement');
  assert(d.mail.join() === 'mailto:hello@humanforlife.in' && d.updated === 'Last updated: 20 November 2026' && d.flag.toLowerCase() === 'interim prototype notice', `contact ${d.mail}, date ${d.updated}, flag ${d.flag}`);
  assert(d.measure <= 42 && !/reviewed by (dr|doctor)|medically reviewed|approved by|symptom checker|\[[^\]]{3,}\]/i.test(t), 'line length, invented review claim or placeholder');
  for (const w of [1440, 768, 390, 360]) {
    await p.setViewportSize({ width: w, height: 850 });
    await go(p, '/medical-disclaimer');
    const v = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, clip: [...document.querySelectorAll('main h1, main h2, main p')].filter((e) => e.scrollWidth > e.clientWidth + 1).length }));
    assert(v.over <= 0 && v.clip === 0, `${w}: ${JSON.stringify(v)}`);
  }
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('XP-13', 'Explore Plans: the new HUMAN for Him photograph is on the card and in the overlay, 3:4 and undistorted; nothing else about the page changed', async () => {
  const p = await ctx();
  await go(p, XP);
  await xpReady(p);
  const c = await p.locator('[data-plan-open="him"] img').evaluate((i) => ({ src: i.currentSrc, ratio: i.naturalWidth / i.naturalHeight, ok: i.naturalWidth > 0, box: i.getBoundingClientRect().width / i.getBoundingClientRect().height }));
  assert(c.ok && /human-for-him\./.test(c.src) && Math.abs(c.ratio - 0.75) < 0.005 && Math.abs(c.box - 0.75) < 0.01, 'card: ' + JSON.stringify(c));
  // sunlit living-room scene: clearly greener and darker at the top-left than the old cream studio wall
  const tone = await p.locator('[data-plan-open="him"] img').evaluate((i) => { const cv = document.createElement('canvas'); cv.width = 30; cv.height = 40; const g = cv.getContext('2d'); g.drawImage(i, 0, 0, 30, 40); const d = g.getImageData(1, 1, 5, 6).data; let r = 0, gr = 0; for (let k = 0; k < d.length; k += 4) { r += d[k]; gr += d[k + 1]; } return gr / r; });
  assert(tone > 0.98, `the card still shows the earlier photograph (green/red ${tone.toFixed(2)})`);
  await xoOpen(p, 'him');
  const o = await p.evaluate(() => { const i = document.querySelector('[data-xo-img]'); return { src: i.currentSrc, alt: i.alt, fit: getComputedStyle(i).objectFit }; });
  assert(/human-for-him\./.test(o.src) && /conversation/.test(o.alt) && o.fit === 'cover', 'overlay: ' + JSON.stringify(o));
  assert((await p.locator('.xo__panel:not([hidden]) .xo__plan').allInnerTexts()).join('|') === XP_PLANS.him[1].join('|'), 'plan names changed');
  await xoClose(p);
  assert((await p.locator('.xp-card').count()) === 9 && (await p.locator('h1').innerText()).trim() === 'Our preventive health plans.', 'page changed');
  await p.context().close();
});

// ---------- Through Her Eyes (homepage, between What HUMAN is and Scene 01) ----------
const THE_COPY = {
  eyebrow: 'Our approach to women’s health',
  head: 'Women’s health should never be an afterthought.',
  p1: 'Being a woman comes with its own set of health challenges. And understanding what’s happening inside your body shouldn’t be this difficult.',
  p2: 'Whether it’s irregular periods, hormonal changes, unexplained fatigue, PCOS or navigating menopause, your concerns deserve attention.',
  p3: 'At HUMAN, we’re putting a dedicated focus on women’s health. We’re developing female-specific blood tests, personalised health insights and health plans that take your body’s unique needs into account.',
};
const theNorm = (s) => s.replace(/['‘’]/g, '’').replace(/\s+/g, ' ').trim();
/** scroll so the film is at travel fraction q (0..1), or past it into the editorial rise (q > 1: 1 + share of a stage height) */
const theAt = async (p, q) => {
  await p.evaluate((q) => {
    const film = document.querySelector('[data-the-film]');
    const T = document.querySelector('[data-the-travel]').offsetHeight;
    const H = document.querySelector('[data-the-stage]').offsetHeight;
    const top = film.getBoundingClientRect().top + scrollY;
    scrollTo({ top: top + (q <= 1 ? q * T : T + (q - 1) * H), behavior: 'instant' });
  }, q);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // the film follows the scroll through a short spring: wait until it has settled
  await p.waitForFunction(() => document.querySelector('[data-the]').dataset.theStill !== '0', null, { timeout: 5000 });
};
/** the element the camera moves: the canvas, or the <img> where the canvas is not used */
const THE_CAM = `(() => { const s = document.querySelector('[data-the]'); const c = s.querySelector('[data-the-canvas]'); return c && getComputedStyle(c).display !== 'none' ? c : s.querySelector('[data-the-hero]'); })()`;
const theRead = (p) =>
  p.evaluate(() => {
    const sec = document.querySelector('[data-the]');
    const img = sec.querySelector('[data-the-hero]');
    const c = sec.querySelector('[data-the-canvas]');
    const r = (c && getComputedStyle(c).display !== 'none' ? c : img).getBoundingClientRect();
    const st = sec.querySelector('[data-the-stage]').getBoundingClientRect();
    const op = (el) => Number(getComputedStyle(el).opacity);
    return {
      img: { l: r.left, t: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom },
      stage: { l: st.left, t: st.top, r: st.right, b: st.bottom, w: st.width, h: st.height },
      eye: { x: r.left + 0.465 * r.width, y: r.top + 0.375 * r.height },
      zoom: r.width / 1672,
      heroOp: op(img.parentElement),
      montageOp: op(sec.querySelector('[data-the-montage]')),
      lines: [...sec.querySelectorAll('[data-the-line]')].map((l) => Number(l.style.opacity || getComputedStyle(l).opacity)),
      linesRight: Math.max(0, ...[...sec.querySelectorAll('[data-the-line]')].filter((l) => Number(l.style.opacity) > 0.05).map((l) => { const g = document.createRange(); g.selectNodeContents(l); return g.getBoundingClientRect().right; })),
      panels: [...sec.querySelectorAll('[data-the-panel]')].map((el) => el.style.clipPath),
      para: op(sec.querySelector('[data-the-para]')),
      finalTop: sec.querySelector('#the-message').getBoundingClientRect().top,
      tone: document.querySelector('[data-header]').dataset.tone,
      label: sec.querySelector('[data-the-label]').textContent,
    };
  });

await test('THE-01', 'Through Her Eyes: placed right after "What HUMAN is" and before "Where it starts", approved copy word for word, one heading, five supplied photographs with alt text, duplicates hidden from screen readers, unnumbered like the introduction, production numbering unchanged', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, '/');
  const d = await p.evaluate(() => {
    const sec = document.querySelector('[data-the]');
        const final = sec.querySelector('#the-message');
    const t = (e) => e.textContent.replace(/\s+/g, ' ').trim();
    return {
      // the sections immediately before and after, ignoring the style and script elements between them
      prev: [...document.querySelectorAll('main section[id]')].filter((e) => e.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING && !sec.contains(e) && !e.contains(sec)).at(-1)?.id,
      next: [...document.querySelectorAll('main section[id]')].find((e) => sec.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING && !sec.contains(e))?.id,
      id: sec.id, label: sec.getAttribute('aria-labelledby'),
      h2: [...sec.querySelectorAll('h1, h2, h3, h4, [role=heading]')].map((h) => h.tagName + ':' + t(h)),
      eyebrow: t(final.querySelector('.eyebrow')),
      head: t(final.querySelector('h2')),
      paras: [...final.querySelectorAll('.the__prose p')].map(t),
      imgs: [...sec.querySelectorAll('img')].map((i) => ({ src: i.currentSrc || i.src, alt: i.alt, hidden: !!i.closest('[aria-hidden="true"]') })),
      hiddenDupes: [...sec.querySelectorAll('.the__lead, [data-the-para]')].every((e) => e.getAttribute('aria-hidden') === 'true'),
      visibleText: [...sec.querySelectorAll('h2, p')].filter((e) => !e.closest('[aria-hidden="true"]')).map(t),
      nums: [...document.querySelectorAll('main .eyebrow .num')].filter((n) => !n.closest('[aria-hidden="true"]')).map((n) => n.textContent.trim()),
      briefTitle: t(document.querySelector('#brief-title')), s1Title: t(document.querySelector('#s1-title')), hasNum: !!sec.querySelector('.num'),
    };
  });
  assert(d.prev === 'what-is-human' && d.next === 'scene-01' && d.id === 'through-her-eyes' && d.label === 'the-title', `placement: ${d.prev} → ${d.id} → ${d.next}`);
  assert(/A preventive healthcare company\./.test(d.briefTitle) && /You take care/.test(d.s1Title), 'neighbouring sections changed');
  assert(d.h2.length === 1 && theNorm(d.h2[0]) === 'H2:' + THE_COPY.head, 'headings: ' + d.h2.join(' | '));
  assert(theNorm(d.eyebrow) === THE_COPY.eyebrow && !d.hasNum, 'eyebrow: ' + d.eyebrow);
  assert(theNorm(d.head) === THE_COPY.head, 'headline: ' + d.head);
  assert(d.paras.map(theNorm).join('|') === [THE_COPY.p1, THE_COPY.p2, THE_COPY.p3].join('|'), 'paragraphs: ' + d.paras.join(' | '));
  assert(d.visibleText.map(theNorm).join('|') === [THE_COPY.eyebrow, THE_COPY.head, THE_COPY.p1, THE_COPY.p2, THE_COPY.p3].join('|'), 'text exposed to screen readers: ' + d.visibleText.join(' | '));
  assert(d.hiddenDupes, 'the repeated headline or paragraph is not hidden from screen readers');
  const want = ['01-hero', '02-window', '03-walkway', '04-garden', '05-together'];
  assert(d.imgs.length === 5 && d.imgs.every((im, i) => new RegExp(`through-her-eyes-${want[i]}\\.`).test(im.src)), 'photographs: ' + d.imgs.map((i) => i.src.split('/').pop()).join(', '));
  assert(d.imgs.every((im) => im.alt.length > 30 && !im.hidden), 'alt text missing or images hidden');
  assert(d.nums.join() === '01,02,03,04,06,07,08', 'section numbers (as in production): ' + d.nums.join());
  const body = theNorm(await p.locator('[data-the]').innerText());
  assert(!/\b\d+\s?%|statistic|available now|book now|diagnos|cure|treat|women only|testimonial/i.test(body), 'unapproved claim in the section');
  assert(failed.length === 0 && p.consoleErrors.length === 0, [...failed, ...p.consoleErrors].join(' | '));
  await p.context().close();
});

await test('THE-02', 'Through Her Eyes film at 1440×900: close portrait that never passes 1.3× its pixels, pullback to the right with the headline clear of her eyes, triptych in order, paragraph, editorial page rises, navigation tone follows, reverses exactly', async () => {
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, '/');
  assert((await p.locator('[data-the-stage]').evaluate((e) => getComputedStyle(e).position)) === 'sticky', 'stage is not pinned');
  // warm the section so lazy photographs are in
  for (let q = 0; q <= 1.6; q += 0.2) await theAt(p, q);
  await p.waitForFunction(() => [...document.querySelectorAll('[data-the] img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  await p.waitForFunction(() => document.querySelector('[data-the]').classList.contains('is-ready'), null, { timeout: 15000 });
  await theAt(p, 0);
  let s = await theRead(p);
  assert(s.zoom > 1.2 && s.zoom <= 1.301, `start zoom ${s.zoom.toFixed(3)} (cap 1.3)`);
  assert(Math.abs(s.eye.x - 720) < 140 && Math.abs(s.eye.y - 900 * 0.47) < 80, `eyes not at the centre: ${JSON.stringify(s.eye)}`);
  assert(s.lines.every((o) => o < 0.05) && s.montageOp < 0.01, 'text or triptych visible on the opening frame');
  // sweep: headline never over her eyes, portrait never shows an edge, the image never grows past the cap
  let worst = 1e9;
  for (let q = 0; q <= 0.6; q += 0.02) {
    await theAt(p, q);
    s = await theRead(p);
    assert(s.zoom <= 1.301, `zoom ${s.zoom.toFixed(3)} at q=${q.toFixed(2)}`);
    assert(s.img.r >= s.stage.r - 1 && s.img.t <= s.stage.t + 1 && s.img.b >= s.stage.b - 1, `portrait edge shows at q=${q.toFixed(2)}`);
    if (s.heroOp > 0.3 && s.linesRight > 0) worst = Math.min(worst, s.eye.x - s.linesRight);
  }
  assert(worst > 24, `headline comes within ${Math.round(worst)}px of her eye`);
  await theAt(p, 0.46);
  s = await theRead(p);
  assert(s.lines.every((o) => o > 0.95) && s.eye.x > 1440 * 0.6, `pullback end: lines ${s.lines}, eye at ${Math.round(s.eye.x)}`);
  assert(s.tone === 'dark', 'navigation is not in its dark treatment over the film');
  // triptych
  await theAt(p, 0.6);
  const mid = await theRead(p);
  assert(mid.panels.length === 3 && mid.montageOp > 0.1 && mid.montageOp < 0.95, 'triptych not mid-reveal at q=0.6');
  const open = mid.panels.map((c) => Number((c.match(/inset\(([\d.]+)%/) || [])[1]));
  assert(open[0] < open[1] && open[1] < open[2], `panels do not open left to right: ${open}`);
  const order = await p.evaluate(() => [...document.querySelectorAll('[data-the-panel] img')].map((i) => (i.currentSrc || i.src).match(/through-her-eyes-(\d\d)/)[1]).join());
  assert(order === '02,03,04', 'panel order ' + order);
  await theAt(p, 0.98);
  s = await theRead(p);
  assert(s.montageOp > 0.99 && s.heroOp < 0.01 && s.panels.every((c) => /^inset\(0(\.00)?%( 0(\.00)?%)?\)$/.test(c)) && s.para > 0.99, 'triptych or paragraph not complete: ' + JSON.stringify(s.panels) + ' para ' + s.para);
  assert(s.label === 'Her world', 'label ' + s.label);
  // editorial page rises over the pinned stage and lands with no gap
  await theAt(p, 1.5);
  s = await theRead(p);
  assert(s.finalTop > 300 && s.finalTop < 600 && s.stage.t === 0, `editorial page at ${s.finalTop}, stage at ${s.stage.t}`);
  await theAt(p, 2);
  s = await theRead(p);
  assert(Math.abs(s.finalTop) < 2, 'editorial page did not reach the top: ' + s.finalTop);
  await p.waitForTimeout(1200); // the site's own entrance reveals on the editorial page
  assert((await theRead(p)).tone === 'light', 'navigation is not in its light treatment over the editorial page');
  const fin = await p.evaluate(() => { const f = document.querySelector('#the-message'); const r = f.getBoundingClientRect(); const els = [...f.querySelectorAll('h2, p, img')]; return { inView: els.every((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight + 1 && Number(getComputedStyle(e.closest('[data-reveal]') || e).opacity) > 0.99; }), clipped: els.filter((e) => e.scrollWidth > e.clientWidth + 1).length, h: r.height }; });
  assert(fin.inView && fin.clipped === 0, 'editorial page: content not all visible at 1440×900 ' + JSON.stringify(fin));
  // reversing lands on exactly the same frame
  await theAt(p, 0.3);
  const a = await theRead(p);
  await theAt(p, 0.9); await theAt(p, 0.1); await theAt(p, 0.3);
  const b = await theRead(p);
  assert(JSON.stringify({ ...a, tone: 0 }) === JSON.stringify({ ...b, tone: 0 }), 'the film does not reverse to the same frame');
  // released into the next section
  await p.evaluate(() => document.querySelector('#scene-01').scrollIntoView({ behavior: 'instant' }));
  await p.waitForTimeout(300);
  const rel = await p.evaluate(() => ({ stage: document.querySelector('[data-the-stage]').getBoundingClientRect().bottom, next: document.querySelector('#scene-01').getBoundingClientRect().top }));
  assert(rel.stage <= rel.next + 1, 'the stage did not release: ' + JSON.stringify(rel));
  assert(failed.length === 0 && p.consoleErrors.length === 0, [...failed, ...p.consoleErrors].join(' | '));
  await p.context().close();
});

await test('THE-03', 'Through Her Eyes at 2560×1440, 1920×1200, 1920×1080, 1366×768, 1280×720 and 1024×768: no overflow, headline on the site grid and clear of her eyes, no hard edge of the portrait, closest zoom ≤ 1.3× even on very tall screens, group photograph uncropped, the editorial page complete and readable', async () => {
  for (const [w, h] of [[2560, 1440], [1920, 1200], [1920, 1080], [1366, 768], [1280, 720], [1024, 768]]) {
    const p = await ctx({ viewport: { width: w, height: h } });
    await go(p, '/');
    // the headline column starts where the next section's content starts (the site grid)
    await theAt(p, 0.46);
    const grid = await p.evaluate(() => ({ lead: document.querySelector('[data-the] .the__lead').getBoundingClientRect().left + parseFloat(getComputedStyle(document.querySelector('[data-the] .the__lead')).paddingLeft), next: (() => { const w = document.querySelector('#scene-01 .wrap'); return w.getBoundingClientRect().left + parseFloat(getComputedStyle(w).paddingLeft); })() }));
    assert(Math.abs(grid.lead - grid.next) < 2, `${w}×${h}: headline off the site grid ${JSON.stringify(grid)}`);
    let worst = 1e9;
    for (let q = 0; q <= 0.6; q += 0.03) {
      await theAt(p, q);
      const s = await theRead(p);
      const capped = await p.evaluate(() => document.querySelector('[data-the]').classList.contains('is-capped'));
      // capped (very tall or very large screens): the portrait stays at its sharpness limit and floats in the room, its top
      // and bottom dissolving into it (baked into the picture), so only the right-hand edge must stay off screen
      const edges = capped ? s.img.r >= s.stage.r - 1 : s.img.r >= s.stage.r - 1 && s.img.t <= s.stage.t + 1 && s.img.b >= s.stage.b - 1;
      assert(s.zoom <= 1.301 && edges, `${w}×${h} q=${q.toFixed(2)}: ${JSON.stringify({ z: s.zoom, capped, img: s.img })}`);
      if (s.heroOp > 0.3 && s.linesRight > 0) worst = Math.min(worst, s.eye.x - s.linesRight);
    }
    assert(worst > 24, `${w}×${h}: headline within ${Math.round(worst)}px of her eye`);
    await theAt(p, 2.2);
    await p.waitForTimeout(700);
    const fin = await p.evaluate(() => {
      const f = document.querySelector('#the-message');
      const els = [...f.querySelectorAll('h2, p')];
      return { over: document.documentElement.scrollWidth - innerWidth, clipped: els.filter((e) => e.scrollWidth > e.clientWidth + 1).length, small: Math.min(...[...f.querySelectorAll('.the__prose p')].map((e) => parseFloat(getComputedStyle(e).fontSize))), right: Math.max(...els.map((e) => e.getBoundingClientRect().right)) };
    });
    assert(fin.over <= 0 && fin.clipped === 0 && fin.small >= 16 && fin.right <= w, `${w}×${h} editorial page: ${JSON.stringify(fin)}`);
    const g = await p.evaluate(() => { const f = document.querySelector('.the__group'); const r = f.getBoundingClientRect(); return { a: r.width / r.height, b: r.bottom, vh: innerHeight }; });
    assert(Math.abs(g.a - 1122 / 1402) < 0.02 && g.b <= g.vh + 1, `${w}×${h}: group photograph cropped or too tall ${JSON.stringify(g)}`);
    assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
    await p.context().close();
  }
});

await test('THE-04', 'Through Her Eyes flow layout (phones, portrait tablet, short screen, reduced motion): nothing pinned, nothing scripted, all three parts in order, no overflow, copy complete', async () => {
  for (const [w, h, opts] of [[390, 844, {}], [375, 812, {}], [360, 800, {}], [430, 932, {}], [768, 1024, {}], [1280, 600, {}], [1440, 900, { reducedMotion: 'reduce' }]]) {
    const p = await ctx({ viewport: { width: w, height: h }, ...opts });
    await go(p, '/');
    await p.evaluate(() => document.querySelector('[data-the]').scrollIntoView({ behavior: 'instant' }));
    await p.waitForTimeout(300);
    for (let y = 0; y < 6; y++) { await p.mouse.wheel(0, h * 0.8); await p.waitForTimeout(120); }
    await p.waitForTimeout(500);
    const d = await p.evaluate(() => {
      const sec = document.querySelector('[data-the]');
      const stage = sec.querySelector('[data-the-stage]');
      const hero = sec.querySelector('.the__hero').getBoundingClientRect(), mont = sec.querySelector('[data-the-montage]').getBoundingClientRect(), fin = sec.querySelector('#the-message').getBoundingClientRect();
      const inline = [...sec.querySelectorAll('[style]')].filter((e) => /transform|opacity|clip-path/.test(e.getAttribute('style')) && !e.matches('[data-the-panel] img, .mask, [data-reveal]')).length;
      const els = [...sec.querySelectorAll('#the-message h2, #the-message p, .the__lead .display')];
      return { pos: getComputedStyle(stage).position, travel: getComputedStyle(sec.querySelector('[data-the-travel]')).display, hud: getComputedStyle(sec.querySelector('.the__hud')).display, skipFocusable: sec.querySelector('.the__skip').checkVisibility?.() ?? false, inline, order: hero.top < mont.top && mont.top < fin.top, over: document.documentElement.scrollWidth - innerWidth, clipped: els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className), panels: [...sec.querySelectorAll('[data-the-panel]')].map((e) => Math.round(e.getBoundingClientRect().height)), heroH: Math.round(hero.height) };
    });
    assert(d.pos !== 'sticky' && d.travel === 'none' && d.hud === 'none' && !d.skipFocusable, `${w}×${h}: film parts active ${JSON.stringify(d)}`);
    assert(d.inline === 0, `${w}×${h}: scripted styles present in the flow layout (${d.inline})`);
    assert(d.order && d.over <= 0 && d.clipped.length === 0, `${w}×${h}: ${JSON.stringify(d)}`);
    assert(d.panels.every((x) => x > 150) && d.heroH > 400, `${w}×${h}: photographs too small ${JSON.stringify(d)}`);
    const t = theNorm(await p.locator('#the-message').innerText());
    for (const k of ['p1', 'p2', 'p3']) assert(t.includes(THE_COPY[k]), `${w}×${h}: ${k} missing`);
    assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
    await p.context().close();
  }
});

await test('THE-05', 'Through Her Eyes: keyboard "Skip to the message" lands on the editorial page with focus; resizing between film and flow leaves no stray styles; works without JavaScript', async () => {
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await go(p, '/');
  await theAt(p, 0.2);
  await p.locator('.the__skip').focus();
  const ring = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + parseFloat(getComputedStyle(document.activeElement).outlineWidth));
  assert(/solid[2-9]/.test(ring), 'no focus ring on the skip link: ' + ring);
  await p.keyboard.press('Enter');
  await p.waitForTimeout(900);
  const d = await p.evaluate(() => ({ top: document.querySelector('#the-message').getBoundingClientRect().top, focus: document.activeElement?.id }));
  assert(Math.abs(d.top) < 4 && d.focus === 'the-message', 'skip link: ' + JSON.stringify(d));
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(500);
  const stray = await p.evaluate(() => [...document.querySelectorAll('[data-the] [style]')].filter((e) => /transform|opacity|clip-path|width/.test(e.getAttribute('style')) && !e.matches('[data-the-panel] img, .mask')).length);
  assert(stray === 0, `${stray} scripted styles left after switching to the phone layout`);
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForTimeout(500);
  await theAt(p, 0);
  const back = await p.evaluate((cam) => ({ tf: eval(cam).style.transform, still: document.querySelector('[data-the]').dataset.theStill }), THE_CAM);
  assert((await theRead(p)).zoom > 1.2 && /translate3d/.test(back.tf) && back.still === '1', 'film did not resume after switching back: ' + JSON.stringify(back));
  await p.context().close();
  const n = await ctx({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  await go(n, '/');
  const nd = await n.evaluate(() => { const sec = document.querySelector('[data-the]'); return { pos: getComputedStyle(sec.querySelector('[data-the-stage]').position ? sec.querySelector('[data-the-stage]') : sec).position, text: sec.querySelector('#the-message').innerText, vis: [...sec.querySelectorAll('#the-message h2, #the-message p, img')].every((e) => Number(getComputedStyle(e.closest('[data-reveal]') || e).opacity) > 0.99) }; });
  assert(nd.pos !== 'sticky' && nd.vis && theNorm(nd.text).includes(THE_COPY.p3), 'without JavaScript: ' + JSON.stringify({ pos: nd.pos, vis: nd.vis }));
  await n.context().close();
});

await test('THE-06', 'Through Her Eyes: covered skip link leaves the tab order, progress line fills with the film, reduced motion switched on live falls back to the flow layout, navigation tone is light over the group photograph on a tablet', async () => {
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await go(p, '/');
  await theAt(p, 1);
  const bar = await p.evaluate(() => document.querySelector('[data-the-bar]').style.transform);
  assert(Number((bar.match(/scaleX\(([\d.]+)\)/) || [])[1]) > 0.998, 'progress line not full at the end of the film: ' + bar);
  await theAt(p, 2);
  await p.locator('#the-message').focus();
  await p.keyboard.press('Shift+Tab');
  const back = await p.evaluate(() => ({ inHud: !!document.activeElement?.closest('.the__hud'), inert: document.querySelector('[data-the] .the__hud').inert }));
  assert(!back.inHud && back.inert, 'Shift+Tab reached the hidden skip link: ' + JSON.stringify(back));
  await theAt(p, 0.3);
  assert(!(await p.evaluate(() => document.querySelector('[data-the] .the__hud').inert)), 'skip link not focusable during the film');
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.waitForTimeout(400);
  const rm = await p.evaluate(() => { const sec = document.querySelector('[data-the]'); return { film: sec.classList.contains('is-film'), pos: getComputedStyle(sec.querySelector('[data-the-stage]')).position, mont: Number(getComputedStyle(sec.querySelector('[data-the-montage]')).opacity), hero: Number(getComputedStyle(sec.querySelector('.the__hero')).opacity), travel: getComputedStyle(sec.querySelector('[data-the-travel]')).display }; });
  assert(!rm.film && rm.pos !== 'sticky' && rm.mont > 0.99 && rm.hero > 0.99 && rm.travel === 'none', 'live reduced motion: ' + JSON.stringify(rm));
  await p.context().close();
  for (const [w, h] of [[768, 1024], [390, 844]]) {
    const t = await ctx({ viewport: { width: w, height: h } });
    await go(t, '/');
    await t.evaluate(() => { const f = document.querySelector('.the__group'); scrollTo({ top: f.getBoundingClientRect().top + scrollY - 20, behavior: 'instant' }); });
    await t.waitForTimeout(700);
    const tone = await t.evaluate(() => document.querySelector('[data-header]').dataset.tone);
    assert(tone === 'light', `${w}×${h}: navigation tone over the group photograph is ${tone}`);
    await t.context().close();
  }
});

await test('THE-07', 'Through Her Eyes after "What HUMAN is": nothing overlaps the introduction, its pathway and pause control stay visible and usable, the colour runs on from its black, the portrait is uncovered (never drawn over the introduction), and the editorial page runs on into "Where it starts"', async () => {
  for (const [w, h] of [[1440, 900], [1366, 768], [390, 844], [768, 1024]]) {
    const p = await ctx({ viewport: { width: w, height: h } });
    await go(p, '/');
    // the introduction's foot at the bottom of the screen, then half a screen further
    for (const off of [0.98, 0.55]) {
      await p.evaluate((off) => { const b = document.querySelector('#what-is-human'); scrollTo({ top: b.getBoundingClientRect().bottom + scrollY - innerHeight * off, behavior: 'instant' }); }, off);
      await p.waitForTimeout(400);
      const d = await p.evaluate(() => {
        const brief = document.querySelector('#what-is-human').getBoundingClientRect();
        const the = document.querySelector('#through-her-eyes');
        const tg = document.querySelector('.pathway__toggle');
        const hit = (x, y) => { const e = document.elementFromPoint(x, y); return e ? (e.closest('#what-is-human') ? 'brief' : e.closest('#through-her-eyes') ? 'the' : e.tagName) : null; };
        const tr = tg && tg.offsetParent ? tg.getBoundingClientRect() : null;
        return {
          gap: the.getBoundingClientRect().top - brief.bottom,
          toggle: tr && tr.bottom > 0 && tr.top < innerHeight ? document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2)?.closest('.pathway__toggle') === tg : null,
          above: brief.bottom > 4 && brief.bottom < innerHeight ? [0.05, 0.25, 0.5, 0.75, 0.95].map((f) => hit(innerWidth * f, brief.bottom - 3)).find((x) => x !== 'brief') || 'brief' : 'n/a',
          track: (() => { const t = document.querySelector('[data-pathway]'); if (!t) return 'none'; const r = t.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return 'n/a'; const y = Math.min(innerHeight - 2, Math.max(1, r.top + r.height / 2)); return [0.05, 0.3, 0.5, 0.7, 0.95].map((f) => hit(innerWidth * f, y)).find((x) => x !== 'brief') || 'brief'; })(),
          bg: getComputedStyle(the).backgroundImage,
        };
      });
      assert(Math.abs(d.gap) < 0.5, `${w}×${h}: the section does not start exactly at the introduction's foot (${d.gap}px)`);
      assert(d.toggle !== false, `${w}×${h}: the pathway's pause control is covered`);
      assert(d.above === 'brief' || d.above === 'n/a', `${w}×${h}: something is drawn over the introduction's foot: ${d.above}`);
      assert(d.track === 'brief' || d.track === 'n/a', `${w}×${h}: something is drawn over the pathway: ${d.track}`);
      assert(/^linear-gradient\(rgb\(11, 13, 15\)/.test(d.bg) && d.bg.includes('rgb(27, 9, 8)'), `${w}×${h}: lead-in ${d.bg}`);
    }
    // out: the editorial page and "Where it starts" are on the same paper, with no gap or overlap
    const out = await p.evaluate(() => { const f = document.querySelector('#the-message').getBoundingClientRect(); const n = document.querySelector('#scene-01'); return { gap: n.getBoundingClientRect().top - f.bottom, a: getComputedStyle(document.querySelector('#the-message')).backgroundColor, b: getComputedStyle(n).backgroundColor }; });
    assert(Math.abs(out.gap) < 0.5 && out.a === out.b, `${w}×${h}: exit ${JSON.stringify(out)}`);
    assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
    await p.context().close();
  }
  // the pause control still works where the film begins
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await go(p, '/');
  await p.evaluate(() => { const b = document.querySelector('#what-is-human'); scrollTo({ top: b.getBoundingClientRect().bottom + scrollY - innerHeight, behavior: 'instant' }); });
  await p.waitForTimeout(300);
  await p.locator('.pathway__toggle').click();
  assert((await p.locator('[data-pathway]').getAttribute('data-state')) === 'paused', 'pathway did not pause');
  await p.context().close();
});

await test('THE-08', 'Through Her Eyes camera: decoded and painted before the visitor arrives; one continuous move with no jump or frozen axis at 1903×937, 1920×1080, 1440×900 and 1280×720; never moves on its own after the scroll stops; correct first frame on a deep link; graceful while the portrait is still loading', async () => {
  for (const [w, h] of [[1903, 937], [1920, 1080], [1440, 900], [1280, 720]]) {
    const p = await ctx({ viewport: { width: w, height: h } });
    await go(p, '/');
    // prepared during idle time after load, before the section is reached
    await p.waitForFunction(() => document.querySelector('[data-the]').classList.contains('is-ready'), null, { timeout: 8000 });
    const far = await p.evaluate(() => document.querySelector('[data-the-film]').getBoundingClientRect().top / innerHeight);
    assert(far > 0.9, `${w}×${h}: the portrait was only ready once the section was on screen (${far.toFixed(2)} screens away)`);
    // the eyes' path through the pullback in fine steps: no jumps, each axis moves one way only
    const path = [];
    for (let q = 0; q <= 0.5; q += 0.01) {
      await theAt(p, q);
      path.push(await p.evaluate((cam) => { const c = eval(cam); const r = c.getBoundingClientRect(); return [r.left + 0.52 * r.width, r.top + 0.38 * r.height, r.width]; }, THE_CAM));
    }
    const steps = path.slice(1).map((b, i) => [b[0] - path[i][0], b[1] - path[i][1], b[2] - path[i][2]]);
    const med = steps.map((d) => Math.hypot(d[0], d[1])).sort((a, b) => a - b)[steps.length >> 1];
    const worst = Math.max(...steps.map((d) => Math.hypot(d[0], d[1])));
    assert(worst < Math.max(12, med * 2.6), `${w}×${h}: the camera jumps ${worst.toFixed(1)}px in one step (typical ${med.toFixed(1)}px)`);
    for (const k of [0, 1, 2]) {
      const moving = steps.filter((d) => Math.abs(d[k]) > 0.05);
      assert(moving.every((d) => Math.sign(d[k]) === Math.sign(moving[0][k])), `${w}×${h}: axis ${k} reverses during the pullback`);
      // an axis that moves must keep moving through the body of the pullback (q 0.08–0.38): no part-way freeze
      const total = Math.abs(path.at(-1)[k] - path[0][k]);
      if (total > 20) {
        const body = steps.slice(8, 38).map((d) => Math.abs(d[k]));
        const peak = Math.max(...body);
        assert(body.every((x) => x > 0.1 * peak), `${w}×${h}: axis ${k} stalls part-way (${body.map((x) => x.toFixed(1)).join(' ')})`);
      }
    }
    // one wheel notch from rest: the camera glides there (no big first step, no overshoot), settles quickly, then stays
    await theAt(p, 0.2);
    const glide = await p.evaluate((cam) => new Promise((res) => {
      const c = eval(cam);
      const sc = () => Number((c.style.transform.match(/scale\(([\d.]+)\)/) || [])[1]);
      const s0 = sc(); const xs = []; const t0 = performance.now();
      scrollBy({ top: 100, behavior: 'instant' });
      const tick = () => { xs.push(sc()); performance.now() - t0 < 1100 ? requestAnimationFrame(tick) : res({ s0, xs, t: performance.now() - t0 }); };
      requestAnimationFrame(tick);
    }), THE_CAM);
    const total = Math.abs(glide.xs.at(-1) - glide.s0);
    const first = Math.abs(glide.xs.find((x) => x !== glide.s0) - glide.s0);
    const lastMove = glide.xs.findLastIndex((x, i) => i > 0 && x !== glide.xs[i - 1]);
    const over = glide.xs.some((x) => (x - glide.xs.at(-1)) * (glide.s0 - glide.xs.at(-1)) < -1e-6);
    assert(total > 0 && first < 0.2 * total, `${w}×${h}: the first frame after a notch covers ${(100 * first / total).toFixed(0)}% of it`);
    assert(!over, `${w}×${h}: the camera overshoots after a notch`);
    assert(lastMove < glide.xs.length * 0.6, `${w}×${h}: the camera keeps moving long after the scroll (${lastMove}/${glide.xs.length} frames)`);
    assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
    await p.context().close();
  }
  // the layout is decided while the page is read, before the film's script runs: with that script held back, a deep
  // link's first frame is already the film's opening (stage pinned, no headline flash, portrait requested early)
  const d = await ctx({ viewport: { width: 1440, height: 900 } });
  let release;
  const held = new Promise((r) => (release = r));
  await d.route(/ThroughHerEyes\.astro_astro_type_script/, async (route) => { await held; await route.abort(); });
  await d.goto(BASE + '/#through-her-eyes', { waitUntil: 'commit' });
  await d.waitForSelector('[data-the-film]', { state: 'attached' });
  const first = await d.evaluate(() => new Promise((r) => requestAnimationFrame(() => { const s = document.querySelector('[data-the]'); r({ film: s.classList.contains('is-film'), pos: getComputedStyle(s.querySelector('[data-the-stage]')).position, lines: [...s.querySelectorAll('[data-the-line]')].map((l) => Number(getComputedStyle(l).opacity)), eager: s.querySelector('[data-the-hero]').loading }); })));
  assert(first.film && first.pos === 'sticky' && first.lines.every((o) => o < 0.05) && first.eager === 'eager', 'first frame before the script: ' + JSON.stringify(first));
  // and if that script never arrives, the plain layout returns once the page has loaded (nothing stuck in a dark room)
  release();
  await d.waitForLoadState('load');
  await d.waitForTimeout(300);
  const fallback = await d.evaluate(() => { const s = document.querySelector('[data-the]'); return { film: s.classList.contains('is-film'), pos: getComputedStyle(s.querySelector('[data-the-stage]')).position }; });
  assert(!fallback.film && fallback.pos !== 'sticky', 'film layout stuck without its script: ' + JSON.stringify(fallback));
  await d.context().close();
  // phones never download the portrait early (it stays lazy there)
  const m = await ctx({ viewport: { width: 390, height: 844 } });
  await m.goto(BASE + '/', { waitUntil: 'load' });
  assert((await m.evaluate(() => document.querySelector('[data-the-hero]').loading)) === 'lazy', 'phone layout loads the portrait eagerly');
  await m.context().close();
  // a slow connection: until the portrait is decoded the room is dark (no half-drawn picture), then it fades in
  const s = await ctx({ viewport: { width: 1440, height: 900 } });
  let arrive;
  const late = new Promise((r) => (arrive = r));
  await s.route(/through-her-eyes-01-hero/, async (route) => { await late; await route.continue(); });
  await s.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await s.evaluate(() => { const f = document.querySelector('[data-the-film]'); scrollTo({ top: f.getBoundingClientRect().top + scrollY + 100, behavior: 'instant' }); });
  await s.waitForTimeout(400);
  const before = await s.evaluate(() => ({ ready: document.querySelector('[data-the]').classList.contains('is-ready'), op: Number(getComputedStyle(document.querySelector('[data-the-canvas]')).opacity) }));
  assert(!before.ready && before.op < 0.01, 'portrait shown before it was ready: ' + JSON.stringify(before));
  arrive();
  await s.waitForFunction(() => document.querySelector('[data-the]').classList.contains('is-ready'), null, { timeout: 15000 });
  await s.waitForTimeout(900);
  assert(Number(await s.evaluate(() => getComputedStyle(document.querySelector('[data-the-canvas]')).opacity)) > 0.99, 'portrait did not appear once ready');
  assert(s.consoleErrors.length === 0, s.consoleErrors.join(' | '));
  await s.context().close();
});

// ---------- The Convergence (homepage app showcase) and /app-preview ----------
const CV_CTA = 'Use the HUMAN app prototype yourself';
const PROTO = 'https://autonomous-blue-llmsbapm.edgeone.dev/';
// SHA-256 of every file of the prototype build audited on 2026-12-01 (see APP_PROTOTYPE_URL in src/data/site.ts)
const PROTO_AUDITED = {
  '/': '1d989b1b62828fb5e2c77361da22d66dde1dcbab4ae2a559313ed9fb94ef637f',
  '/app.js': '4c511d35d6e80aeaf3167480a91f0cf8e5da2acd0bcdf2735fa163a8c933897e',
  '/data.js': 'e2aba3ebd62b3419971021b7b5422e6637ec99e5a26ceca634983d31ff11d8f4',
  '/styles.css': 'b50907993f5bbf9ba5179ac7fd51409f136e1a186b2aeff3be04158f72471c09',
  '/fonts.css': 'd805504803bec1624a5a89d937beb67aedfc78c69b9df0ebf77abd1b98bc5053',
  '/assets/today-ananya-lt.webp': '9a1d9edc1cf30539b43e02638f785f6081d0ba1b7f354c1a13df2fe23505cc63',
  '/assets/today-rohan-lt.webp': '2bedb4fd0008396272a61ac4553f720a6bc713d03156f83b3c2305e1d97895bf',
  '/assets/plan-ananya-lt.webp': 'a8dbe187f21cc98f74c8ea93132cb3c241e82d9757d2209b90ea66910c9ea6c0',
  '/assets/plan-rohan-lt.webp': 'f217e5f32d3410339879102662fbb4c0343a23ffa3aba4d784050c92cf364f6c',
};
/** scroll so the showcase is at progress q (0..1) of its travel, then wait for the motion to settle */
const cvAt = async (p, q) => {
  await p.evaluate((q) => { const t = document.querySelector('[data-cv-track]'); const s = document.querySelector('[data-cv-stage]'); scrollTo({ top: t.getBoundingClientRect().top + scrollY + q * (t.offsetHeight - s.clientHeight), behavior: 'instant' }); }, q);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await p.waitForFunction(() => document.querySelector('[data-cv]').dataset.cvStill !== '0', null, { timeout: 5000 });
};
const cvRead = (p) =>
  p.evaluate(() => {
    const sec = document.querySelector('[data-cv]');
    const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    const him = sec.querySelector('[data-cv-phone="him"]'), her = sec.querySelector('[data-cv-phone="her"]'), inv = sec.querySelector('[data-cv-invite]'), cta = sec.querySelector('[data-cv-cta]');
    const stage = sec.querySelector('[data-cv-stage]'), track = sec.querySelector('[data-cv-track]');
    return {
      W: stage.clientWidth, H: stage.clientHeight, PW: him.offsetWidth, PH: him.offsetHeight, travel: track.offsetHeight - stage.clientHeight,
      q: Math.max(0, Math.min(1, -track.getBoundingClientRect().top / Math.max(1, track.offsetHeight - stage.clientHeight))),
      him: him.style.transform, her: her.style.transform, himOp: Number(getComputedStyle(him).opacity), glow: [...sec.querySelectorAll('[data-cv-glow]')].map((g) => Number(getComputedStyle(g).opacity)),
      inv: Number(getComputedStyle(inv).opacity), invPE: getComputedStyle(inv).pointerEvents, cue: Number(getComputedStyle(sec.querySelector('[data-cv-cue]')).opacity), cueShown: getComputedStyle(sec.querySelector('[data-cv-cue]')).display !== 'none',
      bHim: box(him), bHer: box(her), bCta: box(cta), bStage: box(stage), stagePos: getComputedStyle(stage).position, live: sec.classList.contains('is-live'), ready: sec.classList.contains('is-ready'),
      tone: document.querySelector('[data-header]').dataset.tone,
    };
  });
/** the approved reference's pose, straight from its motion script (Convergence_Reference_Motion.js) */
const cvExpect = (q, W, H, PW) => {
  const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const st = (a, b) => sm((q - a) / (b - a));
  const a = st(0, 0.72), s = st(0.12, 0.72), l = st(0.25, 0.78), c = st(0.75, 0.95);
  const sep = PW * 0.12 + (Math.min(PW * 0.5 + Math.max(12, Math.min(32, W * 0.027)), W * 0.25) - PW * 0.12) * s;
  return { sep, lift: (1 - a) * Math.min(58, H * 0.08), tilt: 11 * (1 - s), yaw: 9 * (1 - s), scale: 0.88 + 0.12 * a, op: 0.72 + 0.28 * st(0, 0.2), light: 0.42 + 0.58 * l, cta: c, herDrop: 9 * (1 - a) };
};
const cvNums = (tf) => (tf.match(/-?[\d.]+(?=px|deg|\))/g) || []).map(Number); // x, y, z, yaw, tilt, scale

await test('CV-01', 'App showcase: sits between "A look at what we’re building" and the final invitation; two approved device images, Rohan left and Ananya right, undistorted; the exact call to action and disclosure; nothing else (no headline, extra link or preview control)', async () => {
  const p = await ctx({ reducedMotion: 'reduce' });
  const failed = [];
  p.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await go(p, '/');
  await p.evaluate(() => document.querySelector('[data-cv]').scrollIntoView({ behavior: 'instant' }));
  await p.waitForFunction(() => [...document.querySelectorAll('[data-cv] img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 20000 });
  const d = await p.evaluate(() => {
    const sec = document.querySelector('[data-cv]');
    const secs = [...document.querySelectorAll('main > section, main section[id]')].filter((e) => !e.parentElement.closest('section'));
    const i = secs.indexOf(sec);
    const t = (e) => e.textContent.replace(/\s+/g, ' ').trim();
    const imgs = [...sec.querySelectorAll('img')];
    return {
      prev: secs[i - 1]?.id, next: secs[i + 1]?.id, prevTitle: t(document.querySelector('#app-title')), nextTitle: t(document.querySelector('#join-title')),
      links: [...sec.querySelectorAll('a')].map((a) => [t(a), a.getAttribute('href')]), cta: t(sec.querySelector('[data-cv-cta]')), arrowHidden: sec.querySelector('.cv__arrow').getAttribute('aria-hidden'),
      disclosure: t(sec.querySelector('.cv__disclosure')), other: sec.querySelectorAll('h1, h2, h3, h4, button, input, dialog, [role=slider], video, iframe, canvas').length,
      words: sec.innerText.replace(/\s+/g, ' ').trim(),
      imgs: imgs.map((im) => { const r = im.getBoundingClientRect(); return { src: (im.currentSrc || im.src).split('/').pop(), alt: im.alt, nw: im.naturalWidth, nh: im.naturalHeight, ratio: r.width / r.height, x: r.left + r.width / 2, fit: getComputedStyle(im).objectFit, phone: im.closest('[data-cv-phone]').dataset.cvPhone }; }),
      interactivePhones: [...sec.querySelectorAll('[data-cv-phone], [data-cv-phone] *')].filter((e) => e.matches('a, button, [tabindex], [onclick]')).length,
      label: sec.getAttribute('aria-label'),
    };
  });
  assert(d.prev === 'app' && d.next === 'join' && /A look at what we’re building\./.test(d.prevTitle) && /Be part of what we’re building\./.test(d.nextTitle), `placement: ${d.prev} → showcase → ${d.next}`);
  assert(d.links.length === 1 && d.links[0][1] === '/app-preview' && d.cta === CV_CTA + ' →' && d.arrowHidden === 'true', 'call to action: ' + JSON.stringify(d.links));
  assert(d.disclosure === 'Interactive prototype · Example data only', 'disclosure: ' + d.disclosure);
  assert(d.other === 0 && d.interactivePhones === 0, 'unexpected headings, controls or interactive phones in the showcase');
  assert(d.words === `${CV_CTA} → Interactive prototype · Example data only`, 'unexpected words in the showcase: ' + d.words);
  assert(d.imgs.length === 2 && d.imgs[0].phone === 'him' && d.imgs[1].phone === 'her' && /HUMAN_HIM_device_refined/.test(d.imgs[0].src) && /HUMAN_HER_device_refined/.test(d.imgs[1].src), 'device images: ' + JSON.stringify(d.imgs.map((i) => i.src)));
  assert(d.imgs[0].x < d.imgs[1].x, 'Rohan is not on the left');
  assert(d.imgs.every((i) => i.nw === 810 && i.nh === 1570 && i.fit === 'contain' && Math.abs(i.ratio - 810 / 1570) < 0.004), 'device images resized, cropped or distorted: ' + JSON.stringify(d.imgs));
  assert(/Rohan/.test(d.imgs[0].alt) && /Ananya/.test(d.imgs[1].alt) && d.imgs.every((i) => /example data/i.test(i.alt)) && !!d.label, 'alt text or section label');
  assert(failed.length === 0 && p.consoleErrors.length === 0, [...failed, ...p.consoleErrors].join(' | '));
  await p.context().close();
});

await test('CV-02', 'App showcase motion at 1440×900: the approved pose at every stage (overlap, rise, separation, straightening, light, invitation), pinned stage, link inactive until revealed then opens /app-preview, reverses exactly, header in its dark treatment', async () => {
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await go(p, '/');
  await cvAt(p, 0);
  await p.waitForFunction(() => document.querySelector('[data-cv]').classList.contains('is-ready'), null, { timeout: 20000 });
  let s = await cvRead(p);
  assert(s.live && s.stagePos === 'sticky' && Math.abs(s.travel - 1.6 * s.H) < 2 && Math.abs(s.bStage.t) < 1, `not a pinned 160svh film: ${JSON.stringify({ live: s.live, pos: s.stagePos, travel: s.travel, H: s.H })}`);
  assert(Math.abs(s.PH - Math.min(0.62 * 900, 650, 0.78 * 1440)) < 1 && Math.abs(s.PW / s.PH - 810 / 1570) < 0.002, `device size ${s.PW}×${s.PH}`);
  for (const q of [0, 0.1, 0.2, 0.3, 0.45, 0.6, 0.72, 0.8, 0.85, 0.9, 0.95, 1]) {
    await cvAt(p, q);
    s = await cvRead(p);
    const e = cvExpect(s.q, s.W, s.H, s.PW);
    const h = cvNums(s.him), r = cvNums(s.her);
    const near = (a, b, tol) => Math.abs(a - b) <= tol;
    assert(near(h[0], -e.sep, 0.06) && near(r[0], e.sep, 0.06) && near(h[1], e.lift, 0.06) && near(r[1], e.lift + e.herDrop, 0.06), `q=${q}: position ${s.him} / ${s.her}, expected ±${e.sep.toFixed(2)}, ${e.lift.toFixed(2)}`);
    assert(near(h[3], e.yaw, 0.01) && near(r[3], -e.yaw, 0.01) && near(h[4], -e.tilt, 0.01) && near(r[4], e.tilt, 0.01) && near(h[5], e.scale, 0.001), `q=${q}: angles or scale ${s.him}, expected yaw ${e.yaw.toFixed(3)} tilt ${e.tilt.toFixed(3)} scale ${e.scale.toFixed(4)}`);
    assert(near(s.himOp, e.op, 0.01) && s.glow.every((g) => near(g, e.light, 0.01)) && near(s.inv, e.cta, 0.01), `q=${q}: opacity ${s.himOp}, light ${s.glow}, invitation ${s.inv}; expected ${e.op.toFixed(3)}, ${e.light.toFixed(3)}, ${e.cta.toFixed(3)}`);
    assert((s.invPE === 'none') === e.cta <= 0.65, `q=${q}: link ${s.invPE} at invitation opacity ${e.cta.toFixed(2)}`);
    assert(s.tone === 'dark', `q=${q}: navigation tone ${s.tone}`);
  }
  // start: overlapping, tilted, lower, cue shown; end: apart, straight, in place, cue gone
  await cvAt(p, 0);
  const a = await cvRead(p);
  assert(a.bHim.r > a.bHer.l + 40 && a.cueShown && a.cue > 0.99 && a.inv === 0, 'opening: phones not overlapping, or cue/invitation wrong');
  await cvAt(p, 1);
  const z = await cvRead(p);
  assert(z.bHim.r < z.bHer.l && z.bHim.l < z.bHer.l && Math.abs(z.bHim.t - z.bHer.t) < 0.5 && /rotateY\(0deg\) rotateZ\(0deg\) scale\(1\)/.test(z.him) && z.cue === 0 && z.inv === 1, 'settled: ' + JSON.stringify({ him: z.him, cue: z.cue, inv: z.inv }));
  assert(z.bCta.t > z.bHim.b && z.bCta.b < 900 && Math.abs((z.bCta.l + z.bCta.r) / 2 - 720) < 2, 'invitation not centred below the phones: ' + JSON.stringify(z.bCta));
  // reverses exactly
  await cvAt(p, 0.4);
  const m1 = await cvRead(p);
  await cvAt(p, 0.9); await cvAt(p, 0.05); await cvAt(p, 0.4);
  const m2 = await cvRead(p);
  assert(m1.him === m2.him && m1.her === m2.her && m1.inv === m2.inv && m1.glow.join() === m2.glow.join(), 'the motion does not reverse to the same frame');
  // the link: inactive while hidden, live once revealed
  await cvAt(p, 0.5);
  assert((await p.evaluate(() => { const c = document.querySelector('[data-cv-cta]').getBoundingClientRect(); return document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)?.closest('[data-cv-cta]') ? 'hit' : 'none'; })) === 'none', 'hidden link can be clicked');
  await cvAt(p, 1);
  await mockProto(p);
  await p.locator('[data-cv-cta]').click();
  await p.waitForURL('**/app-preview');
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('CV-03', 'App showcase at 1920×1080, 1440×900, 1366×768, 1280×720, 1024×768, tablet portrait and landscape, 390, 375 and 360 px, and on short and sideways screens: no overflow, the reference’s device size (smaller only where the screen is too short for it), phones apart, inside the stage and below the navigation, invitation and disclosure visible below them, exact wording on one line, scroll cue clear of the phones', async () => {
  for (const [w, h, mobile] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [1024, 768], [820, 1180, 1], [1180, 820, 1], [390, 844, 1], [375, 812, 1], [360, 740, 1], [1024, 600], [375, 553, 1], [360, 560, 1], [844, 390, 1], [667, 375, 1], [740, 360, 1], [800, 300, 1], [640, 280, 1]]) {
    const p = await ctx({ viewport: { width: w, height: h }, isMobile: !!mobile, hasTouch: !!mobile });
    await go(p, '/');
    await cvAt(p, 1);
    const s = await cvRead(p);
    const ref = w <= 760 ? Math.min(0.56 * h, 560, 0.88 * w) : h <= 650 ? 0.54 * h : Math.min(0.62 * h, 650, 0.78 * w);
    const want = Math.max(96, Math.min(ref, h - 184)); // the short-screen guard; inactive at every size the reference was approved at
    assert(h < 500 || want === ref, `${w}×${h}: the guard changed the reference size (${want} vs ${ref})`);
    assert(s.live && Math.abs(s.PH - want) < 1.5 && Math.abs(s.PW / s.PH - 810 / 1570) < Math.max(0.003, 0.6 / s.PH), `${w}×${h}: device ${s.PW.toFixed(1)}×${s.PH.toFixed(1)}, expected height ${want.toFixed(1)}`);
    assert(s.bHim.r <= s.bHer.l + 0.5 && s.bHim.l >= -0.5 && s.bHer.r <= w + 0.5 && s.bHim.t >= 0 && s.bHim.b <= h, `${w}×${h}: phones overlap or leave the stage ${JSON.stringify([s.bHim, s.bHer])}`);
    assert(s.inv === 1 && s.bCta.t >= s.bHim.b && s.bCta.b <= h - 8 && s.bCta.l >= 8 && s.bCta.r <= w - 8, `${w}×${h}: invitation ${JSON.stringify(s.bCta)}`);
    const d = await p.evaluate(() => { const c = document.querySelector('[data-cv-cta]'); const disc = document.querySelector('.cv__disclosure').getBoundingClientRect(); const hd = document.querySelector('.site-header__shell').getBoundingClientRect(); const cs = getComputedStyle(c); return { over: document.documentElement.scrollWidth - innerWidth, oneLine: c.getBoundingClientRect().height < parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + 30, discB: disc.bottom, hb: hd.bottom, text: c.textContent.replace(/\s+/g, ' ').trim() }; });
    assert(d.over <= 0 && d.oneLine && d.discB <= h && d.text === CV_CTA + ' →' && s.bCta.t > d.hb, `${w}×${h}: ${JSON.stringify(d)}`);
    assert(s.bHim.t >= d.hb - 0.5 && s.bHer.t >= d.hb - 0.5, `${w}×${h}: the phones rise under the navigation (${s.bHim.t.toFixed(1)} vs ${d.hb.toFixed(1)})`);
    // the opening frame is whole too, and the cue does not sit on the phones
    await cvAt(p, 0);
    const o = await cvRead(p);
    assert(o.bHim.l >= 0 && o.bHer.r <= w && o.bHim.b <= h + 1 && o.bHer.b <= h + 1, `${w}×${h}: opening pose leaves the stage`);
    const cue = await p.evaluate(() => { const c = document.querySelector('[data-cv-cue]'); const r = c.getBoundingClientRect(); return { shown: getComputedStyle(c).display !== 'none', t: r.top, b: r.bottom }; });
    // (the phones' tilted corners sit off-centre, so their bounding box may reach a few px below where the centred cue starts)
    assert(!cue.shown || (cue.t >= Math.max(o.bHim.b, o.bHer.b) - 12 && cue.b <= h), `${w}×${h}: scroll cue ${JSON.stringify(cue)} over the phones (bottom ${Math.max(o.bHim.b, o.bHer.b).toFixed(1)})`);
    assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
    await p.context().close();
  }
});

await test('CV-04', 'App showcase without motion: reduced motion and no JavaScript show one screen with both phones settled and a working link; reduced motion switched on mid-visit does the same; nothing scripted is left behind', async () => {
  for (const [label, opts] of [['reduced motion', { reducedMotion: 'reduce' }], ['no JavaScript', { javaScriptEnabled: false }]]) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const p = await ctx({ viewport: { width: w, height: h }, ...opts });
      await go(p, '/');
      await p.evaluate(() => document.querySelector('[data-cv]').scrollIntoView());
      await p.waitForTimeout(400);
      const d = await p.evaluate(() => {
        const sec = document.querySelector('[data-cv]'); const stage = sec.querySelector('[data-cv-stage]'); const box = (e) => e.getBoundingClientRect();
        const him = box(sec.querySelector('[data-cv-phone="him"]')), her = box(sec.querySelector('[data-cv-phone="her"]')), cta = sec.querySelector('[data-cv-cta]');
        return { live: sec.classList.contains('is-live'), pos: getComputedStyle(stage).position, trackH: sec.querySelector('[data-cv-track]').offsetHeight, stageH: stage.offsetHeight, vh: innerHeight, apart: him.right <= her.left + 0.5, level: Math.abs(him.top - her.top) < 0.5, tf: getComputedStyle(sec.querySelector('[data-cv-phone="him"]')).transform, inv: Number(getComputedStyle(sec.querySelector('[data-cv-invite]')).opacity), pe: getComputedStyle(sec.querySelector('[data-cv-invite]')).pointerEvents, ctaBelow: box(cta).top >= him.bottom, glow: [...sec.querySelectorAll('[data-cv-glow]')].map((g) => getComputedStyle(g).opacity).join(), cue: getComputedStyle(sec.querySelector('[data-cv-cue]')).display, body: Number(getComputedStyle(sec.querySelector('.cv__phone-body')).opacity), inline: [...sec.querySelectorAll('[style]')].filter((e) => /transform|opacity|pointer-events/.test(e.getAttribute('style'))).length, href: cta.getAttribute('href'), tab: cta.tabIndex };
      });
      assert(!d.live && d.pos !== 'sticky' && d.trackH === d.stageH && Math.abs(d.stageH - d.vh) < 2, `${label} ${w}: not one static screen ${JSON.stringify(d)}`);
      assert(d.apart && d.level && d.inv === 1 && d.pe !== 'none' && d.ctaBelow && d.glow === '1,1' && d.cue === 'none' && d.body === 1 && d.inline === 0, `${label} ${w}: settled composition ${JSON.stringify(d)}`);
      assert(d.href === '/app-preview' && d.tab === 0, `${label} ${w}: link ${d.href}`);
      if (opts.reducedMotion) { await mockProto(p); await p.locator('[data-cv-cta]').click(); await p.waitForURL('**/app-preview'); }
      await p.context().close();
    }
  }
  // switched on while the page is open, part-way through the film
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await go(p, '/');
  await cvAt(p, 0.4);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.waitForTimeout(500);
  const d = await p.evaluate(() => { const sec = document.querySelector('[data-cv]'); return { live: sec.classList.contains('is-live'), pos: getComputedStyle(sec.querySelector('[data-cv-stage]')).position, inline: [...sec.querySelectorAll('[style]')].filter((e) => /transform|opacity|pointer-events/.test(e.getAttribute('style'))).length, inv: Number(getComputedStyle(sec.querySelector('[data-cv-invite]')).opacity) }; });
  assert(!d.live && d.pos !== 'sticky' && d.inline === 0 && d.inv === 1, 'live reduced motion: ' + JSON.stringify(d));
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.waitForTimeout(500);
  assert(await p.evaluate(() => document.querySelector('[data-cv]').classList.contains('is-live')), 'motion did not return when reduced motion was switched off');
  await p.context().close();
});

await test('CV-05', 'App showcase behaviour: device images decoded before the section arrives; keyboard focus reveals the link and keeps it visible; a jump to the end draws the right frame at once; a wheel notch from rest glides without a jump or overshoot; resizing keeps the pose correct', async () => {
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await go(p, '/');
  // approach: two screens away the images are already decoded
  await p.evaluate(() => { const t = document.querySelector('[data-cv-track]'); scrollTo({ top: t.getBoundingClientRect().top + scrollY - 2 * innerHeight, behavior: 'instant' }); });
  await p.waitForFunction(() => document.querySelector('[data-cv]').classList.contains('is-ready'), null, { timeout: 20000 });
  const away = await p.evaluate(() => document.querySelector('[data-cv-track]').getBoundingClientRect().top / innerHeight);
  assert(away > 1.5, `images only ready ${away.toFixed(2)} screens away`);
  // a click or tap that leaves focus on the link changes nothing: no jump, and it still follows the scroll
  await cvAt(p, 1);
  const cb = await p.evaluate(() => { const r = document.querySelector('[data-cv-cta]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.mouse.move(cb[0], cb[1]); await p.mouse.down(); await p.mouse.move(cb[0], 40); await p.mouse.up();
  const ptr = await p.evaluate(() => ({ focused: document.activeElement === document.querySelector('[data-cv-cta]'), url: location.pathname }));
  assert(ptr.url === '/', 'the press navigated');
  await cvAt(p, 0.5);
  let s = await cvRead(p);
  assert(s.inv < 0.01 && s.invPE === 'none' && s.q > 0.45 && s.q < 0.55, `after a pointer press (focused: ${ptr.focused}) the link no longer follows the scroll: ${JSON.stringify({ inv: s.inv, q: s.q })}`);
  await p.evaluate(() => document.activeElement?.blur?.());
  // keyboard: tabbing to the link reveals it
  await cvAt(p, 0.1);
  await p.evaluate(() => { const b = document.createElement('button'); b.id = 'cv-before'; b.textContent = 'before'; b.style.cssText = 'position:fixed;top:120px;left:8px;z-index:99'; document.querySelector('[data-cv]').before(b); b.focus(); });
  await p.keyboard.press('Tab');
  await p.waitForTimeout(300);
  await p.evaluate(() => document.getElementById('cv-before').remove());
  s = await cvRead(p);
  const ring = await p.evaluate(() => { const el = document.querySelector('[data-cv-cta]'); const c = getComputedStyle(el); return document.activeElement === el ? (el.matches(':focus-visible') ? c.outlineStyle + c.outlineWidth : 'focused, no ring') : 'not focused'; });
  assert(s.q > 0.99 && s.inv === 1 && s.invPE !== 'none' && s.bCta.t > 0 && s.bCta.b < 900 && /^solid\s?2px/.test(ring), `keyboard focus did not reveal the link: ${JSON.stringify({ q: s.q, inv: s.inv, ring })}`);
  // scrolled back with focus still on it: it stays visible
  await cvAt(p, 0.5);
  s = await cvRead(p);
  assert(s.inv === 1 && s.invPE !== 'none', 'focused link was hidden when scrolling back');
  await p.evaluate(() => document.activeElement.blur());
  await p.waitForTimeout(200);
  assert((await cvRead(p)).inv < 0.01, 'link stayed visible after focus left');
  // a jump from far away: the first frame shown is already right
  await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await p.waitForTimeout(300);
  // (whatever position the jump lands on, the very next frame must already show the pose for that position)
  const first = await p.evaluate(() => new Promise((res) => { const t = document.querySelector('[data-cv-track]'); const s = document.querySelector('[data-cv-stage]'); scrollTo({ top: t.getBoundingClientRect().top + scrollY + 0.8 * (t.offsetHeight - s.clientHeight), behavior: 'instant' }); requestAnimationFrame(() => requestAnimationFrame(() => res({ him: document.querySelector('[data-cv-phone="him"]').style.transform, inv: Number(document.querySelector('[data-cv-invite]').style.opacity), q: Math.max(0, Math.min(1, -t.getBoundingClientRect().top / (t.offsetHeight - s.clientHeight))), W: s.clientWidth, H: s.clientHeight, PW: document.querySelector('[data-cv-phone="him"]').offsetWidth, onScreen: Math.abs(s.getBoundingClientRect().top) < 1 }))); }));
  const fe = cvExpect(first.q, first.W, first.H, first.PW);
  assert(first.onScreen && first.q > 0.1 && Math.abs(cvNums(first.him)[0] + fe.sep) < 0.06 && Math.abs(cvNums(first.him)[5] - fe.scale) < 0.001 && Math.abs(first.inv - fe.cta) < 0.01, `first frame after a jump (q=${first.q.toFixed(3)}): ${first.him}, invitation ${first.inv}; expected sep ${fe.sep.toFixed(2)}, scale ${fe.scale.toFixed(4)}, invitation ${fe.cta.toFixed(3)}`);
  // one wheel notch from rest
  await cvAt(p, 0.3);
  const glide = await p.evaluate(() => new Promise((res) => {
    const him = document.querySelector('[data-cv-phone="him"]'); const x = () => Number((him.style.transform.match(/translate3d\((-?[\d.]+)px/) || [])[1]);
    const x0 = x(); const xs = []; const t0 = performance.now();
    scrollBy({ top: 100, behavior: 'instant' });
    const tick = () => { xs.push(x()); performance.now() - t0 < 1100 ? requestAnimationFrame(tick) : res({ x0, xs }); };
    requestAnimationFrame(tick);
  }));
  const total = Math.abs(glide.xs.at(-1) - glide.x0);
  const firstStep = Math.abs(glide.xs.find((v) => v !== glide.x0) - glide.x0);
  const overshoot = glide.xs.some((v) => (v - glide.xs.at(-1)) * (glide.x0 - glide.xs.at(-1)) < -1e-6);
  const lastMove = glide.xs.findLastIndex((v, i) => i > 0 && v !== glide.xs[i - 1]);
  assert(total > 1 && firstStep < 0.2 * total && !overshoot && lastMove < glide.xs.length * 0.8, `wheel notch: first step ${(100 * firstStep / total).toFixed(0)}%, overshoot ${overshoot}, settles at frame ${lastMove}/${glide.xs.length}`);
  // resize: the pose is recomputed for the new stage
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.waitForTimeout(500);
  await cvAt(p, 1);
  s = await cvRead(p);
  const e = cvExpect(1, s.W, s.H, s.PW);
  assert(Math.abs(cvNums(s.him)[0] + e.sep) < 0.06 && s.bHim.r <= s.bHer.l + 0.5, 'pose not recomputed after resize: ' + s.him);
  assert(p.consoleErrors.length === 0, p.consoleErrors.join(' | '));
  await p.context().close();
});

await test('NAV-APP', 'Navigation: How it works, Explore Plans, For Her, For Him, HUMAN App, then Join the waitlist, on desktop and in the mobile menu; HUMAN App opens /app-preview and is marked current; About and FAQ leave the navigation only (pages and footer links remain); capsule still fits', async () => {
  const p = await ctx();
  await go(p, '/about');
  const labels = await p.locator('.site-header .nav a').allInnerTexts();
  assert(labels.map((l) => l.replace(/\s*→\s*$/, '').trim()).join('|') === 'How it works|Explore Plans|For Her|For Him|HUMAN App|Join the waitlist', 'desktop nav: ' + labels.join('|'));
  assert(await p.evaluate(() => [...document.querySelectorAll('.site-header .nav a:not(.btn)')].every((a) => a.getClientRects().length === 1)), 'a navigation label wraps onto two lines');
  const hrefs = await p.evaluate(() => [...document.querySelectorAll('.site-header .nav a')].map((a) => a.getAttribute('href')));
  assert(hrefs.join() === '/#scene-06,/explore-plans,/women,/men,/app-preview,/waitlist', 'desktop hrefs: ' + hrefs.join());
  const foot = await p.evaluate(() => [...document.querySelectorAll('.site-footer nav[aria-label="Footer"] a')].map((a) => a.getAttribute('href')));
  assert(foot.join() === '/,/#scene-06,/explore-plans,/women,/men,/about,/faq,/waitlist', 'footer links changed: ' + foot.join());
  for (const r of ['/about', '/faq']) { await go(p, r); assert((await p.locator('h1:visible').count()) === 1 && (await p.title()).length > 8, r + ' no longer loads'); }
  await mockProto(p);
  await p.locator('.site-header .nav a', { hasText: 'HUMAN App' }).click();
  await p.waitForURL('**/app-preview');
  await p.waitForLoadState('load');
  assert((await p.locator('.site-header .nav a[aria-current="page"]').allInnerTexts()).join() === 'HUMAN App', 'HUMAN App not marked current');
  for (const w of [1024, 1100, 1280, 1920]) {
    await p.setViewportSize({ width: w, height: 800 });
    await p.waitForTimeout(120);
    const fit = await p.evaluate(() => { const shell = document.querySelector('.site-header__shell').getBoundingClientRect(); const kids = [...document.querySelectorAll('.site-header__shell > *')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect()); const overlap = kids.some((a, i) => kids.some((b, j) => j > i && a.right > b.left + 1 && b.right > a.left + 1)); const links = [...document.querySelectorAll('.site-header .nav a')].map((e) => e.getBoundingClientRect().height); return { inside: kids.every((k) => k.left >= shell.left - 1 && k.right <= shell.right + 1), overlap, oneLine: links.every((h) => h < 60) }; });
    assert(fit.inside && !fit.overlap && fit.oneLine, `capsule at ${w}: ${JSON.stringify(fit)}`);
  }
  await p.context().close();
  const m = await ctx({ viewport: { width: 390, height: 844 } });
  await mockProto(m);
  await go(m, '/faq');
  await m.locator('[data-menu-open]').click();
  const ml = await m.locator('#mobile-menu nav a').allInnerTexts();
  assert(ml.map((l) => l.replace(/\s*→\s*$/, '').trim()).join('|') === 'How it works|Explore Plans|For Her|For Him|HUMAN App|Join the waitlist', 'mobile menu: ' + ml.join('|'));
  await m.locator('#mobile-menu nav a', { hasText: 'HUMAN App' }).click();
  await m.waitForURL('**/app-preview');
  await m.waitForLoadState('load');
  await m.locator('[data-menu-open]').click();
  assert((await m.locator('#mobile-menu nav a[aria-current="page"]').innerText()) === 'HUMAN App', 'mobile active state');
  await m.context().close();
});

await test('APP-01', '/app-preview: the prototype in a sandboxed frame (scripts and forms only, no same-origin, no powerful features, no referrer); one screen with the navigation, a way back and the example-data disclosure; no footer, no page scroll; the frame cannot move or read the page', async () => {
  for (const [w, h, mobile, fit] of [[1920, 1080, 0, 'fill'], [1440, 900, 0, 'scale'], [1366, 768, 0, 'scale'], [1366, 650, 0, 'column'], [820, 1180, 1, 'fill'], [768, 1024, 1, 'fill'], [1180, 820, 1, 'scale'], [390, 844, 1, 'fill'], [360, 640, 1, 'fill'], [750, 340, 1, 'column'], [683, 325, 0, 'column'], [844, 390, 1, 'column']]) {
    const p = await ctx({ viewport: { width: w, height: h }, isMobile: !!mobile, hasTouch: !!mobile });
    await mockProto(p);
    await go(p, '/app-preview');
    await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'ready', null, { timeout: 15000 });
    const d = await p.evaluate(() => {
      const f = document.querySelector('[data-ap-frame]'); const r = f.getBoundingClientRect(); const st = f.parentElement.getBoundingClientRect(); const hd = document.querySelector('.site-header__shell').getBoundingClientRect();
      return { sandbox: f.getAttribute('sandbox'), ref: f.getAttribute('referrerpolicy'), title: f.title, allow: f.getAttribute('allow'), src: f.getAttribute('src'), cred: f.hasAttribute('credentialless'), med: (() => { const a = document.querySelector('.ap__note a[href="/medical-disclaimer"]'); const r = a?.getBoundingClientRect(); return !!a && r.width > 0 && r.height > 0 && r.right <= innerWidth && /Not medical advice/.test(a.textContent); })(), reloadIn: (() => { const r = document.querySelector('[data-ap-reload]').getBoundingClientRect(); return r.width >= 44 && r.right <= innerWidth + 0.5 && r.left >= 0; })(), reloadName: document.querySelector('[data-ap-reload]').innerText.replace(/[↻\s]+/g, ' ').trim(), claims: (document.body.innerText.match(/10,?000\+|₹\s?\d|Rs\.?\s?\d|testimonial|trusted by|our doctors|our partners|book (a|your) (test|consultation)|limited spots|reserve your (spot|place)\b|now available|live now/i) || [''])[0], h1: [...document.querySelectorAll('h1')].map((x) => x.textContent.trim()), back: document.querySelector('.ap__back').getAttribute('href'), note: document.querySelector('.ap__note').innerText.replace(/\s+/g, ' ').trim(), noteVisible: document.querySelector('.ap__note').getBoundingClientRect().height > 0, footer: !!document.querySelector('.site-footer'), scroll: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight], frame: [r.left, r.top, r.right, r.bottom], stage: [st.left, st.top, st.right, st.bottom], hb: hd.bottom, vw: innerWidth, vh: innerHeight, fit: document.querySelector('[data-ap]').dataset.apFit, inert: f.inert, tone: document.querySelector('[data-header]').dataset.tone, frames: document.querySelectorAll('iframe').length };
    });
    assert(d.sandbox === 'allow-scripts allow-forms' && d.ref === 'no-referrer' && d.title.length > 20 && d.src === PROTO && d.frames === 1 && d.cred, `${w}×${h}: frame attributes ${JSON.stringify({ sandbox: d.sandbox, ref: d.ref, src: d.src, credentialless: d.cred })}`);
    for (const f of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'clipboard-read', 'display-capture', 'fullscreen']) assert(new RegExp(`${f} 'none'`).test(d.allow), `${w}×${h}: ${f} not refused`);
    assert(d.med && d.reloadIn && d.reloadName === 'Reload prototype' && d.claims === '', `${w}×${h}: ${JSON.stringify({ notMedicalAdviceLink: d.med, reloadOnScreen: d.reloadIn, reloadName: d.reloadName, claim: d.claims })}`);
    assert(d.h1.length === 1 && d.back === '/' && (w >= 700 ? /^Interactive prototype · Example data only · Not medical advice$/ : /^Prototype · Example data only · Not medical advice$/).test(d.note) && d.noteVisible && !d.footer, `${w}×${h}: page furniture ${JSON.stringify({ h1: d.h1, back: d.back, note: d.note, footer: d.footer })}`);
    // one screen exactly; only a screen under 420px tall scrolls, by just enough to keep the prototype usable
    const tall = Math.max(d.vh, 420);
    assert(d.scroll[0] <= 0 && d.scroll[1] <= tall - d.vh, `${w}×${h}: the page scrolls ${d.scroll}`);
    assert(d.fit === fit && !d.inert && d.stage[1] >= d.hb && Math.abs(d.stage[3] - tall) < 1 && d.frame[0] >= d.stage[0] - 0.5 && d.frame[2] <= d.stage[2] + 0.5 && d.frame[3] <= d.stage[3] + 0.5 && d.frame[1] >= d.stage[1] - 0.5, `${w}×${h}: fit ${d.fit} (expected ${fit}), frame ${d.frame.map(Math.round)} in ${d.stage.map(Math.round)}`);
    assert(d.tone === 'dark', `${w}×${h}: navigation tone ${d.tone}`);
    // what the prototype is given to lay itself out in: at least its 800px wide layout, or a phone-width column
    const inner = await p.frames().find((x) => x.url().startsWith(PROTO)).evaluate(() => [innerWidth, innerHeight]);
    // in its phone layout the prototype draws itself 390 units wide: it must be left a usable height in those units
    assert(fit === 'scale' ? inner[1] === 800 && inner[0] > 760 : fit === 'column' ? inner[0] <= 420 && inner[0] >= 280 : true, `${w}×${h}: prototype viewport ${inner}`);
    assert(inner[0] > 760 || (inner[1] * 390) / inner[0] >= 400, `${w}×${h}: the prototype's phone layout is left only ${Math.round((inner[1] * 390) / inner[0])} of its units of height`);
    assert(p.consoleWarnings.filter((m) => /feature|Permissions|Policy|sandbox/i.test(m)).length === 0, `${w}×${h}: ` + p.consoleWarnings.join(' | '));
    await p.context().close();
  }
  // isolation: the frame cannot navigate the page, read it, or keep storage
  const p = await ctx({ viewport: { width: 1440, height: 900 } });
  await mockProto(p);
  await go(p, '/app-preview');
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'ready', null, { timeout: 15000 });
  const f = p.frames().find((x) => x.url().startsWith(PROTO));
  const before = p.url();
  const iso = await f.evaluate(() => { const out = {}; try { window.top.location.href = 'https://example.org/'; out.nav = 'attempted'; } catch (e) { out.nav = 'threw'; } try { out.parent = String(window.parent.document.title).length >= 0 ? 'READABLE' : ''; } catch (e) { out.parent = 'blocked'; } try { localStorage.setItem('x', '1'); out.storage = 'available'; } catch (e) { out.storage = 'blocked'; } try { out.cookie = document.cookie === '' ? 'empty' : 'has cookies'; document.cookie = 'a=1'; out.cookie = document.cookie ? 'WRITABLE' : 'blocked'; } catch (e) { out.cookie = 'blocked'; } try { const w = window.open('https://example.org/'); out.popup = w ? 'OPENED' : 'blocked'; } catch (e) { out.popup = 'blocked'; } out.origin = window.origin; return out; });
  await p.waitForTimeout(600);
  assert(p.url() === before && iso.parent === 'blocked' && iso.storage === 'blocked' && iso.cookie === 'blocked' && iso.popup === 'blocked' && iso.origin === 'null', 'frame isolation: ' + JSON.stringify(iso) + ' page now at ' + p.url());
  assert(p.context().pages().length === 1, 'the frame opened a window');
  // only the prototype's own host is contacted, and only with GET
  const ext = p.requests.filter((q) => !q.url.startsWith(BASE) && !q.url.startsWith('data:'));
  assert(ext.length > 0 && ext.every((q) => q.url.startsWith(PROTO) && q.method === 'GET'), 'requests beyond the prototype host: ' + ext.map((q) => q.method + ' ' + q.url).join(', '));
  await p.context().close();
});

await test('APP-02', '/app-preview states: a loading message while the prototype loads; an explained fallback with Try again and Back to home when it is unreachable, incomplete or too slow; Try again recovers; Show it anyway; hidden frame out of the tab order; a message without JavaScript', async () => {
  const state = (p) => p.evaluate(() => ({ s: document.querySelector('[data-ap]').dataset.apState, loading: !document.querySelector('[data-ap-loading]').hidden, trouble: !document.querySelector('[data-ap-trouble]').hidden, inert: document.querySelector('[data-ap-frame]').inert, reload: !document.querySelector('[data-ap-reload]').hidden }));
  // loading
  let p = await ctx();
  await mockProto(p, { delay: 2500 });
  await p.goto(BASE + '/app-preview', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(500);
  let s = await state(p);
  assert(s.s === 'loading' && s.loading && !s.trouble && s.inert && /Loading the interactive prototype/.test(await p.locator('[data-ap-loading]').innerText()), 'loading: ' + JSON.stringify(s));
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'ready', null, { timeout: 15000 });
  s = await state(p);
  assert(!s.loading && !s.trouble && !s.inert && s.reload, 'ready: ' + JSON.stringify(s));
  await p.context().close();
  // unreachable host
  p = await ctx();
  let down = true;
  await mockProto(p);
  await p.route(PROTO + '**', (r) => (down ? r.abort() : r.fallback())); // registered last, so it is asked first
  await p.goto(BASE + '/app-preview', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'trouble', null, { timeout: 15000 });
  s = await state(p);
  const txt = await p.locator('[data-ap-trouble]').innerText();
  assert(s.trouble && !s.loading && s.inert && /isn’t loading right now/.test(txt) && /Try again/.test(txt) && /Back to home/.test(txt) && (await p.locator('[data-ap-trouble] a[href="/"]').count()) === 1, 'unreachable: ' + JSON.stringify(s) + ' ' + txt.slice(0, 80));
  // the hidden frame takes no keyboard focus
  for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); assert(!(await p.evaluate(() => document.activeElement?.tagName === 'IFRAME')), 'the covered frame took focus'); }
  // Try again recovers once the host is back
  down = false;
  await p.locator('[data-ap-retry]').focus();
  await p.keyboard.press('Enter');
  assert(await p.evaluate(() => document.activeElement === document.querySelector('[data-ap-loading]') || document.activeElement?.tagName === 'IFRAME'), 'focus was dropped when Try again hid its own button');
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'ready', null, { timeout: 15000 });
  const after = await p.evaluate(() => ({ focus: document.activeElement?.tagName, said: document.querySelector('[data-ap-live]').textContent }));
  assert(after.focus === 'IFRAME' && /ready/.test(after.said), 'after a successful retry: ' + JSON.stringify(after));
  await p.context().close();
  // the page loads but its picture never answers: not left on "Loading" for ever
  p = await ctx();
  await p.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (fn, ms, ...a) => st(fn, ms === 15000 ? 1200 : ms, ...a); });
  await mockProto(p);
  await p.route(PROTO + 'assets/**', () => {}); // never answered
  await p.goto(BASE + '/app-preview', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'trouble', null, { timeout: 6000 });
  await p.context().close();
  // incomplete deployment (the page loads, its files do not): fallback, then "Show it anyway"
  p = await ctx();
  await mockProto(p);
  await p.route(PROTO + 'assets/**', (r) => r.fulfill({ status: 404, body: 'not found' }));
  await go(p, '/app-preview');
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'trouble', null, { timeout: 15000 });
  await p.locator('[data-ap-anyway]').click();
  s = await state(p);
  assert(s.s === 'ready' && !s.inert, 'show it anyway: ' + JSON.stringify(s));
  await p.context().close();
  // too slow
  p = await ctx();
  await p.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (fn, ms, ...a) => st(fn, ms === 15000 ? 1200 : ms, ...a); });
  await mockProto(p, { delay: 6000 });
  await p.goto(BASE + '/app-preview', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'trouble', null, { timeout: 5000 });
  await p.context().close();
  // no JavaScript
  p = await ctx({ javaScriptEnabled: false });
  await mockProto(p);
  await go(p, '/app-preview');
  const nj = await p.evaluate(() => ({ loading: getComputedStyle(document.querySelector('[data-ap-loading]')).display, msg: document.body.innerText.includes('needs JavaScript'), back: !!document.querySelector('.ap__back[href="/"]'), src: document.querySelector('[data-ap-frame]').getAttribute('src') }));
  assert(nj.loading === 'none' && nj.msg && nj.back && !nj.src, 'without JavaScript: ' + JSON.stringify(nj));
  assert(p.requests.filter((q) => q.url.startsWith(PROTO)).length === 0, 'the prototype host was contacted with scripting off');
  await p.context().close();
});

// The real hosted prototype, inside the real page. Needs network access to the prototype's host, so it only runs when
// asked for: E2E_LIVE_PROTO=1. (APP-01 and APP-02 above use a stand-in and never leave the machine.)
if (process.env.E2E_LIVE_PROTO) await test('APP-LIVE', 'Hosted prototype inside /app-preview: every file loads; both personas; all five tabs each; all eight journeys open; a typed question is answered; nothing is sent anywhere (no request beyond its own files, no POST)', async () => {
  for (const [w, h, mobile] of [[1440, 900, 0], [1366, 650, 0], [820, 1180, 1], [390, 844, 1]]) {
    const p = await ctx({ viewport: { width: w, height: h }, isMobile: !!mobile, hasTouch: !!mobile });
    const bad = [];
    const got = {};
    p.on('response', async (r) => { if (!r.url().startsWith(PROTO)) return; if (r.status() >= 400 && !/favicon/.test(r.url())) bad.push(r.status() + ' ' + r.url()); if (r.status() === 200) { try { got[new URL(r.url()).pathname] = createHash('sha256').update(await r.body()).digest('hex'); } catch {} } });
    await go(p, '/app-preview');
    await p.waitForFunction(() => document.querySelector('[data-ap]').dataset.apState === 'ready', null, { timeout: 40000 });
    const f = p.frames().find((x) => x.url().startsWith(PROTO));
    await f.waitForFunction(() => !!window.HUMAN_APP, null, { timeout: 30000 });
    const st = () => f.evaluate(() => ({ m: window.HUMAN_APP.S.m, tab: window.HUMAN_APP.S.tab, flow: window.HUMAN_APP.S.flow ? window.HUMAN_APP.S.flow.name : null }));
    const wait = (ms) => p.waitForTimeout(ms);
    const side = await f.evaluate(() => getComputedStyle(document.querySelector('.side')).display !== 'none');
    for (const who of ['rohan', 'ananya']) {
      if (side) await f.click(`.who[data-who="${who}"]`);
      else { await f.click('#phone [data-act="demo"]'); await wait(350); await f.click(`#sheetLayer [data-act="member"][data-arg="${who}"]`); }
      await wait(350);
      assert((await st()).m === who && (await f.evaluate((n) => document.querySelector('#phone').innerText.includes(n), who === 'rohan' ? 'Rohan' : 'Ananya')), `${w}×${h}: could not switch to ${who}`);
      for (const t of ['results', 'plan', who === 'ananya' ? 'her' : 'him', 'you', 'today']) {
        await f.evaluate((t) => [...document.querySelectorAll('#phone [data-act="tab"]')].slice(-5).find((e) => e.dataset.arg === t).click(), t);
        await wait(250);
        assert((await st()).tab === t, `${w}×${h}: ${who} tab ${t} did not open`);
      }
    }
    for (const fl of ['join', 'book', 'track', 'kit', 'retest', 'checkin', 'coach', 'urgent']) {
      if (side) await f.click(`.side-flows button[data-arg="${fl}"]`);
      else { await f.click('#phone [data-act="demo"]'); await wait(350); await f.click(`#sheetLayer [data-act="flow"][data-arg="${fl}"]`); }
      await wait(350);
      assert((await st()).flow === fl, `${w}×${h}: journey ${fl} did not open`);
      await f.evaluate(() => document.querySelector('#flowLayer [data-act="closeFlow"]').click());
      await wait(250);
    }
    await f.evaluate(() => window.HUMAN_APP.openFlow('coach'));
    await wait(350);
    await f.locator('#flowLayer [data-compose] input').fill('Is this real advice?');
    await f.locator('#flowLayer [data-compose] input').press('Enter');
    await wait(400);
    assert(await f.evaluate(() => document.querySelector('#flowLayer').innerText.includes('Is this real advice?')), `${w}×${h}: typed question not handled`);
    assert(await f.evaluate(() => [...document.querySelectorAll('#phone *')].some((e) => !e.children.length && /Example data/i.test(e.textContent))), `${w}×${h}: example-data badge missing`);
    const ext = p.requests.filter((q) => !q.url.startsWith(BASE) && !q.url.startsWith('data:'));
    assert(ext.every((q) => q.url.startsWith(PROTO) && q.method === 'GET'), `${w}×${h}: ` + ext.filter((q) => !q.url.startsWith(PROTO) || q.method !== 'GET').map((q) => q.method + ' ' + q.url).join(', '));
    assert(bad.length === 0, `${w}×${h}: ${bad.join(', ')}`);
    // the live files are the build that was audited (2026-12-01): any change to the prototype fails here until re-audited
    for (const [file, sum] of Object.entries(PROTO_AUDITED)) assert(!(file in got) || got[file] === sum, `${w}×${h}: ${file} differs from the audited build (${(got[file] || '').slice(0, 12)}…)`);
    for (const file of ['/', '/app.js', '/data.js', '/styles.css', '/fonts.css']) assert(got[file] === PROTO_AUDITED[file], `${w}×${h}: ${file} not loaded or not the audited build`);
    assert(Object.keys(got).every((f) => f in PROTO_AUDITED), `${w}×${h}: files outside the audited set: ` + Object.keys(got).filter((f) => !(f in PROTO_AUDITED)).join(', '));
    assert((await p.context().cookies()).length === 0, `${w}×${h}: cookies were set: ` + JSON.stringify(await p.context().cookies()));
    await p.context().close();
  }
});

await test('ZOOM', '200% text size at 390px: hero, waitlist and the informational pages grow vertically, no clipping or overflow', async () => {
  const p = await ctx({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  for (const r of ['/', '/waitlist', '/faq', '/about', '/privacy', '/terms', '/medical-disclaimer', '/explore-plans']) {
    await go(p, r);
    await p.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await p.waitForTimeout(150);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(over <= 0, `${r} overflows by ${over}px at 200%`);
  }
  await p.context().close();
});

await browser.close();
const pad = (s, n) => String(s).padEnd(n);
for (const r of results) console.log(`${pad(r.status, 5)} ${pad(r.id, 14)} ${r.name}${r.note ? '\n      ↳ ' + r.note : ''}`);
const failed = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed, ${results.length} total`);
process.exit(failed ? 1 : 0);
