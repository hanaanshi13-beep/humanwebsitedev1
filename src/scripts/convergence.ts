// The Convergence — scroll-driven motion for the HUMAN app showcase (src/components/home/Convergence.astro).
//
// The pose is the approved reference's own (Reference/Convergence_Reference_Motion.js): the same progress windows,
// easing, separation formula, angles and scale. What is different is only how it is driven, using what was learned
// on "Through Her Eyes":
//   - one requestAnimationFrame loop; sizes are measured on resize and orientation change, never while scrolling;
//     the scroll position is read in the scroll event (clean layout) and each frame only writes transform/opacity
//   - progress follows the native scroll through a short critically damped spring (FOLLOW), so a mouse wheel's
//     notches become one continuous move; the page itself is never intercepted, and nothing overshoots
//   - the two device images are fetched and decoded before the section is reached; until then the lit stage shows
//     without them, and they fade in when ready (a failed image leaves the stage and the link working)
//   - off screen it does nothing
// With reduced motion (also when it is switched on while the page is open) the section is static: one screen with
// the settled composition and the link, exactly as the CSS defines it.

/* -------------------------------------------------------------------------------- the approved timeline */

/** Progress windows, as fractions of the scroll travel (the reference's values). */
const T = {
  rise: [0, 0.72], // lift and scale
  part: [0.12, 0.72], // separation and straightening
  light: [0.25, 0.78], // teal and ruby light
  cta: [0.75, 0.95], // the invitation
  shine: [0.89, 1], // its light sweep
  arrive: [0, 0.2], // the phones come up to full opacity
  cue: [0.04, 0.24], // the scroll cue leaves
} as const;
const START = { tilt: 11, yaw: 9, scale: 0.88, overlap: 0.12, opacity: 0.72, light: 0.42, herDrop: 9 };
/** The invitation can be clicked or tapped once it is at least this visible (the reference's threshold). */
const CTA_LIVE = 0.65;
/**
 * How tightly the motion follows the scroll: the natural frequency (rad/s) of a critically damped spring. 18 is the
 * value approved for "Through Her Eyes": it settles within about 0.3 s. 0 follows the scroll exactly.
 */
const FOLLOW = 18;

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const step = (p: number, [a, b]: readonly [number, number] | readonly number[]) => smooth((p - a) / (b - a));

