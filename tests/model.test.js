// 运行：node tests/model.test.js
const assert = require('assert');
const M = require('../js/model.js');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok', name); }

t('AV1 比 AVC 省的比例与实测一致', () => {
  assert.strictEqual(M.savingPct(394, 211), 46);
  assert.strictEqual(M.savingPct(262, 150), 43);
});

t('自动清晰度按带宽选档', () => {
  const tr = M.DASH_TRACKS;
  assert.strictEqual(M.pickQuality(tr, 100, 66), 0);              // 带宽不够也给最低档
  assert.strictEqual(M.pickQuality(tr, 600, 66), 1);              // (394+66)/0.8=575
  assert.strictEqual(M.pickQuality(tr, 1300, 66), 2);             // (900+66)/0.8=1207.5
  assert.strictEqual(M.pickQuality(tr, 2300, 66), 2);             // (1800+66)/0.8=2332.5
  assert.strictEqual(M.pickQuality(tr, 2340, 66), 3);
});

t('分段字节范围紧接在目录之后且首尾相连', () => {
  const r0 = M.segRange(394, 5, 0), r1 = M.segRange(394, 5, 1);
  assert.strictEqual(r0[0], 4183);
  assert.strictEqual(r1[0], r0[1] + 1);
  assert.strictEqual(r0[1] - r0[0] + 1, M.segBytes(394, 5));
});

t('弹幕轨道：尾巴没进屏不能进；短的追不上长的可以进', () => {
  const W = 800, dur = 8;
  assert.strictEqual(M.canEnterTrack(null, 0, W, 100, dur, 10), true);
  assert.strictEqual(M.canEnterTrack({ w: 200 }, 0.5, W, 100, dur, 10), false); // 0.5s*125px/s=62 < 210
  assert.strictEqual(M.canEnterTrack({ w: 200 }, 2, W, 100, dur, 10), true);    // 慢的在后，追不上
  // 前面一条很短（慢），后面一条很长（快），刚进屏就会追上
  assert.strictEqual(M.canEnterTrack({ w: 40 }, 1, W, 600, dur, 10), false);
});

t('弹幕池：老办法开头占比高、后半段稀；新办法后半段保住', () => {
  const D = 900, list = M.genDanmaku(100000, D, 7);
  const old = M.poolByTime(list, 6000), neu = M.poolByScore(list, D, 10, 1000);
  assert.strictEqual(old.length, 6000);
  const so = M.poolStats(old, D), sn = M.poolStats(neu, D), sa = M.poolStats(list, D);
  console.log('   原始', sa, '\n   老', so, '\n   新', sn);
  assert.ok(so.openingShare > 0.25);
  assert.ok(sn.openingShare < so.openingShare / 3);
  assert.ok(sn.latePerSec > so.latePerSec * 8);
  const tail = l => l.filter(d => d.pos >= 720).length;            // 最后 3 分钟不够 1000 条/10 秒，一条不丢
  assert.strictEqual(tail(neu), tail(list));
  M.histogram(neu, D, 10).forEach(c => assert.ok(c <= 1000));
});

t('动态读写次数', () => {
  const c = M.feedCost({ bigFans: 1e6, smallFans: 300, follows: 200, bigFollows: 5 });
  assert.deepStrictEqual(c.pull, { bigPost: 1, smallPost: 1, refresh: 200 });
  assert.deepStrictEqual(c.push, { bigPost: 1000001, smallPost: 301, refresh: 1 });
  assert.deepStrictEqual(c.hybrid, { bigPost: 1, smallPost: 301, refresh: 6 });
});

t('推荐：新用户只有热门一路；有足迹后三路都有，已看过的不出现', () => {
  const cat = M.buildCatalog(3);
  const cold = M.recommend(cat, { footprint: [] });
  assert.ok(cold.recalled.every(c => c.ch.has('hot') && c.ch.size === 1));
  const warm = M.recommend(cat, { footprint: [0, 6, 21] });
  const chs = new Set(warm.recalled.flatMap(c => [...c.ch]));
  assert.deepStrictEqual([...chs].sort(), ['hot', 'vec', 'x2i']);
  assert.ok(warm.final.every(c => ![0, 6, 21].includes(c.it.id)));
  assert.strictEqual(warm.final.length, 8);
  // 换一批：已展示的不再出现
  const again = M.recommend(cat, { footprint: [0, 6, 21], shown: warm.final.map(c => c.it.id) });
  assert.ok(again.final.every(c => !warm.final.some(d => d.it.id === c.it.id)));
});

t('打散：相邻不同分区（能做到时）', () => {
  const items = ['a', 'a', 'a', 'b', 'b', 'c'].map(k => ({ k }));
  const out = M.scatter(items, x => x.k, 6).map(x => x.k).join('');
  assert.ok(!/(.)\1/.test(out.slice(0, 5)), out);
});

t('威尔逊下界：小样本全赞排不过大样本高赞率', () => {
  assert.ok(M.wilsonLower(30, 0) < M.wilsonLower(900, 10));
  assert.ok(M.wilsonLower(5000, 4800) < M.wilsonLower(3000, 60));
  assert.strictEqual(M.wilsonLower(0, 0), 0);
});

console.log(`\n${n} 组全部通过`);
