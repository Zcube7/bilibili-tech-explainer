/* 第 1 章：视频播放 —— 编码对比、DASH 分段下载模拟、秒开四阶段 */
(function () {
  'use strict';
  const { el } = U;
  const M = BiliModel;

  /* ---------- 编码柱状图（实测数据） ---------- */
  (function codec() {
    const box = U.$('#codec-chart');
    const colors = { AVC: '#9aa5b1', HEVC: '#23ade5', AV1: '#fb7299' };
    const names = { AVC: 'AVC（H.264）', HEVC: 'HEVC（H.265）', AV1: 'AV1' };
    const bars = [];
    for (const res of ['480P', '360P']) {
      box.append(el('div', { class: 'grp' }, res));
      const d = M.CODEC_KBPS[res];
      for (const c of ['AVC', 'HEVC', 'AV1']) {
        const bar = el('div', { class: 'bar', style: `width:0;background:${colors[c]}` });
        const save = c === 'AVC' ? '' : `省 ${M.savingPct(d.AVC, d[c])}%`;
        box.append(el('div', { class: 'row' },
          el('span', { class: 'name' }, names[c]), bar,
          el('span', { class: 'val' }, `${d[c]} kbps `, el('span', { class: 'save' }, save))));
        bars.push([bar, d[c] / 400 * 62]);
      }
    }
    U.onVisible(box, () => bars.forEach(([b, w]) => (b.style.width = w + '%')));
  })();

  /* ---------- DASH 模拟 ---------- */
  (function dash() {
    const root = U.$('#dash-sim');
    const TR = M.DASH_TRACKS, AK = M.AUDIO_KBPS;
    const DUR = 180, SEG = 5, N = DUR / SEG, TARGET = 20, SPEED = 3, RTT = 0.12;
    const COL = ['#9aa5b1', '#23ade5', '#fb7299', '#f59e42'], ACOL = '#3fb27f';
    let st;
    function reset() {
      st = {
        t: 0, playing: false, started: false, stalled: false, stalls: 0, dl: 0,
        bw: st ? st.bw : 1200, auto: st ? st.auto : true, manual: st ? st.manual : 1,
        hdrV: TR.map(() => false), hdrA: false,
        v: new Array(N).fill(-1), a: new Array(N).fill(false), fv: null, fa: null,
      };
      logBox && (logBox.innerHTML = '');
      log('点 ▶ 开始。播放器会先取「目录」，再按缓冲目标一段一段地取。', 'h');
    }

    // ---- 搭界面 ----
    const playBtn = el('button', { class: 'btn pri', onclick: togglePlay }, '▶ 播放');
    const bwIn = el('input', { type: 'range', min: 150, max: 3000, step: 50, value: 1200 });
    const bwOut = el('output', {}, '1200 kbps');
    const qSeg = el('div', { class: 'seg' });
    const qBtns = ['自动'].concat(TR.map(t => t.q)).map((name, k) => {
      const b = el('button', { onclick: () => { if (k === 0) st.auto = true; else { st.auto = false; st.manual = k - 1; } syncQ(); } }, name);
      qSeg.append(b); return b;
    });
    function syncQ() { qBtns.forEach((b, k) => b.classList.toggle('on', st.auto ? k === 0 : k === st.manual + 1)); }
    bwIn.addEventListener('input', () => { st.bw = +bwIn.value; bwOut.textContent = st.bw + ' kbps'; });
    const resetBtn = el('button', { class: 'btn', onclick: () => { reset(); syncQ(); playBtn.textContent = '▶ 播放'; } }, '重来');

    const screen = el('div', { class: 'screen' }, el('div', { class: 'q' }, '—'), el('div', { class: 's' }, '还没开始'));
    const grid = el('div', { class: 'grid' });
    const rows = [];       // {cells:[], hdr, phead}
    function mkRow(label, color, tag) {
      const cells = [], ce = el('div', { class: 'cells', style: `grid-template-columns:repeat(${N},1fr);position:relative` });
      for (let i = 0; i < N; i++) { const c = el('div', { class: 'cell' }, el('div', { class: 'p', style: 'width:0' })); cells.push(c); ce.append(c); }
      const ph = el('div', { class: 'phead' }); ce.append(ph);
      const hdr = el('div', { class: 'hdr', title: '文件开头的目录：初始化信息 + 分段索引' }, '目录');
      grid.append(el('div', { class: 'trow' },
        el('div', { class: 'tlabel' }, el('i', { style: `background:${color}` }), label, el('small', {}, tag)), hdr, ce));
      const r = { cells, hdr, ph, color, sig: new Array(N).fill('') };
      rows.push(r); return r;
    }
    TR.forEach((t, q) => mkRow(`${t.q} ${t.kbps}k`, COL[q], t.measured ? '实测' : '示意'));
    mkRow(`音频 ${AK}k`, ACOL, '实测');
    const tbar = el('div', { class: 'tbar', title: '点击跳转' }, el('div', { class: 'buf' }), el('div', { class: 'played' }));
    grid.append(el('div', { class: 'timeline' }, el('div', { class: 'tlabel' }, '进度（点击跳转）'), el('div'), tbar));
    tbar.addEventListener('click', e => {
      const r = tbar.getBoundingClientRect();
      const t = Math.max(0, Math.min(DUR - 0.01, (e.clientX - r.left) / r.width * DUR));
      st.t = t; st.fv = null; st.fa = null; st.started = true;
      log(`跳转到 ${mmss(t)}：取消正在进行的请求，从新位置开始取。已经下好的段留着。`, 'h');
    });

    const sv = {};
    const statsBox = el('div', { class: 'stats' }, ...[
      ['dl', '已下载'], ['pl', '已播放'], ['buf', '前方缓冲'], ['stall', '卡顿次数'], ['want', '下一段要取'],
    ].map(([k, n]) => el('div', { class: 'stat' }, el('div', { class: 'k' }, n), (sv[k] = el('div', { class: 'v' }, '—')))));
    const logBox = el('div', { class: 'log' });

    root.append(
      screen,
      el('div', { class: 'ctrl' }, playBtn, resetBtn,
        el('label', {}, '网络带宽', bwIn, bwOut),
        el('label', {}, '清晰度', qSeg)),
      grid, statsBox, logBox);
    reset(); syncQ();

    function mmss(t) { const s = Math.floor(t); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
    function log(msg, cls) {
      if (!logBox) return;
      logBox.prepend(el('div', { class: cls || '' }, msg));
      while (logBox.childNodes.length > 8) logBox.lastChild.remove();
    }
    function togglePlay() {
      if (st.t >= DUR - 0.01) { st.t = 0; }
      st.started = true; st.playing = !st.playing;
      playBtn.textContent = st.playing ? '⏸ 暂停' : '▶ 播放';
    }

    // ---- 模拟 ----
    const wantQ = () => (st.auto ? M.pickQuality(TR, st.bw, AK) : st.manual);
    function nextMissing(test) {
      const i0 = Math.min(N - 1, Math.floor(st.t / SEG));
      for (let i = i0; i < N; i++) {
        if (i * SEG - st.t >= TARGET) return -1;
        if (test(i)) return i;
      }
      return -1;
    }
    function schedule() {
      if (!st.fv) {
        const q = wantQ();
        if (!st.hdrV[q]) st.fv = { kind: 'hdr', q, left: M.HEADER_BYTES, total: M.HEADER_BYTES, wait: RTT };
        else {
          const i = nextMissing(i => st.v[i] < 0);
          if (i >= 0) { const b = M.segBytes(TR[q].kbps, SEG); st.fv = { kind: 'seg', q, i, left: b, total: b, wait: RTT }; }
        }
      }
      if (!st.fa) {
        if (!st.hdrA) st.fa = { kind: 'hdr', left: M.HEADER_BYTES, total: M.HEADER_BYTES, wait: RTT };
        else {
          const i = nextMissing(i => !st.a[i]);
          if (i >= 0) { const b = M.segBytes(AK, SEG); st.fa = { kind: 'seg', i, left: b, total: b, wait: RTT }; }
        }
      }
    }
    function progress(sdt) {
      const act = [st.fv, st.fa].filter(Boolean);
      if (!act.length) return;
      const rate = st.bw * 1000 / 8 / act.length;
      for (const f of act) { if (f.wait > 0) f.wait -= sdt; else f.left -= rate * sdt; }
      if (st.fv && st.fv.left <= 0) { done(st.fv, true); st.fv = null; }
      if (st.fa && st.fa.left <= 0) { done(st.fa, false); st.fa = null; }
    }
    function done(f, isV) {
      st.dl += f.total;
      const file = isV ? `video-${TR[f.q].q}.m4s` : 'audio.m4s';
      if (f.kind === 'hdr') {
        if (isV) st.hdrV[f.q] = true; else st.hdrA = true;
        log(`GET ${file}  Range: bytes=0-4182  ← 目录（初始化 0-914 + 分段索引 915-4182）`, 'h');
      } else {
        const r = M.segRange(isV ? TR[f.q].kbps : AK, SEG, f.i);
        if (isV) st.v[f.i] = f.q; else st.a[f.i] = true;
        log(`GET ${file}  Range: bytes=${r[0]}-${r[1]}  ← 第 ${f.i + 1} 段 · ${SEG} 秒 · ${U.bytes(f.total)}`, isV ? 'v' : 'a');
      }
    }
    function tick(dt) {
      const sdt = dt * SPEED;
      if (st.playing) {
        const i = Math.min(N - 1, Math.floor(st.t / SEG));
        if (st.v[i] >= 0 && st.a[i]) {
          st.stalled = false;
          st.t = Math.min(DUR, st.t + sdt);
          if (st.t >= DUR) { st.playing = false; playBtn.textContent = '▶ 重播'; log('播完了。注意：看多少下多少，没看的部分没有下载。', 'h'); }
        } else if (!st.stalled) {
          st.stalled = true;
          if (st.t > 0.2) { st.stalls++; log(`卡顿：第 ${i + 1} 段还没下完`, 'h'); }
        }
      }
      if (st.started) schedule();
      progress(sdt);
      render();
    }

    function render() {
      const fq = st.fv && st.fv.kind === 'seg' ? st.fv : null;
      const fa = st.fa && st.fa.kind === 'seg' ? st.fa : null;
      rows.forEach((r, q) => {
        const isA = q === TR.length;
        for (let i = 0; i < N; i++) {
          let sig = '', bg = '', pw = 0;
          if (isA ? st.a[i] : st.v[i] === q) { sig = 'f'; bg = r.color; }
          else if (isA ? fa && fa.i === i : fq && fq.q === q && fq.i === i) {
            const f = isA ? fa : fq;
            pw = Math.round((1 - Math.max(0, f.left) / f.total) * 100);
            sig = 'p' + pw; bg = '#eef0f2';
          }
          if (r.sig[i] !== sig) {
            r.sig[i] = sig;
            const c = r.cells[i];
            c.style.background = bg;
            c.firstChild.style.width = pw + '%';
            c.firstChild.style.background = pw ? r.color : '';
          }
        }
        const hdrDone = isA ? st.hdrA : st.hdrV[q];
        const hdrBusy = (isA ? st.fa : st.fv) && (isA ? st.fa : st.fv).kind === 'hdr' && (isA || st.fv.q === q);
        r.hdr.style.background = hdrDone ? r.color : hdrBusy ? '#ffe6a8' : '';
        r.hdr.style.color = hdrDone ? '#fff' : '';
        r.ph.style.left = (st.t / DUR * 100) + '%';
      });
      // 进度条
      const i0 = Math.min(N - 1, Math.floor(st.t / SEG));
      let j = i0;
      while (j < N && st.v[j] >= 0 && st.a[j]) j++;
      const bufEnd = Math.max(st.t, j * SEG);
      tbar.children[1].style.width = (st.t / DUR * 100) + '%';
      tbar.children[0].style.left = (st.t / DUR * 100) + '%';
      tbar.children[0].style.width = ((bufEnd - st.t) / DUR * 100) + '%';
      // 屏幕
      const curQ = st.v[i0];
      screen.classList.toggle('stall', st.started && st.playing && st.stalled);
      screen.firstChild.textContent = !st.started ? '—' : curQ >= 0 ? TR[curQ].q : '…';
      screen.lastChild.textContent = !st.started ? '还没开始'
        : `${mmss(st.t)} / ${mmss(DUR)} · 画面来自 video-${curQ >= 0 ? TR[curQ].q : '?'}.m4s 第 ${i0 + 1} 段 · 声音来自 audio.m4s`;
      // 统计
      sv.dl.textContent = U.bytes(st.dl);
      sv.pl.textContent = mmss(st.t);
      sv.buf.textContent = (bufEnd - st.t).toFixed(0) + ' 秒';
      sv.stall.textContent = st.stalls;
      sv.want.textContent = TR[wantQ()].q;
    }

    const lp = U.loop(tick);
    U.onVisible(root, () => lp.start(), () => lp.stop());
  })();

  /* ---------- 秒开四阶段 ---------- */
  (function waterfall() {
    const root = U.$('#waterfall');
    const S = [
      { name: 'S0 调用播放器之前', color: '#9aa5b1', b: [0, 1.3], a: [0, 0.35],
        bf: '进入播放页先加载 Vue 框架、播放页业务模块、评论组件和它依赖的 jQuery……一堆和「播放」无关的东西挡在前面。',
        af: '除了数据上报（延后会丢数据）和基础样式，其余模块全部挪到首帧之后。' },
      { name: 'S1 播放器初始化', color: '#23ade5', b: [1.3, 1.2], a: [0.35, 0.45],
        bf: '先加载一个「加载器」判断用 Flash 还是 HTML5 播放器，再去请求播放器资源：多一次请求、多一次异步。直接合并成一个 2MB 的大包又会导致加载和解析很慢。',
        af: '当时 94% 已是 HTML5，去掉加载器；播放器拆成「核心播放器」（只管能播）和「完整播放器」，先加载小的。首页、空间、搜索页在空闲时就预加载播放器资源。' },
      { name: 'S2 请求播放地址', color: '#fb7299', b: [2.5, 1.0], a: [0.8, 0.02],
        bf: '要串行调两个接口才拿到播放地址，大会员还要再加一次鉴权，体验反而比普通用户差。',
        af: '服务端渲染（NodeSSR）时就在内网把播放地址取好、直接写进 HTML，绝大部分情况耗时 < 10ms。推荐列表、热门榜还会预取播放地址。这个改动从提出到全量上线用了一个多季度。' },
      { name: 'S3 拉流、解析视频', color: '#f59e42', b: [3.5, 1.3], a: [0.82, 0.68],
        bf: '等 MSE 的 sourceopen 回调之后才开始拉流；第一次带 Range 的请求会触发浏览器预检，多一个来回。',
        af: 'MSE 初始化和拉流同时进行（初始化成功率几乎 100%，不必等回调）；第一次请求从文件头拉、不带 Range，把预检推迟到第二次请求。长尾问题按省份、运营商单独优化 CDN。' },
    ];
    const MAX = 4.8;
    let after = false, sel = 2;
    const tg = el('div', { class: 'seg' },
      el('button', { class: 'on', onclick: () => set(false) }, '2018 年初'),
      el('button', { onclick: () => set(true) }, '优化后'));
    const total = el('span', { class: 'total' });
    const wf = el('div', { class: 'wf' });
    const detail = el('div', { class: 'detail' });
    const rowEls = S.map((s, k) => {
      const bar = el('div', { class: 'wbar', style: `background:${s.color};color:${s.color}` });
      const r = el('div', { class: 'wrow', onclick: () => { sel = k; draw(); } }, el('div', { class: 'lb' }, s.name), el('div', { class: 'track' }, bar));
      wf.append(r); return { r, bar };
    });
    root.append(el('div', { class: 'ctrl' }, tg, el('span', {}, '首帧 80 分位：'), total), wf, detail);
    function set(v) { after = v; tg.children[0].classList.toggle('on', !v); tg.children[1].classList.toggle('on', v); draw(); }
    function draw() {
      S.forEach((s, k) => {
        const [x, w] = after ? s.a : s.b;
        rowEls[k].bar.style.left = (x / MAX * 100) + '%';
        rowEls[k].bar.style.width = Math.max(0.4, w / MAX * 100) + '%';
        rowEls[k].r.classList.toggle('on', k === sel);
      });
      total.textContent = after ? '1.5 秒内（中位数 < 1 秒）' : '4.8 秒';
      const s = S[sel];
      detail.innerHTML = `<b>${s.name}</b><br><span class="bf">之前：</span>${s.bf}<br><span class="af">之后：</span>${s.af}`;
    }
    draw();
  })();
})();
