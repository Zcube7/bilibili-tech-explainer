/* 第 2 章：弹幕 —— DOM 弹幕渲染、6 分钟分片、弹幕池两种淘汰、直播长连接广播 */
(function () {
  'use strict';
  const { el } = U;
  const M = BiliModel;

  /* ---------- 弹幕舞台 ---------- */
  (function stageDemo() {
    const wrap = U.$('#dm-stage-wrap');
    const stage = el('div', { class: 'dm-stage' });
    const scene = el('div', { class: 'scene' });
    [['#fb7299', 160, '12%', '20%', 0], ['#23ade5', 220, '55%', '35%', -3], ['#f59e42', 120, '78%', '8%', -6], ['#7c6cf2', 180, '30%', '50%', -2]]
      .forEach(([c, s, l, t, d]) => scene.append(el('span', { style: `background:${c};width:${s}px;height:${s}px;left:${l};top:${t};animation-delay:${d}s` })));
    stage.append(scene, el('div', { class: 'caption' }, '示意画面 · 渲染方式照网页版实测'));

    const TEXTS = ['前方高能', '哈哈哈哈哈哈', '来了来了', '这里好细节', '第一次见到这种讲法', '原来是这样', '收藏了慢慢看', '二刷',
      '讲得太清楚了', '名场面', '下次一定', '有人一起看吗', '这段配乐好听', '涨知识了', '刚好需要', '+1', '我回来了',
      '看完才发现已经两点了', '注意看左下角', '妙啊', '太真实了', '期待下一期', '前排', '这个转场绝了'];
    const COLORS = ['#fff', '#fff', '#fff', '#fff', '#fff', '#fff', '#ffd36b', '#7fd6ff', '#ff9bbd', '#9ff2b5'];
    const DUR = 8000, LINE = 30, GAP = 16;
    let rate = 6, paused = false, emitted = 0, dropped = 0, acc = 0;
    const tracks = [];

    function nTracks() { return Math.max(3, Math.floor((stage.clientHeight - 8) / LINE)); }
    function spawn(text, mine) {
      const W = stage.clientWidth;
      const d = el('div', { class: 'dm' + (mine ? ' mine' : ''), style: `color:${mine ? '#fff' : COLORS[Math.floor(Math.random() * COLORS.length)]};transform:translateX(${W}px)` }, text);
      stage.append(d);
      const w = d.offsetWidth;
      const nt = nTracks();
      let k = -1;
      for (let i = 0; i < nt; i++) {
        const p = tracks[i];
        const free = !p || p.anim.playState === 'finished' ||
          M.canEnterTrack(p, (p.anim.currentTime || 0) / 1000, W, w, DUR / 1000, GAP);
        if (free) { k = i; break; }
      }
      if (k < 0) {
        if (!mine) { d.remove(); dropped++; return; }
        k = 0;
      }
      d.style.top = (4 + k * LINE) + 'px';
      const anim = d.animate([{ transform: `translateX(${W}px)` }, { transform: `translateX(${-w}px)` }], { duration: DUR, easing: 'linear' });
      anim.onfinish = () => d.remove();
      if (paused) anim.pause();
      tracks[k] = { w, anim };
      emitted++;
    }

    const rateIn = el('input', { type: 'range', min: 1, max: 40, value: rate });
    const rateOut = el('output', {}, rate + ' 条/秒');
    rateIn.addEventListener('input', () => { rate = +rateIn.value; rateOut.textContent = rate + ' 条/秒'; });
    const outline = el('input', { type: 'checkbox' });
    outline.addEventListener('change', () => stage.classList.toggle('outline', outline.checked));
    const pauseBtn = el('button', { class: 'btn', onclick: () => {
      paused = !paused; pauseBtn.textContent = paused ? '▶ 继续' : '⏸ 暂停';
      U.$$('.dm', stage).forEach(d => d.getAnimations().forEach(a => (paused ? a.pause() : a.play())));
    } }, '⏸ 暂停');
    const input = el('input', { type: 'text', maxlength: 30, placeholder: '发一条自己的弹幕（带白框的就是你的）' });
    const send = () => { const t = input.value.trim(); if (t) { spawn(t, true); input.value = ''; } };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });

    const sv = {};
    const stats = el('div', { class: 'stats' }, ...[['on', '此刻屏幕上的弹幕元素'], ['tr', '轨道数'], ['em', '已发射'], ['dr', '没轨道可进、被丢掉']]
      .map(([k, n]) => el('div', { class: 'stat' }, el('div', { class: 'k' }, n), (sv[k] = el('div', { class: 'v' }, '0')))));

    wrap.append(stage,
      el('div', { class: 'dm-send' }, input, el('button', { class: 'btn pri', onclick: send }, '发送')),
      el('div', { class: 'ctrl' }, el('label', {}, '弹幕密度', rateIn, rateOut), el('label', {}, outline, '显示每个元素的边框'), pauseBtn),
      stats,
      el('p', { class: 'note' }, '把密度拉满：轨道排不下时，新弹幕直接被丢掉。B 站播放器的「弹幕密度」「防重叠」设置做的就是这类取舍。'));

    const lp = U.loop(dt => {
      if (!paused) {
        acc += rate * dt;
        while (acc >= 1) { acc -= 1; spawn(TEXTS[Math.floor(Math.random() * TEXTS.length)], false); }
      }
      sv.on.textContent = stage.querySelectorAll('.dm').length;
      sv.tr.textContent = nTracks();
      sv.em.textContent = emitted;
      sv.dr.textContent = dropped;
    });
    U.onVisible(stage, () => lp.start(), () => lp.stop());
  })();

  /* ---------- 6 分钟分片 ---------- */
  (function segDemo() {
    const root = U.$('#dm-seg');
    const DUR = 20 * 60, SEG = 360;
    const nSeg = Math.ceil(DUR / SEG);
    const bar = el('div', { class: 'segbar' });
    const cells = [];
    for (let i = 0; i < nSeg; i++) {
      const len = Math.min(SEG, DUR - i * SEG);
      const span = `${i * 6}–${Math.min(20, (i + 1) * 6)} 分`;
      const c = el('div', { style: `flex:${len}`, title: `第 ${i + 1} 片：${span}` }, len < SEG ? `第 ${i + 1} 片` : `第 ${i + 1} 片 · ${span}`);
      cells.push(c); bar.append(c);
    }
    const slider = el('input', { type: 'range', min: 0, max: DUR - 1, value: 0, style: 'width:100%' });
    const jump = el('input', { type: 'checkbox' });
    const info = el('div', { class: 'feed-log' });
    function draw() {
      const t = +slider.value;
      const cur = Math.floor(t / SEG);
      const loaded = jump.checked ? new Set([0, cur]) : new Set(Array.from({ length: cur + 1 }, (_, i) => i));
      cells.forEach((c, i) => { c.classList.toggle('ld', loaded.has(i)); c.classList.toggle('cur', i === cur); });
      const mm = `${Math.floor(t / 60)} 分 ${t % 60} 秒`;
      info.innerHTML = `一个 20 分钟的视频，看到 <b>${mm}</b>：一共请求了 <b>${loaded.size}</b> 次弹幕分片（${[...loaded].sort((a, b) => a - b).map(i => '第 ' + (i + 1) + ' 片').join('、')}）。` +
        (jump.checked ? '直接拖进度条跳过去，中间的分片就不取了。' : '');
    }
    slider.addEventListener('input', draw); jump.addEventListener('change', draw);
    root.append(bar, slider, el('div', { class: 'ctrl' }, el('label', {}, jump, '我是拖进度条直接跳过去的')), info);
    draw();
  })();

  /* ---------- 弹幕池：两种淘汰 ---------- */
  (function poolDemo() {
    const root = U.$('#dm-pool');
    const D = 900, WIN = 30;
    let seed = 11, n = 100000;
    const nIn = el('input', { type: 'range', min: 0, max: 1000, value: U.logInv(n, 10000, 300000) });
    const nOut = el('output', {}, U.big(n) + ' 条');
    nIn.addEventListener('input', () => { n = U.logMap(+nIn.value, 10000, 300000); nOut.textContent = U.big(n) + ' 条'; });
    nIn.addEventListener('change', run);
    const regen = el('button', { class: 'btn', onclick: () => { seed++; run(); } }, '换一批随机弹幕');
    const grid = el('div', { class: 'pool-grid' });
    root.append(el('div', { class: 'ctrl' }, el('label', {}, '这个视频一共收到', nIn, nOut), regen), grid,
      el('div', { class: 'pool-axis' }, el('div'), el('div', {}, el('span', {}, '0:00'), el('span', {}, '3:00'), el('span', {}, '6:00'), el('span', {}, '9:00'), el('span', {}, '12:00'), el('span', {}, '15:00')), el('div')),
      el('p', { class: 'note' }, '每根柱子是那 30 秒里平均每秒能看到几条弹幕，三行同一个刻度（虚线 = 每秒 10 条；超过每秒 60 条截断，顶上画黑帽）。上限 6000 条、每 10 秒 1000 条两个数照官方文章；弹幕本身和「质量分」是随机生成的。'));

    const ROWS = [
      { key: 'all', name: '全部弹幕', sub: '收到的所有', color: '#c9ccd0' },
      { key: 'old', name: '老办法：弹幕池', sub: '上限 6000，按时间留最新', color: '#9aa5b1' },
      { key: 'neu', name: '新办法：推荐挑选', sub: '每 10 秒留分数最高的 1000', color: '#fb7299' },
    ];
    const rowEls = ROWS.map(r => {
      const svg = U.svg('svg', { viewBox: '0 0 300 64', preserveAspectRatio: 'none' });
      const mt = el('div', { class: 'mt' });
      grid.append(el('div', { class: 'pool-row' }, el('div', { class: 'nm' }, el('b', {}, r.name), el('small', {}, r.sub)), svg, mt));
      return { svg, mt };
    });
    // 三行共用一个纵轴：每秒弹幕条数，超过 CAP 截断（截断的柱子顶上加深色帽）
    const CAP = 60;
    function bars(svg, h, color) {
      svg.innerHTML = '';
      const bw = 300 / h.length;
      svg.append(U.svg('line', { x1: 0, x2: 300, y1: 62 - 56 * 10 / CAP, y2: 62 - 56 * 10 / CAP, stroke: '#e3e5e7', 'stroke-dasharray': '3 3' }));
      h.forEach((v, i) => {
        const perSec = v / WIN;
        const hh = Math.min(1, perSec / CAP) * 56;
        svg.append(U.svg('rect', { x: i * bw + 0.6, y: 62 - hh, width: bw - 1.2, height: Math.max(v ? 1 : 0, hh), fill: color, rx: 1 },
          U.svg('title', {}, `${i * WIN / 60}–${(i + 1) * WIN / 60} 分：每秒 ${perSec.toFixed(1)} 条`)));
        if (perSec > CAP) svg.append(U.svg('rect', { x: i * bw + 0.6, y: 6, width: bw - 1.2, height: 4, fill: '#18191c' }));
      });
    }
    function run() {
      const list = M.genDanmaku(n, D, seed);
      const sets = { all: list, old: M.poolByTime(list, 6000), neu: M.poolByScore(list, D, 10, 1000) };
      ROWS.forEach((r, k) => {
        const s = sets[r.key], stt = M.poolStats(s, D);
        bars(rowEls[k].svg, M.histogram(s, D, WIN), r.color);
        rowEls[k].mt.innerHTML =
          `留下 <b>${U.fmt(stt.n)}</b> 条<br>开头 30 秒占 <b>${(stt.openingShare * 100).toFixed(0)}%</b><br>` +
          `后半段每秒 <b>${stt.latePerSec.toFixed(1)}</b> 条 · 平均质量 <b>${stt.meanQ.toFixed(2)}</b>`;
      });
    }
    U.onVisible(root, () => { if (!rowEls[0].svg.childNodes.length) run(); });
  })();

  /* ---------- 直播：goim 式长连接广播 ---------- */
  (function goim() {
    const root = U.$('#goim');
    const svg = U.svg('svg', { viewBox: '0 0 760 300' });
    const G = [60, 150, 240];
    const viewers = G.map(gy => [0, 1, 2, 3].map(j => [44, gy - 30 + j * 20]));
    const edges = U.svg('g'), nodes = U.svg('g'), dots = U.svg('g');
    svg.append(edges, nodes, dots);
    const line = (a, b) => edges.append(U.svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'netedge' }));
    function box(cx, cy, w, h, t, s) {
      const g = U.svg('g', { class: 'netnode' },
        U.svg('rect', { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: 9 }),
        U.svg('text', { x: cx, y: cy - 3 }, t), U.svg('text', { x: cx, y: cy + 13, class: 's' }, s));
      nodes.append(g); return g;
    }
    const COMET = G.map((gy, i) => ({ c: [210, gy], L: [150, gy], R: [270, gy] }));
    const LOGIC = { c: [430, 64], L: [365, 64], R: [495, 64] };
    const KAFKA = { c: [640, 150], L: [580, 150] };
    const JOB = { c: [430, 236], L: [365, 236], R: [495, 236] };
    viewers.forEach((vs, g) => vs.forEach(v => line([v[0] + 7, v[1]], COMET[g].L)));
    COMET.forEach(cm => { line(cm.R, LOGIC.L); line(JOB.L, cm.R); });
    line(LOGIC.R, KAFKA.L); line(KAFKA.L, JOB.R);
    const vEls = viewers.map((vs, g) => vs.map((v, j) => {
      const c = U.svg('circle', { cx: v[0], cy: v[1], r: 7, class: 'viewer' + (g === 0 && j === 1 ? ' me' : '') });
      nodes.append(c); return c;
    }));
    nodes.append(U.svg('text', { x: 18, y: 18, 'font-size': 11, fill: '#61666d' }, '直播间观众'));
    nodes.append(U.svg('text', { x: 62, y: 44, 'font-size': 10, fill: '#18191c' }, '← 你'));
    const cEls = COMET.map((cm, i) => box(cm.c[0], cm.c[1], 120, 44, `comet ${'①②③'[i]}`, '连接层 · 长连接 + 心跳'));
    const lEl = box(LOGIC.c[0], LOGIC.c[1], 130, 46, 'logic', '鉴权 · 决定发给谁');
    const kEl = box(KAFKA.c[0], KAFKA.c[1], 120, 46, 'Kafka', '消息队列');
    const jEl = box(JOB.c[0], JOB.c[1], 130, 46, 'job', '按房间分发给各 comet');

    const msg = el('div', { class: 'feed-log' }, '点按钮看一条消息怎么走。');
    let busy = false;
    const reset = () => vEls.flat().forEach(c => c.classList.remove('got'));
    async function broadcast() {
      if (busy) return; busy = true; reset();
      const me = viewers[0][1];
      msg.textContent = '你发了一条弹幕：先经过你连着的 comet ①，交给 logic 鉴权、过滤……';
      await U.fly(dots, [[me[0] + 7, me[1]], COMET[0].L, COMET[0].R]); U.flash(cEls[0]);
      await U.fly(dots, [COMET[0].R, LOGIC.L]); U.flash(lEl);
      msg.textContent = 'logic 把消息写进 Kafka（异步，扛得住瞬间刷屏）……';
      await U.fly(dots, [LOGIC.R, KAFKA.L]); U.flash(kEl);
      await U.fly(dots, [KAFKA.L, JOB.R]); U.flash(jEl);
      msg.textContent = 'job 按「房间」把消息推给所有 comet，每个 comet 再推给连在自己身上的观众。';
      await Promise.all(COMET.map(async (cm, g) => {
        await U.fly(dots, [JOB.L, cm.R]); U.flash(cEls[g]);
        await Promise.all(viewers[g].map(async (v, j) => { await U.fly(dots, [cm.L, [v[0] + 7, v[1]]], { r: 4 }); vEls[g][j].classList.add('got'); }));
      }));
      msg.innerHTML = '房间广播完成：<b>12</b> 个观众都收到了同一条弹幕（包括你自己）。真实直播间可能有几十万人，连接分散在很多台 comet 上。';
      busy = false;
    }
    async function single() {
      if (busy) return; busy = true; reset();
      msg.textContent = '系统要给某一个观众发通知（比如礼物答谢）：logic 记着每个人连在哪台 comet 上……';
      U.flash(lEl);
      await U.fly(dots, [LOGIC.R, KAFKA.L], { color: '#23ade5' }); U.flash(kEl);
      await U.fly(dots, [KAFKA.L, JOB.R], { color: '#23ade5' }); U.flash(jEl);
      await U.fly(dots, [JOB.L, COMET[2].R], { color: '#23ade5' }); U.flash(cEls[2]);
      const v = viewers[2][2];
      await U.fly(dots, [COMET[2].L, [v[0] + 7, v[1]]], { color: '#23ade5', r: 4 }); vEls[2][2].classList.add('got');
      msg.innerHTML = '单推完成：只有 <b>1</b> 个人收到，其他 comet 完全不用动。';
      busy = false;
    }
    root.append(svg,
      el('div', { class: 'ctrl' },
        el('button', { class: 'btn pri', onclick: broadcast }, '我发一条弹幕（房间广播）'),
        el('button', { class: 'btn', onclick: single }, '给某一个人发通知（单推）')),
      msg);
  })();
})();
