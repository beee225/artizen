/* Artizen loading animation.
   The butterfly from the Artizen logo (public/logo-butterfly.png, cut from the logo itself) flaps in from the corner,
   flutters across the screen and lands exactly where it sits in the logo. The full logo then fades in, the tagline appears,
   the butterfly lifts off again and flies away as the intro opens onto the home screen (automatic; tap/Skip still work).
   Disabled for reduced-motion users (they get the normal tap-to-enter intro). */
(() => {
  const intro = document.getElementById('intro'), btn = document.getElementById('logoBtn'), img = btn && btn.querySelector('.logo-img');
  if (!intro || !img || intro.classList.contains('out') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const SRC = '/logo-butterfly.png';
  // position of the butterfly inside the 900x900 logo image, as % of the image box
  const BOX = { l: 26.667, t: 24.667, w: 23.0 };
  const css = document.createElement('style');
  css.textContent = `#logoBtn .logo-img{animation:none!important;opacity:0;transition:opacity .9s ease}#logoBtn.lit .logo-img{opacity:1}
  #intro .tag{animation-delay:3.7s!important}#intro .hint{animation-delay:4.2s!important}
  .lbf{position:absolute;pointer-events:none;will-change:transform,opacity;z-index:3;filter:drop-shadow(0 6px 9px rgba(110,60,30,.28))}
  .lbf.fix{position:fixed;z-index:260}
  .lbf img{display:block;width:100%;height:auto;transform-origin:95% 50%;animation:lbfFlap .25s ease-in-out 12 alternate both}
  .lbf.loop img{animation-iteration-count:infinite}
  @keyframes lbfFlap{from{transform:scaleX(1) skewY(0)}to{transform:scaleX(.38) skewY(-5deg)}}`;
  document.head.appendChild(css);

  const cr = (a, b, c, d, t) => .5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  const spline = (P, u) => {   // smooth Catmull-Rom path through control points
    const n = P.length - 1, s = Math.min(u * n, n - 1e-6), i = Math.floor(s), t = s - i, g = k => P[Math.max(0, Math.min(n, k))];
    return [cr(g(i - 1)[0], g(i)[0], g(i + 1)[0], g(i + 2)[0], t), cr(g(i - 1)[1], g(i)[1], g(i + 1)[1], g(i + 2)[1], t)];
  };
  // Build WAAPI keyframes (offsets relative to the end position `f`) for a flight along control points P.
  function frames(P, f, o) {
    const N = 90, out = [];
    for (let k = 0; k <= N; k++) {
      const u = k / N, ue = o.ease(u), p = spline(P, ue), q = spline(P, Math.min(1, ue + .012)), p0 = spline(P, Math.max(0, ue - .012));
      const bob = Math.sin(u * 30) * o.bob * (1 - u * o.bobFade);
      let r = Math.atan2(q[1] - p0[1], q[0] - p0[0]) * 180 / Math.PI + 90;   // butterfly's "up" is its head
      r = Math.max(-38, Math.min(38, ((r + 540) % 360) - 180)) * o.tilt(u);
      out.push({ transform: `translate(${(p[0] - f[0]).toFixed(1)}px,${(p[1] - f[1] + bob).toFixed(1)}px) rotate(${r.toFixed(1)}deg) scale(${o.scale(u).toFixed(3)})`, opacity: o.fade(u) });
    }
    return out;
  }
  function sprite(parent, fixed, rect) {
    const el = document.createElement('div'); el.className = 'lbf' + (fixed ? ' fix' : '');
    if (fixed) Object.assign(el.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px' });
    else Object.assign(el.style, { left: BOX.l + '%', top: BOX.t + '%', width: BOX.w + '%' });
    el.innerHTML = `<img src="${SRC}" alt="" draggable="false">`; parent.appendChild(el); return el;
  }

  const W = innerWidth, H = innerHeight;
  const fly = sprite(btn, false);
  const r0 = fly.getBoundingClientRect(), F = [r0.left + r0.width / 2, r0.top + r0.height / 2];
  const path = [[-.12 * W, .86 * H], [.16 * W, .62 * H], [.3 * W, .24 * H], [.64 * W, .3 * H], [.7 * W, .62 * H], [.42 * W, .72 * H], [.3 * W, .45 * H], F];
  const flight = fly.animate(frames(path, F, {
    ease: u => 1 - Math.pow(1 - u, 1.8), bob: 10, bobFade: 1, tilt: u => 1 - Math.pow(u, 3), scale: u => .45 + .55 * (1 - Math.pow(1 - u, 2)), fade: u => Math.min(1, u * 14)
  }), { duration: 3000, easing: 'linear', fill: 'forwards' });

  let landed = false, tookOff = false, liftTimer;
  flight.onfinish = () => {
    landed = true; btn.classList.add('lit');                    // the real logo (same pixels) fades in under the butterfly
    fly.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, fill: 'forwards' }).onfinish = () => fly.remove();
  };
  function takeoff() {          // butterfly lifts off the logo and flies to the dashboard (top-right), over the opening intro
    if (tookOff) return; tookOff = true; clearTimeout(liftTimer);
    if (!landed) { flight.cancel(); fly.remove(); btn.classList.add('lit'); }
    const ir = img.getBoundingClientRect(), rect = { left: ir.left + ir.width * BOX.l / 100, top: ir.top + ir.height * BOX.t / 100, width: ir.width * BOX.w / 100 };
    const el = sprite(document.body, true, rect); el.classList.add('loop');
    const f = [rect.left + rect.width / 2, rect.top + rect.width * 1.21 / 2];
    const P = [f, [f[0] + 30, f[1] - 70], [f[0] + .12 * W, f[1] - .28 * H], [.7 * W, .2 * H], [1.15 * W, -.12 * H]];
    el.animate(frames(P, f, { ease: u => u * u * (3 - 2 * u), bob: 8, bobFade: .6, tilt: () => .7, scale: u => 1 - .35 * u, fade: u => Math.min(1, u * 16) }),
      { duration: 2300, easing: 'linear', fill: 'forwards' }).onfinish = () => el.remove();
  }
  // automatic timeline: land 3.0s -> logo + tagline -> lift off 6.0s -> intro opens 6.25s
  liftTimer = setTimeout(takeoff, 6000);
  setTimeout(() => { if (!intro.classList.contains('out')) document.getElementById('skip').click(); }, 6250);   // opens the home screen (a manual tap earlier simply wins)
  new MutationObserver(() => { if (intro.classList.contains('out')) takeoff(); }).observe(intro, { attributes: true, attributeFilter: ['class'] });   // manual tap/skip
})();
