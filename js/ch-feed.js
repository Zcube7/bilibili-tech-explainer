/* 第 3 章：动态 —— 推 / 拉 / 推拉结合的数据流动画，以及读写次数计算器 */
(function () {
  'use strict';
  const { el } = U;
  const M = BiliModel;

  /* ---------- 数据流动画 ---------- */
  (function sim() {
    const root = U.$('#feed-sim');
    const BIG_FANS = 1000000;
    const UPS = [
      { id: 'big', name: '大 UP', sub: '100 万粉丝', big: true, p: [60, 60], fans: ['me', 'f1', 'f2', 'f3', 'f4'] },
      { id: 'A', name: '小 UP 甲', sub: '300 粉丝', p: [60, 150], fans: ['me', 'f1'] },
      { id: 'B', name: '小 UP 乙', sub: '300 粉丝', p: [60, 220], fans: ['me', 'f3'] },
      { id: 'C', name: '小 UP 丙', sub: '你没关注', p: [60, 290], fans: ['f4'] },
    ];
    const INBOX = [
      { id: 'f1', name: '粉丝 A 的收件箱', y: 50 }, { id: 'f2', name: '粉丝 B 的收件箱', y: 105 },
      { id: 'me', name: '你的收件箱', y: 170, me: true },
      { id: 'f3', name: '粉丝 C 的收件箱', y: 235 }, { id: 'f4', name: '粉丝 D 的收件箱', y: 290 },
    ];
    const OBX = 190, IBX = 520, YOU = [690, 170];
    const svg = U.svg('svg', { viewBox: '0 0 760 330', class: 'feed-svg' });
    const gE = U.svg('g'), gN = U.svg('g'), gD = U.svg('g');
    svg.append(gE, gN, gD);
    const ln = (a, b, dash) => gE.append(U.svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'netedge', 'stroke-dasharray': dash ? '4 4' : null }));
    const inboxY = Object.fromEntries(INBOX.map(b => [b.id, b.y]));

    function mbox(cx, cy, w, label, hl) {
      const cnt = U.svg('text', { x: cx + w / 2 - 8, y: cy + 4, class: 'cnt', 'text-anchor': 'end' }, '0');
      const g = U.svg('g', { class: 'mbox' },
        U.svg('rect', { x: cx - w / 2, y: cy - 15, width: w, height: 30, rx: 7, style: hl ? 'stroke:#fb7299;stroke-width:2' : '' }),
        U.svg('text', { x: cx - 8, y: cy + 4 }, label), cnt);
      gN.append(g); return { g, cnt, n: 0 };
    }
    // 关注关系的连线
    UPS.forEach(u => {
      ln([u.p[0] + 20, u.p[1]], [OBX - 45, u.p[1]]);
      u.fans.forEach(f => ln([OBX + 45, u.p[1]], [IBX - 55, inboxY[f]], true));
    });
    INBOX.filter(b => b.me).forEach(b => ln([IBX + 55, b.y], [YOU[0] - 18, YOU[1]]));
    const ups = UPS.map(u => {
      gN.append(U.svg('g', { class: 'up' },
        U.svg('circle', { cx: u.p[0], cy: u.p[1], r: u.big ? 20 : 13, fill: u.big ? '#fb7299' : '#23ade5' }),
        U.svg('text', { x: u.p[0] + 26, y: u.p[1] - 18 }, u.name),
        U.svg('text', { x: u.p[0] + 26, y: u.p[1] - 5, class: 's' }, u.sub)));
      return { ...u, out: mbox(OBX, u.p[1], 90, '发件箱'), posts: [] };
    });
    const inbox = Object.fromEntries(INBOX.map(b => [b.id, Object.assign(mbox(IBX, b.y, 110, b.me ? '你的收件箱' : '粉丝收件箱', b.me), { posts: [] })]));
    gN.append(U.svg('text', { x: IBX, y: 322, 'text-anchor': 'middle', 'font-size': 11, fill: '#9499a0' }, '……还有 99 万多个粉丝的收件箱'));
    gN.append(U.svg('g', { class: 'up' },
      U.svg('circle', { cx: YOU[0], cy: YOU[1], r: 17, fill: '#18191c' }),
      U.svg('text', { x: YOU[0] - 16, y: YOU[1] + 36 }, '你'),
      U.svg('text', { x: YOU[0] - 30, y: YOU[1] + 50, class: 's' }, '关注了大 UP、甲、乙')));

    let mode = 'hybrid', writes = 0, reads = 0, busy = false, postId = 0, lastSeen = 0, smallTurn = 0;
    const tabs = el('div', { class: 'seg' });
    const MODES = [['pull', '拉（读扩散）'], ['push', '推（写扩散）'], ['hybrid', '推拉结合（B 站现行）']];
    MODES.forEach(([k, n]) => tabs.append(el('button', { class: k === mode ? 'on' : '', onclick: () => setMode(k) }, n)));
    const sv = {};
    const stats = el('div', { class: 'stats' }, ...[['w', '累计写入次数'], ['r', '累计读取次数']]
      .map(([k, n]) => el('div', { class: 'stat' }, el('div', { class: 'k' }, n), (sv[k] = el('div', { class: 'v' }, '0')))));
    const logBox = el('div', { class: 'feed-log' }, '先选模式，再让 UP 发动态、你刷新。');
    const bBig = el('button', { class: 'btn pri', onclick: () => post(0) }, '大 UP 发一条');
    const bSmall = el('button', { class: 'btn', onclick: () => post(1 + (smallTurn++ % 3)) }, '小 UP 发一条（甲乙丙轮流）');
    const bRef = el('button', { class: 'btn', onclick: refresh }, '你刷新动态');
    root.append(el('div', { class: 'ctrl' }, tabs), svg, el('div', { class: 'ctrl' }, bBig, bSmall, bRef), stats, logBox);

    function setMode(k) {
      mode = k; writes = 0; reads = 0; lastSeen = postId;
      tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', MODES[i][0] === k));
      ups.forEach(u => { u.posts = []; u.out.n = 0; u.out.cnt.textContent = '0'; });
      Object.values(inbox).forEach(b => { b.posts = []; b.n = 0; b.cnt.textContent = '0'; });
      sync();
      logBox.innerHTML = {
        pull: '<b>拉</b>：发动态只写自己的发件箱；你刷新时去每个关注的 UP 的发件箱里取，再合并排序。',
        push: '<b>推</b>：发动态时把内容 ID 写进每个粉丝的收件箱；你刷新时只读自己的收件箱。',
        hybrid: '<b>推拉结合</b>：小 UP 推进粉丝收件箱；大 UP 只写发件箱。你刷新时读自己的收件箱 + 你关注的大 UP 的发件箱，按 ID 合并成一页。',
      }[k];
    }
    function sync() { sv.w.textContent = U.big(writes); sv.r.textContent = U.fmt(reads); }
    function bump(b) { b.n++; b.cnt.textContent = b.n; U.flash(b.g); }
    function lock(v) { busy = v; [bBig, bSmall, bRef].forEach(b => (b.disabled = v)); }

    async function post(k) {
      if (busy) return; lock(true);
      const u = ups[k], id = ++postId;
      await U.fly(gD, [[u.p[0] + 18, u.p[1]], [OBX - 45, u.p[1]]]);
      u.posts.push(id); bump(u.out); writes += 1; sync();
      const pushIt = mode === 'push' || (mode === 'hybrid' && !u.big);
      if (pushIt) {
        await Promise.all(u.fans.map(async f => {
          await U.fly(gD, [[OBX + 45, u.p[1]], [IBX - 55, inboxY[f]]], { r: 4 });
          inbox[f].posts.push(id); bump(inbox[f]);
        }));
        const extra = u.big ? BIG_FANS - u.fans.length : 300 - u.fans.length;
        writes += u.fans.length + extra; sync();
        logBox.innerHTML = `${u.name} 发了一条：写发件箱 1 次 + 推给 <b>${U.fmt(u.big ? BIG_FANS : 300)}</b> 个粉丝的收件箱` +
          (u.big ? '。<b>一条动态要写一百万次</b>，而且大部分粉丝根本不会来看。这就是推模式的软肋。' : '。小 UP 粉丝少，推的成本很低。');
      } else {
        logBox.innerHTML = `${u.name} 发了一条：只写自己的发件箱 <b>1</b> 次。` + (mode === 'hybrid' ? '大 UP 不推，等粉丝刷新时来拉。' : '');
      }
      lock(false);
    }

    async function refresh() {
      if (busy) return; lock(true);
      const followed = ups.filter(u => u.id !== 'C');
      const targets = [];
      if (mode === 'pull') followed.forEach(u => targets.push({ to: [OBX + 45, u.p[1]], src: u }));
      else {
        targets.push({ to: [IBX + 55, inboxY.me], src: inbox.me });
        if (mode === 'hybrid') followed.filter(u => u.big).forEach(u => targets.push({ to: [OBX + 45, u.p[1]], src: u }));
      }
      await Promise.all(targets.map(async t => {
        await U.fly(gD, [[YOU[0] - 17, YOU[1]], t.to], { color: '#18191c', r: 4, speed: 600 });
        U.flash(t.src.out ? t.src.out.g : t.src.g);
        await U.fly(gD, [t.to, [YOU[0] - 17, YOU[1]]], { color: '#18191c', r: 4, speed: 600 });
      }));
      reads += targets.length; sync();
      const got = new Set();
      targets.forEach(t => t.src.posts.forEach(p => { if (p > lastSeen) got.add(p); }));
      lastSeen = postId;
      const where = mode === 'pull' ? `去 ${targets.length} 个 UP 的发件箱各读一次` : mode === 'push' ? '只读自己的收件箱 1 次' : `读自己的收件箱 1 次 + 大 UP 的发件箱 ${targets.length - 1} 次`;
      logBox.innerHTML = `你刷新了一次：${where}，合并后拿到 <b>${got.size}</b> 条新动态。` +
        (mode === 'pull' ? '关注 200 个人就要读 200 次——这是拉模式的软肋。' : '');
      lock(false);
    }
    setMode('hybrid');
  })();

  /* ---------- 读写次数计算器 ---------- */
  (function cost() {
    const root = U.$('#feed-cost');
    const P = { bigFans: 1000000, smallFans: 300, follows: 200, bigFollows: 5 };
    const SL = [
      ['bigFans', '大 UP 粉丝数', 10000, 10000000, true],
      ['smallFans', '小 UP 粉丝数', 10, 10000, true],
      ['follows', '你关注的 UP 数', 10, 2000, true],
      ['bigFollows', '其中大 UP 有几个', 0, 50, false],
    ];
    const ctrl = el('div', { class: 'ctrl' });
    SL.forEach(([k, name, lo, hi, log]) => {
      const out = el('output', {}, U.big(P[k]));
      const inp = el('input', { type: 'range', min: log ? 0 : lo, max: log ? 1000 : hi, value: log ? U.logInv(P[k], lo, hi) : P[k] });
      inp.addEventListener('input', () => { P[k] = log ? U.logMap(+inp.value, lo, hi) : +inp.value; out.textContent = U.big(P[k]); draw(); });
      ctrl.append(el('label', {}, name, inp, out));
    });
    const tbl = el('table', { class: 'tbl cost' });
    root.append(ctrl, tbl);
    function draw() {
      const c = M.feedCost(P);
      const cols = [['bigPost', '大 UP 发一条 → 写入'], ['smallPost', '小 UP 发一条 → 写入'], ['refresh', '你刷新一次 → 读取']];
      const rows = [['pull', '拉'], ['push', '推'], ['hybrid', '推拉结合']];
      let h = '<tr><th>模式</th>' + cols.map(x => `<th class="num">${x[1]}</th>`).join('') + '</tr>';
      for (const [rk, rn] of rows) {
        h += `<tr><td>${rn}</td>`;
        for (const [ck] of cols) {
          const vals = rows.map(r => c[r[0]][ck]);
          const v = c[rk][ck], mx = Math.max(...vals), mn = Math.min(...vals);
          const cls = mx !== mn && v === mx ? 'worst' : mx !== mn && v === mn ? 'best' : '';
          h += `<td class="num ${cls}">${U.fmt(v)} 次</td>`;
        }
        h += '</tr>';
      }
      tbl.innerHTML = h;
    }
    draw();
  })();
})();
