/* 第 4 章：推荐 —— 玩具推荐器：足迹 → 三路召回 → 粗排 → 精排 → 重排打散 */
(function () {
  'use strict';
  const { el } = U;
  const M = BiliModel;
  const root = U.$('#rec-toy');
  const CAT = Object.fromEntries(M.CATS.map(c => [c.id, c]));
  const catalog = M.buildCatalog(5);
  const CH = { x2i: '协同', vec: '向量', hot: '热门' };
  const st = { footprint: [], shown: [], notInterested: [], weights: { finish: 1, interact: 1, dislike: 1.2 } };

  // ---- 左：片库 ----
  const catBox = el('div', { class: 'catalog' });
  const chips = catalog.map(it => {
    const c = el('span', { class: 'chip', title: '点一下：标记为看过', onclick: () => toggleFp(it.id) },
      el('i', { style: `background:${CAT[it.cat].color}` }), it.title);
    catBox.append(c); return c;
  });
  function toggleFp(id) {
    const i = st.footprint.indexOf(id);
    if (i >= 0) st.footprint.splice(i, 1);
    else { if (st.footprint.length >= 5) st.footprint.shift(); st.footprint.push(id); }
    st.shown = [];
    run();
  }
  const left = el('div', {},
    el('div', { class: 'ctrl', style: 'margin-top:0' },
      el('b', {}, '片库：点选你看过的（最多 5 个）'),
      el('button', { class: 'btn', onclick: () => { st.footprint = []; st.shown = []; st.notInterested = []; run(); } }, '清空，变成新用户')),
    catBox);

  // ---- 右：向量空间散点 ----
  const sc = U.svg('svg', { viewBox: '0 0 400 300', class: 'rec-scatter' });
  const right = el('div', {}, el('div', { class: 'ctrl', style: 'margin-top:0' }, el('b', {}, '向量空间（每个点是一个视频）')), sc,
    el('p', { class: 'note' }, '★ 是你的用户向量（看过视频的平均位置），虚线圈是向量召回捞到的范围。真实系统是几十上百维，这里压成二维方便看。'));

  // ---- 权重 ----
  const wCtrl = el('div', { class: 'ctrl' }, el('b', {}, '精排权重：'));
  [['finish', '看完'], ['interact', '互动（赞投藏）'], ['dislike', '负反馈']].forEach(([k, n]) => {
    const out = el('output', {}, st.weights[k].toFixed(1));
    const inp = el('input', { type: 'range', min: 0, max: 3, step: 0.1, value: st.weights[k] });
    inp.addEventListener('input', () => { st.weights[k] = +inp.value; out.textContent = (+inp.value).toFixed(1); run(); });
    wCtrl.append(el('label', {}, n, inp, out));
  });

  // ---- 漏斗四列 ----
  const colRecall = el('div', { class: 'rec-col' }), colCoarse = el('div', { class: 'rec-col' }),
    colFine = el('div', { class: 'rec-col' }), colFinal = el('div', { class: 'rec-col' });
  const why = el('div', { class: 'rec-why' });
  root.append(el('div', { class: 'rec-top' }, left, right), wCtrl,
    el('div', { class: 'rec-flow' }, colRecall, colCoarse, colFine, colFinal), why);

  function rc(c, extra) {
    const it = c.it;
    return el('div', { class: 'rc', title: it.title },
      el('i', { style: `background:${CAT[it.cat].color}` }),
      el('span', { class: 't' }, it.title), extra || null);
  }
  function chBadges(c) { return el('span', { style: 'display:flex;gap:2px' }, ...[...c.ch].map(k => el('span', { class: 'ch ' + k }, CH[k]))); }

  function run() {
    const r = M.recommend(catalog, st);
    chips.forEach((c, i) => { c.classList.toggle('fp', st.footprint.includes(i)); c.classList.toggle('shown', st.shown.includes(i)); });
    drawScatter(r);
    const nCh = k => r.recalled.filter(c => c.ch.has(k)).length;
    colRecall.replaceChildren(
      el('h4', {}, '① 召回', el('small', {}, `${r.recalled.length} 个 · 协同 ${nCh('x2i')} / 向量 ${nCh('vec')} / 热门 ${nCh('hot')}`)),
      ...r.recalled.map(c => rc(c, chBadges(c))));
    colCoarse.replaceChildren(el('h4', {}, '② 粗排', el('small', {}, '简单打分，留 12 个')), ...r.coarse.map(c => rc(c)));
    const mx = Math.max(...r.fine.map(c => c.score), 0.01);
    colFine.replaceChildren(el('h4', {}, '③ 精排', el('small', {}, '预测看完/互动/负反馈')),
      ...r.fine.map(c => rc(c, el('span', { class: 'sb', title: `看完 ${(c.pFinish * 100).toFixed(0)}% · 互动 ${(c.pInteract * 100).toFixed(0)}% · 负反馈 ${(c.pDislike * 100).toFixed(0)}%` },
        el('b', { style: `width:${Math.max(0, c.score / mx * 100)}%` })))));
    const grid = el('div', { class: 'final-grid' }, ...r.final.map(c => {
      const color = CAT[c.it.cat].color;
      return el('div', { class: 'vcard' },
        el('div', { class: 'cv', style: `background:linear-gradient(135deg, ${color}, ${color}aa)` }, CAT[c.it.cat].name),
        el('div', { class: 'tt' }, c.it.title),
        el('button', { class: 'ni', onclick: () => { if (!st.notInterested.includes(c.it.cat)) st.notInterested.push(c.it.cat); st.shown = []; run(); } }, '✕ 不感兴趣'));
    }));
    colFinal.replaceChildren(
      el('h4', {}, '④ 重排 → 你看到的一屏', el('small', {}, '同分区不相邻')),
      grid,
      el('div', { style: 'margin-top:8px;display:flex;gap:6px' },
        el('button', { class: 'btn', onclick: () => { st.shown = st.shown.concat(r.final.map(c => c.it.id)); run(); } }, '换一批')));
    // 解释
    const parts = [];
    if (!st.footprint.length) parts.push('<b>新用户（冷启动）</b>：没有足迹，协同过滤和向量召回都没有起点，只能推全站热门。点几个视频试试。');
    else parts.push(`你看过 ${st.footprint.length} 个视频：协同过滤拿每个足迹找「看了它的人也看」的，向量召回找离你最近的，再加上热门。三路结果去重合并。`);
    if (st.shown.length) parts.push(`「换一批」：已经给你看过的 ${st.shown.length} 个不再出现（实测网页版的推荐请求里会带上上一屏展示过哪些）。`);
    if (st.notInterested.length) parts.push(`你对「${st.notInterested.map(c => CAT[c].name).join('、')}」点了不感兴趣：这些分区的负反馈预测被拉高，排名下沉。`);
    parts.push('试试把「负反馈」权重拉到 0，或者把「互动」拉满，看精排顺序怎么变。');
    why.innerHTML = parts.join('<br>');
  }

  function drawScatter(r) {
    sc.innerHTML = '';
    const X = x => 20 + x * 360, Y = y => 15 + y * 270;
    M.CATS.forEach(c => sc.append(U.svg('text', { x: X(c.cx), y: Y(c.cy) - 26, 'text-anchor': 'middle', 'font-size': 11, fill: c.color, 'font-weight': 700 }, c.name)));
    const inFinal = new Set(r.final.map(c => c.it.id));
    const recalled = new Set(r.recalled.map(c => c.it.id));
    if (r.user) {
      const near = r.recalled.filter(c => c.ch.has('vec'));
      const rad = Math.max(...near.map(c => Math.hypot(X(c.it.x) - X(r.user.x), Y(c.it.y) - Y(r.user.y))), 10) + 6;
      sc.append(U.svg('circle', { cx: X(r.user.x), cy: Y(r.user.y), r: rad, fill: 'rgba(35,173,229,.07)', stroke: '#23ade5', 'stroke-dasharray': '4 4' }));
    }
    catalog.forEach(it => {
      const fp = st.footprint.includes(it.id);
      sc.append(U.svg('circle', {
        cx: X(it.x), cy: Y(it.y), r: fp ? 7 : inFinal.has(it.id) ? 6 : 4.5,
        fill: CAT[it.cat].color, opacity: fp || recalled.has(it.id) ? 1 : 0.3,
        stroke: fp ? '#18191c' : inFinal.has(it.id) ? '#fff' : 'none', 'stroke-width': fp ? 2.5 : 1.5,
      }, U.svg('title', {}, it.title + (fp ? '（看过）' : inFinal.has(it.id) ? '（推给你了）' : ''))));
    });
    if (r.user) sc.append(U.svg('text', { x: X(r.user.x), y: Y(r.user.y) + 6, 'text-anchor': 'middle', 'font-size': 18, fill: '#18191c' }, '★'));
    // 图例
    sc.append(U.svg('text', { x: 392, y: 292, 'text-anchor': 'end', 'font-size': 10, fill: '#9499a0' }, '黑框 = 看过 · 白框 = 最终推给你 · 淡色 = 没被召回'));
  }

  st.footprint = [0, 6, 21];
  run();
})();
