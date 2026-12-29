(() => {
  'use strict';

  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const phoneQuery = window.matchMedia('(max-width: 760px)');

  /* -----------------------------------------------------------------------
     1. Drifting sleeve wall (transform only, compositor, stops off-screen
        and in hidden tabs, still with reduced motion, pause button).
     ----------------------------------------------------------------------- */
  const wall = document.getElementById('wall');
  const wallToggle = document.getElementById('wall-toggle');
  const tracks = Array.from(document.querySelectorAll('.wall-track'));

  if (wall && tracks.length > 0) {
    const PX_PER_SEC = 12;
    let userPaused = false;
    let inView = true;
    let anims = [];

    const shouldRun = () =>
      !reducedQuery.matches && !userPaused && !document.hidden && inView;

    const clearAnims = () => {
      for (const a of anims) a.cancel();
      anims = [];
    };

    const syncPlayback = () => {
      if (reducedQuery.matches) {
        clearAnims();
        applyStatic();
        if (wallToggle) wallToggle.hidden = true;
        return;
      }
      if (wallToggle) wallToggle.hidden = false;
      if (anims.length === 0) {
        startWall();
        return;
      }
      const running = shouldRun();
      for (const a of anims) {
        if (running) a.play();
        else a.pause();
      }
    };

    const applyStatic = () => {
      const horiz = phoneQuery.matches;
      tracks.forEach((track) => {
        const run = track.querySelector('.wall-run');
        if (!run) return;
        const size = horiz ? run.offsetWidth : run.offsetHeight;
        const stagger = Number(track.dataset.stagger || 0);
        const offset = -Math.round(stagger * (size / 5));
        track.style.transform = horiz
          ? `translate3d(${offset}px, 0, 0)`
          : `translate3d(0, ${offset}px, 0)`;
      });
    };

    const startWall = () => {
      clearAnims();
      if (reducedQuery.matches) {
        applyStatic();
        return;
      }
      const horiz = phoneQuery.matches;
      tracks.forEach((track, i) => {
        const run = track.querySelector('.wall-run');
        if (!run) return;
        if (horiz && i === 2) return;
        const bounds = run.getBoundingClientRect();
        const len = horiz ? bounds.width : bounds.height;
        if (len <= 0) return;

        const dir = Number(track.dataset.dir || -1);
        const stagger = Number(track.dataset.stagger || 0);
        const start = dir === 1 ? -len : 0;
        const end = start + dir * len;
        const ms = (len / PX_PER_SEC) * 1000;

        track.style.transform = '';
        const keyframes = horiz
          ? [
              { transform: `translate3d(${start}px, 0, 0)` },
              { transform: `translate3d(${end}px, 0, 0)` },
            ]
          : [
              { transform: `translate3d(0, ${start}px, 0)` },
              { transform: `translate3d(0, ${end}px, 0)` },
            ];

        const anim = track.animate(keyframes, {
          duration: ms,
          iterationStart: dir === 1 ? 1 - stagger / 5 : stagger / 5,
          easing: 'linear',
          iterations: Infinity,
        });
        if (!shouldRun()) anim.pause();
        anims.push(anim);
      });
    };

    if (wallToggle) {
      wallToggle.hidden = reducedQuery.matches;
      wallToggle.addEventListener('click', () => {
        userPaused = !userPaused;
        wallToggle.setAttribute('data-paused', String(userPaused));
        wallToggle.setAttribute(
          'aria-label',
          userPaused ? 'Play wall animation' : 'Pause wall animation',
        );
        syncPlayback();
      });
    }

    const wallObserver = new IntersectionObserver(
      (entries) => {
        inView = entries.some((e) => e.isIntersecting);
        syncPlayback();
      },
      { threshold: 0.01 },
    );
    wallObserver.observe(wall);

    document.addEventListener('visibilitychange', syncPlayback);
    reducedQuery.addEventListener('change', syncPlayback);
    phoneQuery.addEventListener('change', startWall);

    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(startWall, 180);
    });

    startWall();
  }

  // The native range handles keyboard input. The picture also accepts taps and drags.
  const compare = document.getElementById('compare');
  const range = document.getElementById('compare-range');

  if (compare && range) {
    compare.classList.add('is-ready');

    const setPos = (val) => {
      const clamped = Math.max(0, Math.min(100, Number(val)));
      compare.style.setProperty('--pos', `${clamped}%`);
      range.setAttribute('aria-valuetext', `${clamped}% dark, ${100 - clamped}% light`);
      if (String(range.value) !== String(clamped)) {
        range.value = String(clamped);
      }
    };

    range.addEventListener('input', () => setPos(range.value));
    range.addEventListener('change', () => setPos(range.value));

    const moveToPointer = (clientX) => {
      const rect = compare.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setPos(Math.round(pct));
    };

    compare.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      range.focus({ preventScroll: true });
      compare.setPointerCapture(e.pointerId);
    });

    // Commit taps on release so vertical scrolling leaves the divider alone.
    const trackPointer = (e) => {
      if (compare.hasPointerCapture(e.pointerId)) moveToPointer(e.clientX);
    };
    compare.addEventListener('pointermove', trackPointer);
    compare.addEventListener('pointerup', trackPointer);

    setPos(range.value);
  }
})();
