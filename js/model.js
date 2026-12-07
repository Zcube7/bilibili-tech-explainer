/* 纯函数模型：页面里所有模拟的计算都放这里，方便单测（node tests/model.test.js）。
 * 数字来源：标「实测」的是 2026-12-07 在网页版实际看到的；标「官方」的出自 B 站技术文章；其余是示意。 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.BiliModel = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ================= 1. 播放 ================= */
  // 实测：同一视频同一清晰度的三种编码码率（kbps）
  const CODEC_KBPS = {
    '480P': { AVC: 394, HEVC: 238, AV1: 211 },
    '360P': { AVC: 262, HEVC: 167, AV1: 150 },
  };
  const AUDIO_KBPS = 66;                                   // 实测最低档音轨
  const DASH_HEADER = { init: [0, 914], index: [915, 4182] }; // 实测：文件开头的「目录」
  const HEADER_BYTES = DASH_HEADER.index[1] + 1;
  const DASH_TRACKS = [
    { q: '360P', kbps: 262, measured: true },
    { q: '480P', kbps: 394, measured: true },
    { q: '720P', kbps: 900, measured: false },
    { q: '1080P', kbps: 1800, measured: false },
  ];

  function savingPct(from, to) { return Math.round((1 - to / from) * 100); }

  // 自动清晰度：选「视频码率 + 音频码率 ≤ 带宽 × 安全系数」里最高的一档
  function pickQuality(tracks, bandwidthKbps, audioKbps, safety) {
    const s = safety == null ? 0.8 : safety;
    let best = 0;
    tracks.forEach((t, i) => { if (t.kbps + audioKbps <= bandwidthKbps * s) best = i; });
    return best;
  }
  function segBytes(kbps, sec) { return Math.round(kbps * 1000 / 8 * sec); }
  // 第 i 段在文件里的字节范围：目录之后按顺序排
  function segRange(kbps, segSec, i) {
    const size = segBytes(kbps, segSec);
    const start = HEADER_BYTES + size * i;
    return [start, start + size - 1];
  }

  /* ================= 2. 弹幕 ================= */
  // 所有滚动弹幕用同样时长横穿屏幕（越长跑得越快）。
  // 新弹幕能进某条轨道 = 上一条的尾巴已完全进屏 + 新弹幕在上一条离屏前追不上它。
  function canEnterTrack(prev, elapsedPrev, W, w, dur, gap) {
    if (!prev) return true;
    const vPrev = (W + prev.w) / dur;
    if (elapsedPrev * vPrev < prev.w + (gap || 0)) return false;
    const vNew = (W + w) / dur;
    const prevLeft = dur - elapsedPrev;
    return W / vNew >= prevLeft;
  }

  // 6 分钟一片：看到第 t 秒时需要哪些分片
  function dmSegmentsNeeded(tSec, segSec) { return Math.floor(tSec / segSec) + 1; }

  // 造一批假弹幕：开头 30 秒集中「打卡」（质量低），中段有个高能点，其余随时间衰减
  function genDanmaku(n, durSec, seed) {
    const r = rng(seed);
    const out = new Array(n);
    const a = 2.2, norm = 1 - Math.exp(-a);
    for (let i = 0; i < n; i++) {
      const u = r();
      let pos, kind, q;
      if (u < 0.3) { pos = r() * 30; kind = 'checkin'; q = r() * 0.35; }
      else if (u < 0.38) { pos = durSec * 0.62 + (r() - 0.5) * 40; kind = 'peak'; q = 0.3 + r() * 0.7; }
      else { pos = -Math.log(1 - r() * norm) / a * durSec; kind = 'normal'; q = Math.pow(r(), 1.3); }
      out[i] = { pos: Math.min(durSec - 0.001, Math.max(0, pos)), sent: r(), q, kind };
    }
    return out;
  }
  // 老办法：整个视频一个池子，上限 cap，按发送时间只留最新的
  function poolByTime(list, cap) {
    if (list.length <= cap) return list.slice();
    return list.slice().sort((x, y) => y.sent - x.sent).slice(0, cap);
  }
  // 新办法：每 bucketSec 秒最多 perBucket 条，按模型分数留高的
  function poolByScore(list, durSec, bucketSec, perBucket) {
    const nb = Math.ceil(durSec / bucketSec);
    const buckets = Array.from({ length: nb }, () => []);
    for (const d of list) buckets[Math.min(nb - 1, Math.floor(d.pos / bucketSec))].push(d);
    const out = [];
    for (const b of buckets) {
      if (b.length > perBucket) b.sort((x, y) => y.q - x.q);
      const k = Math.min(perBucket, b.length);
      for (let i = 0; i < k; i++) out.push(b[i]);
    }
    return out;
  }
  function histogram(list, durSec, bucketSec) {
    const nb = Math.ceil(durSec / bucketSec);
    const h = new Array(nb).fill(0);
    for (const d of list) h[Math.min(nb - 1, Math.floor(d.pos / bucketSec))]++;
    return h;
  }
  function poolStats(list, durSec) {
    const n = list.length;
    let opening = 0, late = 0, qsum = 0;
    for (const d of list) {
      qsum += d.q;
      if (d.pos < 30) opening++;
      if (d.pos >= durSec / 2) late++;
    }
    return {
      n,
      openingShare: n ? opening / n : 0,
      latePerSec: late / (durSec / 2),
      meanQ: n ? qsum / n : 0,
    };
  }

  /* ================= 3. 动态 ================= */
  // 简化模型：只数「写几次 / 读几次」，不算缓存
  function feedCost(p) {
    const k = Math.min(p.bigFollows, p.follows);
    return {
      pull: { bigPost: 1, smallPost: 1, refresh: p.follows },
      push: { bigPost: 1 + p.bigFans, smallPost: 1 + p.smallFans, refresh: 1 },
      hybrid: { bigPost: 1, smallPost: 1 + p.smallFans, refresh: 1 + k },
    };
  }

  /* ================= 4. 推荐（玩具模型） ================= */
  const CATS = [
    { id: 'game', name: '游戏', color: '#7c6cf2', cx: 0.22, cy: 0.25 },
    { id: 'anime', name: '动画', color: '#fb7299', cx: 0.40, cy: 0.14 },
    { id: 'music', name: '音乐', color: '#f59e42', cx: 0.62, cy: 0.18 },
    { id: 'know', name: '知识', color: '#23ade5', cx: 0.80, cy: 0.40 },
    { id: 'tech', name: '科技', color: '#2f80ed', cx: 0.72, cy: 0.66 },
    { id: 'life', name: '生活', color: '#3fb27f', cx: 0.44, cy: 0.80 },
    { id: 'food', name: '美食', color: '#e2574c', cx: 0.22, cy: 0.70 },
    { id: 'sport', name: '运动', color: '#14a3a3', cx: 0.12, cy: 0.48 },
  ];
  const CATALOG_RAW = [
    ['game', '开放世界游戏地图设计拆解', ['拆解', '设计']],
    ['game', '格斗游戏连招教学', ['教学']],
    ['game', '像素风独立游戏试玩', ['实况']],
    ['game', '策略游戏开荒思路', ['教学', '设计']],
    ['game', '竞速游戏全赛道实况', ['实况']],
    ['anime', '年度新番盘点', ['盘点']],
    ['anime', '动画分镜赏析', ['拆解', '设计']],
    ['anime', '手绘逐帧动画制作过程', ['制作']],
    ['anime', '经典动画配乐混剪', ['混剪', '音乐']],
    ['music', '钢琴改编热门旋律', ['演奏']],
    ['music', '吉他弹唱入门教学', ['教学', '演奏']],
    ['music', '乐理入门：和弦是什么', ['教学', '科普']],
    ['music', '年度翻唱合集', ['盘点']],
    ['know', '为什么飞机能飞起来', ['科普']],
    ['know', '十分钟讲清楚通货膨胀', ['科普']],
    ['know', '古代城市是怎么供水的', ['科普', '历史']],
    ['know', '地图投影的秘密', ['科普', '设计']],
    ['know', '睡眠的科学', ['科普', '健康']],
    ['tech', '手机芯片是怎么造出来的', ['科普', '制作']],
    ['tech', '自己组装一台电脑', ['教学', '制作']],
    ['tech', 'AI 画图原理入门', ['科普']],
    ['tech', '拆解一台扫地机器人', ['拆解']],
    ['tech', '新手机上手实测', ['测评']],
    ['life', '租房改造：十平米小屋', ['制作']],
    ['life', '城市骑行 vlog', ['vlog', '健康']],
    ['life', '一周极简生活', ['vlog']],
    ['life', '养猫日常', ['vlog']],
    ['food', '一人食快手晚餐', ['教学']],
    ['food', '街边小吃探店', ['vlog', '测评']],
    ['food', '家常红烧肉做法', ['教学']],
    ['food', '新手烘焙第一个蛋糕', ['教学', '制作']],
    ['sport', '居家健身二十分钟', ['教学', '健康']],
    ['sport', '跑步入门：姿势与呼吸', ['教学', '健康']],
    ['sport', '羽毛球步法教学', ['教学']],
    ['sport', '篮球比赛精彩集锦', ['混剪', '盘点']],
  ];

  function buildCatalog(seed) {
    const r = rng(seed);
    const catMap = Object.fromEntries(CATS.map(c => [c.id, c]));
    return CATALOG_RAW.map(([cat, title, tags], i) => {
      const c = catMap[cat];
      const ang = r() * Math.PI * 2, rad = 0.03 + r() * 0.07;
      return {
        id: i, cat, title, tags: [cat].concat(tags),
        x: Math.min(0.97, Math.max(0.03, c.cx + Math.cos(ang) * rad)),
        y: Math.min(0.97, Math.max(0.03, c.cy + Math.sin(ang) * rad)),
        pop: Math.pow(r(), 1.6),                 // 全站热度
        finish: 0.35 + r() * 0.5,                // 稿件本身的完播潜力
        interact: 0.2 + r() * 0.6,               // 稿件本身的互动潜力（赞投藏）
        dislike: r() * 0.3,                      // 稿件本身招致负反馈的倾向
        noise: r(),
      };
    });
  }

  function jaccard(a, b) {
    const A = new Set(a); let inter = 0;
    for (const x of new Set(b)) if (A.has(x)) inter++;
    return inter / (A.size + new Set(b).size - inter);
  }
  // 「看了 A 的人也看 B」：这里用标签重合度近似共同观看
  function coSim(a, b) { return jaccard(a.tags, b.tags) + (a.cat === b.cat ? 0.25 : 0) + 0.05 * Math.abs(a.noise - b.noise); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function userVector(catalog, footprint) {
    if (!footprint.length) return null;
    let x = 0, y = 0;
    for (const id of footprint) { x += catalog[id].x; y += catalog[id].y; }
    return { x: x / footprint.length, y: y / footprint.length };
  }

  // 多通道召回 → 去重过滤 → 粗排 → 精排 → 重排打散
  function recommend(catalog, st) {
    const fp = st.footprint, seen = new Set(fp.concat(st.shown || []));
    const notCat = new Set(st.notInterested || []);
    const w = st.weights || { finish: 1, interact: 1, dislike: 1 };
    const cand = new Map();
    const add = (it, ch) => {
      if (seen.has(it.id)) return;
      if (!cand.has(it.id)) cand.set(it.id, { it, ch: new Set() });
      cand.get(it.id).ch.add(ch);
    };
    // 通道 1：协同过滤（x2i），每个足迹取 3 个最像的
    for (const id of fp) {
      const src = catalog[id];
      catalog.filter(o => o.id !== id && !seen.has(o.id))
        .sort((a, b) => coSim(src, b) - coSim(src, a))
        .slice(0, 3).forEach(o => add(o, 'x2i'));
    }
    // 通道 2：向量召回，离用户向量最近的 6 个
    const u = userVector(catalog, fp);
    if (u) catalog.filter(o => !seen.has(o.id))
      .sort((a, b) => dist(u, a) - dist(u, b))
      .slice(0, 6).forEach(o => add(o, 'vec'));
    // 通道 3：全站热门 5 个（新用户只有这一路）
    catalog.filter(o => !seen.has(o.id))
      .sort((a, b) => b.pop - a.pop)
      .slice(0, 5).forEach(o => add(o, 'hot'));

    const recalled = [...cand.values()];
    const aff = it => (u ? Math.exp(-dist(u, it) / 0.22) : 0.3);
    // 粗排：简单分数，留 12 个
    const coarse = recalled
      .map(c => ({ ...c, coarse: 0.65 * aff(c.it) + 0.35 * c.it.pop }))
      .sort((a, b) => b.coarse - a.coarse).slice(0, 12);
    // 精排：预测「看完 / 互动 / 负反馈」，按权重加总
    const fine = coarse.map(c => {
      const a = aff(c.it);
      const pFinish = c.it.finish * (0.4 + 0.6 * a);
      const pInteract = c.it.interact * (0.3 + 0.7 * a);
      const pDislike = Math.min(1, c.it.dislike + (notCat.has(c.it.cat) ? 0.6 : 0) + (1 - a) * 0.15);
      const score = w.finish * pFinish + w.interact * pInteract - w.dislike * pDislike;
      return { ...c, pFinish, pInteract, pDislike, score };
    }).sort((a, b) => b.score - a.score);
    const final = scatter(fine, x => x.it.cat, 8);
    return { recalled, coarse, fine, final, user: u };
  }

  // 重排打散：尽量不让相邻两个是同一分区
  function scatter(items, keyFn, n) {
    const pool = items.slice(), out = [];
    while (out.length < n && pool.length) {
      const last = out.length ? keyFn(out[out.length - 1]) : null;
      let idx = pool.findIndex(it => keyFn(it) !== last);
      if (idx < 0) idx = 0;
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }

  /* ================= 5. 评论热评 ================= */
  function wilsonLower(up, down, z) {
    const zz = z == null ? 1.96 : z;
    const n = up + down;
    if (!n) return 0;
    const p = up / n;
    return (p + zz * zz / (2 * n) - zz * Math.sqrt((p * (1 - p) + zz * zz / (4 * n)) / n)) / (1 + zz * zz / n);
  }
  // 示意：平滑后的点赞率 × 时间衰减（半衰期 halfLifeH 小时）
  function decayScore(c, halfLifeH) {
    const rate = (c.likes + 1) / (c.views + 100);
    return rate * Math.pow(0.5, c.ageH / (halfLifeH || 24));
  }
  function rankComments(list, mode, halfLifeH) {
    const f = mode === 'likes' ? c => c.likes
      : mode === 'wilson' ? c => wilsonLower(c.likes, c.dislikes)
      : c => decayScore(c, halfLifeH);
    return list.map(c => ({ c, score: f(c) })).sort((a, b) => b.score - a.score);
  }

  return {
    rng,
    CODEC_KBPS, AUDIO_KBPS, DASH_HEADER, HEADER_BYTES, DASH_TRACKS,
    savingPct, pickQuality, segBytes, segRange,
    canEnterTrack, dmSegmentsNeeded, genDanmaku, poolByTime, poolByScore, histogram, poolStats,
    feedCost,
    CATS, buildCatalog, coSim, userVector, recommend, scatter,
    wilsonLower, decayScore, rankComments,
  };
});