function convergence(sec: HTMLElement) {
  const $ = <E extends Element>(s: string) => sec.querySelector<E>(s)!;
  const track = $<HTMLElement>('[data-cv-track]');
  const stage = $<HTMLElement>('[data-cv-stage]');
  const him = $<HTMLElement>('[data-cv-phone="him"]');
  const her = $<HTMLElement>('[data-cv-phone="her"]');
  const glows = [...sec.querySelectorAll<HTMLElement>('[data-cv-glow]')];
  const invite = $<HTMLElement>('[data-cv-invite]');
  const cta = $<HTMLAnchorElement>('[data-cv-cta]');
  const shine = $<HTMLElement>('[data-cv-shine]');
  const cue = $<HTMLElement>('[data-cv-cue]');
  const images = [...sec.querySelectorAll<HTMLImageElement>('.cv__phone-body img')];

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionAllowed = () => document.documentElement.classList.contains('js-motion') && !reduce.matches;

  /* ---- the device images: decoded before they are needed ---- */

  let preparing: Promise<void> | null = null;
  const prepare = () =>
    (preparing ??= (async () => {
      await Promise.allSettled(
        images.map(async (im) => {
          im.loading = 'eager';
          if (!im.complete) await new Promise<void>((res) => ['load', 'error'].forEach((e) => im.addEventListener(e, () => res(), { once: true })));
          if (im.naturalWidth) await im.decode();
        }),
      );
      // a picture that failed to load hides its whole phone (no broken-image mark, no empty shadow); the stage and
      // the link still work
      images.forEach((im) => im.closest('[data-cv-phone]')!.classList.toggle('is-missing', !im.naturalWidth));
      sec.classList.add('is-ready');
    })());

  /* ---- geometry: measured once per stage size ---- */

  let W = 0; // stage width
  let H = 0; // stage height
  let PW = 0; // phone width
  let travel = 1; // scroll distance of the film

  function measure() {
    W = stage.clientWidth;
    H = stage.clientHeight;
    PW = him.offsetWidth;
    travel = Math.max(1, track.offsetHeight - H);
    snap = true;
  }

  /* ---- one frame ---- */

  let active = false; // live mode is on
  let near = false; // the section is on or near the screen
  let queued = false;
  let q = 0; // rendered progress
  let v = 0;
  let lastT = 0;
  let snap = true;
  let still = '';
  let top = 0; // the track's top on screen, read in the scroll event

  const readTop = () => (top = track.getBoundingClientRect().top);

  function render(p: number) {
    const a = step(p, T.rise);
    const s = step(p, T.part);
    const l = step(p, T.light);
    // a link focused from the keyboard is never hidden: keyboard users always see what they are on. (A link that
    // merely keeps focus after a click or tap follows the scroll like everything else.)
    const held = document.activeElement === cta && cta.matches(':focus-visible');
    const c = held ? 1 : step(p, T.cta);

    // the reference's separation: from a slight overlap to half a phone plus a gap, never past a quarter of the stage
    const from = PW * START.overlap;
    const to = Math.min(PW * 0.5 + Math.max(12, Math.min(32, W * 0.027)), W * 0.25);
    const sep = from + (to - from) * s;
    const lift = (1 - a) * Math.min(58, H * 0.08);
    const tilt = START.tilt * (1 - s);
    const yaw = START.yaw * (1 - s);
    const scale = START.scale + (1 - START.scale) * a;
    const alpha = (START.opacity + (1 - START.opacity) * step(p, T.arrive)).toFixed(3);

    him.style.transform = `translate3d(${(-sep).toFixed(2)}px,${lift.toFixed(2)}px,0) rotateY(${yaw.toFixed(3)}deg) rotateZ(${(-tilt).toFixed(3)}deg) scale(${scale.toFixed(4)})`;
    her.style.transform = `translate3d(${sep.toFixed(2)}px,${(lift + START.herDrop * (1 - a)).toFixed(2)}px,0) rotateY(${(-yaw).toFixed(3)}deg) rotateZ(${tilt.toFixed(3)}deg) scale(${scale.toFixed(4)})`;
    him.style.opacity = her.style.opacity = alpha;

    const light = (START.light + (1 - START.light) * l).toFixed(3);
    glows.forEach((g) => (g.style.opacity = light));

    invite.style.opacity = c.toFixed(3);
    invite.style.transform = `translate(-50%,${((1 - c) * 17).toFixed(2)}px)`;
    invite.style.pointerEvents = c > CTA_LIVE ? 'auto' : 'none';
    shine.style.transform = `translateX(${(-115 + 230 * step(p, T.shine)).toFixed(2)}%)`;
    cue.style.opacity = held ? '0' : (1 - step(p, T.cue)).toFixed(3);
  }

  function frame(now: number, force = false) {
    queued = false;
    if (!active || (!near && !force)) return;
    const target = clamp(-top / travel);
    // a frame that restarts the loop after it went still counts as one ordinary frame, not the whole pause
    const dt = lastT ? Math.min(0.064, Math.max(0, (now - lastT) / 1000)) : 1 / 60;
    lastT = now;
    if (snap || FOLLOW <= 0) {
      q = target;
      v = 0;
      snap = false;
    } else {
      // exact solution of x'' = -w²(x - target) - 2w x' over dt (stable at any frame rate, never overshoots)
      const e = q - target;
      const c = v + FOLLOW * e;
      const d = Math.exp(-FOLLOW * dt);
      q = target + (e + c * dt) * d;
      v = (v - FOLLOW * c * dt) * d;
      if (Math.abs(q - target) < 2e-5 && Math.abs(v) < 2e-4) {
        q = target;
        v = 0;
      }
    }
    render(q);
    const settled = q === target && v === 0;
    const s = settled ? '1' : '0';
    if (s !== still) sec.dataset.cvStill = still = s;
    if (settled) lastT = 0;
    else request();
  }

  function request() {
    if (!queued && active && near) {
      queued = true;
      requestAnimationFrame(frame);
    }
  }

  // draw the current position at once, even while the section is not near (cheap): it is right whenever it shows
  function pose() {
    if (!active) return;
    readTop();
    snap = true;
    frame(performance.now(), true);
  }

  const isNear = () => {
    const r = sec.getBoundingClientRect();
    return r.bottom > -0.5 * innerHeight && r.top < 1.5 * innerHeight;
  };

  // nearness is decided in the scroll event itself, so a jump into the section (scrollbar drag, End, an anchor
  // link) draws the right frame before it is first shown
  function onScroll() {
    if (!active) return;
    if (!isNear()) {
      near = false;
      return;
    }
    if (!near) {
      near = true;
      snap = true;
    }
    readTop();
    request();
  }

  const owned = () => [him, her, ...glows, invite, shine, cue];
  function clear() {
    owned().forEach((el) => {
      el.style.removeProperty('transform');
      el.style.removeProperty('opacity');
      el.style.removeProperty('pointer-events');
    });
  }

  function sync() {
    const on = motionAllowed();
    if (on && !active) {
      active = true;
      sec.classList.add('is-live');
      measure();
      near = isNear();
      pose();
    } else if (!on && active) {
      active = false;
      sec.classList.remove('is-live');
      delete sec.dataset.cvStill;
      still = '';
      clear();
    } else if (on) {
      measure();
      pose();
    } else {
      // never live: clear the layout decided while the page was being read (reduced motion switched on in between)
      sec.classList.remove('is-live');
    }
  }

  // Keyboard: the link is always in the tab order. If focus reaches it before it has been revealed, the page moves
  // to the end of the film so it is on screen; it then stays visible for as long as it has focus.
  // Only keyboard focus does this: a click or tap never moves the page, and neither does the window regaining focus.
  let windowLeft = false;
  cta.addEventListener('focus', () => {
    const returning = windowLeft;
    windowLeft = false;
    if (!active || !cta.matches(':focus-visible')) return;
    readTop();
    if (!returning && clamp(-top / travel) < 0.95) {
      window.scrollTo({ top: window.scrollY + top + travel, behavior: 'instant' as ScrollBehavior });
      near = true;
    }
    pose();
  });
  cta.addEventListener('blur', () => {
    windowLeft = !document.hasFocus();
    pose();
  });
  // returning with Back (the page restored as it was left): redraw for where the page now is
  window.addEventListener('pageshow', (e) => e.persisted && pose());

  // fetch and decode the images well before the section arrives, from either direction (about three screens ahead)
  const ahead = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        ahead.disconnect();
        prepare();
      }
    },
    { rootMargin: '300% 0px 300% 0px' },
  );
  ahead.observe(sec);
  new IntersectionObserver(
    (entries) => {
      const was = near;
      near = entries.some((e) => e.isIntersecting);
      if (near && !was) pose();
      else if (near) request();
    },
    { rootMargin: '50% 0px 50% 0px' },
  ).observe(sec);

  window.addEventListener('scroll', onScroll, { passive: true });
  reduce.addEventListener('change', sync);
  // stage size changes (window resize, rotation, browser zoom) re-measure once, then redraw
  new ResizeObserver(() => sync()).observe(stage);
  sync();
}

const sec = document.querySelector<HTMLElement>('[data-cv]');
if (sec) {
  // tells the page's own safety check (in Convergence.astro) that the motion is being driven
  sec.dataset.cvLive = '';
  convergence(sec);
}

// a module of its own: its names do not share a scope with the other page scripts
export {};
