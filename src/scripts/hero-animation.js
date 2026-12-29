// Plays the crew hero animations. See src/components/HeroAnimation.astro.

const INTRO_WAIT = 1500; // ms: give up on the intro if the video isn't here by then

// Safari can't show transparency in WebM, and Chrome can't show it in HEVC (it
// draws a black box). So choose the file by browser, not by "can you play it".
const isApple = navigator.vendor.startsWith('Apple');
const FORMAT = isApple
  ? { ext: 'mov', type: 'video/quicktime', codec: 'hvc1' }
  : { ext: 'webm', type: 'video/webm', codec: 'vp9' };

let current = null; // the one hero allowed to move
let queued = null;  // a hero waiting for the current one to finish

function release(hero) {
  if (current !== hero) return;
  current = null;
  const next = queued;
  queued = null;
  next?.autoplay();
}

function createHero(root) {
  const name = root.dataset.heroAnim;
  const intro = root.dataset.start === 'intro';
  const bubbleAt = Number(root.dataset.bubbleAt);
  const still = root.querySelector('.hero-anim__still');
  const video = root.querySelector('.hero-anim__video');
  const button = root.querySelector('.hero-anim__replay');
  const css = root.classList;
  const armedAt = Number(root.dataset.armedAt) || performance.now();
  let loading = null;
  let abort = null;
  let run = 0; // goes up each time playback starts or is cut short
  let inView = false;
  let autoDone = !css.contains('is-hushed'); // the intro already ran this visit

  // Fetch the whole file first. The host doesn't answer Safari's partial
  // requests, and a complete file can't stall in mid-air.
  function load() {
    if (loading) return loading;
    // The intro's request was already sent by the inline script in the component.
    const early = root.early;
    root.early = null;
    abort = early?.stop || new AbortController();
    loading = (early?.reply || fetch(`/videos/${name}-hero.${FORMAT.ext}`, { signal: abort.signal }))
      .then((r) => { if (!r.ok) throw new Error(`hero video ${r.status}`); return r.arrayBuffer(); })
      .then((data) => { video.src = URL.createObjectURL(new Blob([data], { type: FORMAT.type })); });
    loading.catch(() => { loading = null; });
    return loading;
  }

  // Back to the still picture and its bubble.
  function settle() {
    run++;
    video.pause();
    css.remove('is-empty', 'is-hushed', 'is-live', 'is-done');
    release(hero);
  }

  // Jump to the end pose, because another hero was asked to play.
  function finish() {
    if (!css.contains('is-live')) return settle();
    run++;
    video.pause();
    video.currentTime = video.duration;
    css.remove('is-hushed');
    css.add('is-done');
    release(hero);
  }

  async function play() {
    if (current === hero) return;
    current?.finish();
    current = hero;
    autoDone = true;
    const mine = ++run;
    if (intro) { try { sessionStorage.setItem(`nc-hero-${name}`, '1'); } catch (e) {} }
    css.add('is-hushed');
    css.remove('is-done');
    try {
      await load();
      if (mine !== run) return;
      video.muted = true;
      video.currentTime = 0;
      await video.play();
    } catch (e) {
      if (mine === run) settle();
      return;
    }
    const tick = () => {
      if (mine !== run) return;
      // Wait for a real frame before hiding the still, so nothing blinks.
      if (video.currentTime > 0) { css.add('is-live'); css.remove('is-empty'); }
      if (video.currentTime >= bubbleAt) css.remove('is-hushed');
      requestAnimationFrame(tick);
    };
    tick();
  }

  // Start without being asked: once, on screen, and never over another hero.
  async function autoplay() {
    if (autoDone || !inView) return;
    if (intro) {
      autoDone = true;
      const wait = INTRO_WAIT - (performance.now() - Math.max(armedAt, seenAt));
      const late = new Promise((_, no) => setTimeout(no, Math.max(0, wait)));
      try { await Promise.race([load(), late]); }
      catch (e) { if (current !== hero) { abort?.abort(); settle(); } return; }
    } else {
      try { await load(); } catch (e) { autoDone = true; settle(); return; }
      if (autoDone || !inView) return;
    }
    if (current === hero) return;
    if (current) { autoDone = false; queued = hero; return; }
    play();
  }

  let seenAt = 0;
  const hero = { finish, autoplay };

  video.addEventListener('ended', () => {
    run++;
    css.add('is-live', 'is-done');
    css.remove('is-empty', 'is-hushed');
    release(hero);
  });
  video.addEventListener('error', () => { if (video.src) settle(); });

  button.hidden = false;
  (root.closest('[data-hero-zone]') || button).addEventListener('click', play);

  if (!autoDone) {
    const share = intro ? 0.5 : 0.6;
    const onScreen = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= share;
      if (inView && !seenAt) seenAt = performance.now();
      if (autoDone) onScreen.disconnect();
      else if (inView) autoplay();
    }, { threshold: share });
    onScreen.observe(still);

    if (intro) load().catch(() => {});
    else {
      // Fetch only once the visitor is scrolling and she is close.
      addEventListener('scroll', () => {
        const near = new IntersectionObserver((entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          near.disconnect();
          load().catch(() => {});
        }, { rootMargin: '400px 0px' });
        near.observe(still);
      }, { once: true, passive: true });
    }
  }
}

export function setupHeroes() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canPlay = document.createElement('video').canPlayType(`${FORMAT.type}; codecs="${FORMAT.codec}"`);
  document.querySelectorAll('[data-hero-anim]:not([data-ready])').forEach((root) => {
    root.dataset.ready = '1';
    if (still || !canPlay || !('IntersectionObserver' in window)) root.classList.remove('is-empty', 'is-hushed');
    else createHero(root);
  });
}
