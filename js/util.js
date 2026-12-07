/* 小工具：DOM/SVG 拼装、数字格式、只在可见时运行的动画循环 */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  function apply(e, attrs, isSvg) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') isSvg ? e.setAttribute('class', v) : (e.className = v);
      else if (k === 'style') e.style.cssText = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
  }
  function kids(e, list) {
    for (const k of list.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  const U = {
    $: (s, r) => (r || document).querySelector(s),
    $$: (s, r) => [...(r || document).querySelectorAll(s)],
    el(tag, attrs, ...ch) { const e = document.createElement(tag); apply(e, attrs, false); kids(e, ch); return e; },
    svg(tag, attrs, ...ch) { const e = document.createElementNS(NS, tag); apply(e, attrs, true); kids(e, ch); return e; },
    fmt: n => Math.round(n).toLocaleString('zh-CN'),
    big(n) {
      if (n >= 1e8) return (n / 1e8).toFixed(n >= 1e9 ? 0 : 1).replace(/\.0$/, '') + ' 亿';
      if (n >= 1e4) return (n / 1e4).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '') + ' 万';
      return String(Math.round(n));
    },
    bytes: b => (b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : Math.round(b / 1024) + ' KB'),
    // 对数滑块：0..1000 ↔ [lo, hi]
    logMap: (v, lo, hi) => Math.round(lo * Math.pow(hi / lo, v / 1000)),
    logInv: (x, lo, hi) => Math.round(1000 * Math.log(x / lo) / Math.log(hi / lo)),
    // 动画循环：fn(dt秒)。配合 onVisible 只在可见时跑
    loop(fn) {
      let raf = 0, last = 0, running = false;
      const tick = t => {
        if (!running) return;
        const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
        last = t; fn(dt);
        raf = requestAnimationFrame(tick);
      };
      return {
        start() { if (running) return; running = true; last = 0; raf = requestAnimationFrame(tick); },
        stop() { running = false; cancelAnimationFrame(raf); },
        get running() { return running; },
      };
    },
    onVisible(el, show, hide) {
      new IntersectionObserver(es => es.forEach(e => (e.isIntersecting ? show() : hide && hide())), { threshold: 0.02 }).observe(el);
    },
    // 沿折线移动一个小圆点，返回 Promise
    fly(svgRoot, pts, opt) {
      const o = Object.assign({ color: '#fb7299', r: 5, speed: 420 }, opt || {});
      const dot = U.svg('circle', { r: o.r, fill: o.color, cx: pts[0][0], cy: pts[0][1] });
      svgRoot.append(dot);
      const segs = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        segs.push([pts[i - 1], pts[i], L]); total += L;
      }
      const dur = Math.max(200, total / o.speed * 1000);
      return new Promise(res => {
        const t0 = performance.now();
        const step = now => {
          let d = Math.min(1, (now - t0) / dur) * total;
          for (const [a, b, L] of segs) {
            if (d <= L || L === 0) { const k = L ? d / L : 1; dot.setAttribute('cx', a[0] + (b[0] - a[0]) * k); dot.setAttribute('cy', a[1] + (b[1] - a[1]) * k); break; }
            d -= L;
          }
          if (now - t0 < dur) requestAnimationFrame(step);
          else { dot.remove(); res(); }
        };
        requestAnimationFrame(step);
      });
    },
    flash(node, ms) { node.classList.add('flash'); setTimeout(() => node.classList.remove('flash'), ms || 500); },
  };
  window.U = U;
})();
