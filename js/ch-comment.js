/* 第 5 章：评论热评 —— 同一批评论三种排法（FLIP 动画） */
(function () {
  'use strict';
  const { el } = U;
  const M = BiliModel;
  const root = U.$('#cmt-rank');
  const C = [
    { id: 1, text: '前排！三天前第一个来的', likes: 12000, dislikes: 2400, views: 400000, ageH: 72 },
    { id: 2, text: '我不同意视频里的第二个观点，理由如下……', likes: 5000, dislikes: 4800, views: 150000, ageH: 10 },
    { id: 3, text: '时间轴：03:12 开始讲重点，08:40 是结论', likes: 900, dislikes: 10, views: 8000, ageH: 2 },
    { id: 4, text: '刚看完就来写了一段总结，欢迎补充', likes: 30, dislikes: 0, views: 300, ageH: 1 },
    { id: 5, text: '作为从业者补充两点背景知识', likes: 3000, dislikes: 60, views: 90000, ageH: 30 },
    { id: 6, text: '每期必看，催更', likes: 7000, dislikes: 300, views: 600000, ageH: 120 },
    { id: 7, text: '有没有人和我一样听到 05:20 的彩蛋', likes: 400, dislikes: 40, views: 20000, ageH: 6 },
    { id: 8, text: '这个比喻太妙了，一下就懂了', likes: 1500, dislikes: 30, views: 25000, ageH: 12 },
  ];
  const MODES = [
    ['likes', '① 按点赞数'],
    ['wilson', '② 威尔逊下界（考虑点踩）'],
    ['decay', '③ 点赞率 + 时间衰减'],
  ];
  const FORMULA = {
    likes: '<span class="c">// 最朴素：谁赞多谁在前。问题：早发的评论滚雪球，新的好评论永远上不来</span><br>score = 点赞数',
    wilson: '<span class="c">// 把「赞/(赞+踩)」当成一次抽样，取 95% 置信区间的下界：样本少的打折扣，争议大的往下沉</span><br>' +
      'p = 赞 / (赞 + 踩),  n = 赞 + 踩,  z = 1.96<br>score = (p + z²/2n − z·√(p(1−p)/n + z²/4n²)) / (1 + z²/n)',
    decay: '<span class="c">// 示意公式（B 站真实参数未公开）：看到的人里有多少点了赞，再按发布时间衰减，半衰期可调</span><br>' +
      'score = (点赞 + 1) / (曝光 + 100) × 0.5 ^ (发布小时数 / 半衰期)',
  };
  let mode = 'likes', half = 24;
  const tabs = el('div', { class: 'seg' });
  MODES.forEach(([k, n]) => tabs.append(el('button', { class: k === mode ? 'on' : '', onclick: () => { mode = k; draw(); } }, n)));
  const hIn = el('input', { type: 'range', min: 2, max: 96, value: half });
  const hOut = el('output', {}, half + ' 小时');
  hIn.addEventListener('input', () => { half = +hIn.value; hOut.textContent = half + ' 小时'; draw(); });
  const hLab = el('label', {}, '半衰期', hIn, hOut);
  const list = el('div', { class: 'cmt-list' });
  const formula = el('div', { class: 'formula' });
  root.append(el('div', { class: 'ctrl' }, tabs, hLab), list, formula);

  const rows = new Map();
  C.forEach(c => {
    const r = el('div', { class: 'cmt' },
      el('div', { class: 'rk' }),
      el('div', {}, el('div', { class: 'tx' }, c.text),
        el('div', { class: 'meta' }, `👍 ${U.fmt(c.likes)}　👎 ${U.fmt(c.dislikes)}　曝光 ${U.big(c.views)}　${c.ageH} 小时前`)),
      el('div', { class: 'sc' }));
    rows.set(c.id, r); list.append(r);
  });

  function draw() {
    tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', MODES[i][0] === mode));
    hLab.style.visibility = mode === 'decay' ? 'visible' : 'hidden';
    const ranked = M.rankComments(C, mode, half);
    const first = new Map([...rows].map(([id, r]) => [id, r.getBoundingClientRect().top]));
    ranked.forEach(({ c, score }, i) => {
      const r = rows.get(c.id);
      r.children[0].textContent = i + 1;
      r.children[2].textContent = mode === 'likes' ? `${U.fmt(score)} 赞` : mode === 'wilson' ? `下界 ${score.toFixed(3)}` : `得分 ${(score * 1000).toFixed(2)}`;
      list.append(r);
    });
    // FLIP：从旧位置滑到新位置
    rows.forEach((r, id) => {
      const dy = first.get(id) - r.getBoundingClientRect().top;
      if (!dy) return;
      r.style.transition = 'none'; r.style.transform = `translateY(${dy}px)`;
      void r.offsetHeight;                       // 先让浏览器落实旧位置，再放开过渡
      r.style.transition = ''; r.style.transform = '';
    });
    formula.innerHTML = FORMULA[mode];
  }
  draw();
})();
