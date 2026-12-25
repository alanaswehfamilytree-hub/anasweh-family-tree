// The moving sunset sky: stars, lit windows and rising sparks. It stops while the tab is hidden.

export function startSky(canvas, drift) {
  const c = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const make = (count, build) => Array.from({ length: count }, build);
  const stars = make(70, () => ({ x: random(), y: random() * 0.42, r: 1.5 + random() * 5, p: random() * 6 }));
  const lamps = make(60, () => ({ x: random(), y: 0.66 + random() * 0.34, p: random() * 20 }));
  const sparks = make(22, () => ({ x: random(), y: random(), v: 0.012 + random() * 0.022, p: random() * 6 }));
  let w = 1;
  let h = 1;
  let frame = 0;
  let last = 0;

  const star = (x, y, r, turn) => {
    c.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = turn + (i * Math.PI) / 4;
      const q = i % 2 ? r * 0.4 : r;
      c.lineTo(x + q * Math.cos(a), y + q * Math.sin(a));
    }
    c.fill();
  };
  const draw = (t) => {
    c.clearRect(0, 0, w, h);
    const shift = drift();
    c.fillStyle = '#ffe9c9';
    for (const s of stars) {
      c.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(t * 0.45 + s.p));
      star((((s.x * w + shift) % w) + w) % w, s.y * h, s.r, t * 0.05 + s.p);
    }
    c.fillStyle = '#ffd27a';
    for (const l of lamps) {
      c.globalAlpha = Math.max(0, 0.5 + 0.5 * Math.sin(t * 0.3 + l.p));
      c.fillRect(l.x * w, l.y * h, 3.5, 5);
    }
    c.fillStyle = '#ffc46b';
    for (const s of sparks) {
      const y = 1 - ((s.y + t * s.v) % 1);
      c.globalAlpha = Math.sin(y * Math.PI) * 0.75;
      star(s.x * w + Math.sin(t * 0.4 + s.p) * 22, y * h, 4.5, t * 0.5 + s.p);
    }
    c.globalAlpha = 1;
  };
  const tick = (now) => {
    frame = requestAnimationFrame(tick);
    // Thirty drawings a second are enough for slow stars and save battery.
    if (now - last < 30) return;
    last = now;
    draw(now / 1000);
  };
  const update = () => {
    cancelAnimationFrame(frame);
    document.documentElement.classList.toggle('asleep', document.hidden);
    // Hidden by the phone list, the canvas has no size and needs no drawing.
    if (document.hidden || !w) return;
    if (calm.matches) draw(3);
    else frame = requestAnimationFrame(tick);
  };
  new ResizeObserver(() => {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    const density = Math.min(2, devicePixelRatio);
    canvas.width = w * density;
    canvas.height = h * density;
    c.setTransform(density, 0, 0, density, 0, 0);
    update();
  }).observe(canvas);
  document.addEventListener('visibilitychange', update);
  calm.addEventListener('change', update);
}
