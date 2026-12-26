// Foreground world drawn over the ray-traced black hole:
// pyramids, dunes and sandstorm.
(() => {
  const cv = document.getElementById('fg');
  const g = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;
  let W = 0, H = 0, t = 8, last = 0, mx = 0, my = 0;

  const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const poly = (pts, fill) => {
    g.beginPath();
    pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
  };
  const grad = (x0, y0, x1, y1, stops) => {
    const l = g.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(([o, c]) => l.addColorStop(o, c));
    return l;
  };

  function resize() {
    const d = Math.min(devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight;
    cv.width = W * d; cv.height = H * d;
    g.setTransform(d, 0, 0, d, 0, 0);
  }

  function pyramid(x, base, w, h, haze) {
    const apex = [x, base - h], l = [x - w / 2, base], r = [x + w / 2, base], ridge = [x + w * .12, base + h * .05];
    poly([apex, l, ridge], grad(x - w / 2, base - h, x, base, [[0, `hsl(32,${55 - haze * 25}%,${26 - haze * 10}%)`], [1, '#0a0503']]));
    poly([apex, ridge, r], grad(x, base - h, x + w / 2, base, [[0, '#1b0d05'], [1, '#030201']]));
    g.save();
    poly([apex, l, ridge, r]); g.clip();
    const courses = Math.round(h / 7);
    for (let i = 1; i < courses; i++) {
      const y = base - h + (i * h) / courses;
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x - w, y); g.lineTo(x + w, y + h * .012); g.stroke();
      for (let k = 0; k < 14; k++) {
        const bx = x - w / 2 + rnd(i, k) * w;
        g.fillStyle = rnd(k, i) > .5 ? 'rgba(255,170,80,.07)' : 'rgba(0,0,0,.3)';
        g.fillRect(bx, y - h / courses, 3 + rnd(i + k, 5) * 12, h / courses);
      }
    }
    g.restore();
    g.strokeStyle = 'rgba(255,188,100,.85)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(l[0], l[1]); g.lineTo(apex[0], apex[1]); g.lineTo(ridge[0], ridge[1]); g.stroke();
    const glow = g.createRadialGradient(x, base - h, 0, x, base - h, 26);
    glow.addColorStop(0, 'rgba(255,240,200,.9)'); glow.addColorStop(1, 'rgba(255,140,30,0)');
    g.fillStyle = glow; g.fillRect(x - 26, base - h - 26, 52, 52);
  }

  function dune(y, amp, seed, top, bottom) {
    const pts = [[0, H]];
    for (let x = 0; x <= W + 20; x += 20) {
      pts.push([x, y + Math.sin(x * .004 + seed) * amp + Math.sin(x * .011 + seed * 3) * amp * .35]);
    }
    pts.push([W, H]);
    poly(pts, grad(0, y - amp, 0, H, [[0, top], [1, bottom]]));
    g.strokeStyle = 'rgba(255,160,70,.35)'; g.lineWidth = 1.2;
    g.beginPath(); pts.slice(1, -1).forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
  }

  function sand() {
    for (let i = 0; i < 260; i++) {
      const depth = rnd(i, 7);
      const x = ((rnd(i, 1) * W + t * (30 + depth * 140)) % (W + 40)) - 20;
      const y = H - Math.pow(rnd(i, 2), 2) * H * .55 + Math.sin(t * 1.5 + i) * 6;
      g.fillStyle = `rgba(255,${150 + depth * 80},${60 + depth * 60},${.12 + depth * .45})`;
      g.fillRect(x, y, 1 + depth * 5, .7 + depth * 1.2);
    }
  }

  function draw() {
    g.clearRect(0, 0, W, H);
    const max = document.documentElement.scrollHeight - innerHeight;
    const depth = max > 0 ? Math.min(scrollY / max, 1) : 0;
    const hero = Math.max(0, 1 - scrollY / (H * .7));
    const unit = Math.min(W, H);
    const px = still ? 0 : mx, py = still ? 0 : my;
    cv.style.opacity = .35 + .65 * hero;
    const base = H * .86 + depth * H * .1;
    pyramid(W * .5 - unit * .62 - px * 8, base - 6, unit * .34, unit * .19, .8);
    pyramid(W * .5 + unit * .66 - px * 8, base - 2, unit * .3, unit * .17, .8);
    dune(base, 10, 1.3, '#3a1c08', '#070301');
    pyramid(W * .12 - px * 22, H * .97 - py * 6, unit * .62, unit * .38, 0);
    pyramid(W * .9 - px * 22, H * .99 - py * 6, unit * .5, unit * .3, .2);
    dune(H * .93, 16, 4.1, '#241004', '#000');

    sand();
  }

  function frame(ms) {
    requestAnimationFrame(frame);
    const dt = Math.min((ms - last) / 1000, .05);
    last = ms;
    const paused = document.getElementById('mot').textContent === 'PLAY';
    if (!paused) t += dt;
    draw();
  }

  addEventListener('resize', resize);
  addEventListener('pointermove', e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });
  resize();
  requestAnimationFrame(frame);
})();
