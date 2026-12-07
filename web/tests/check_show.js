// 图版上标注的排法（show.js 里的 layoutCallouts）：纯计算，不开浏览器。
// 用法: node check_show.js
'use strict';
const path = require('path');
const S = require(path.join(__dirname, '..', 'src', 'show.js'));
let checks = 0, fails = 0;
function ok(cond, msg) { checks++; if (!cond) { fails++; console.log('  FAIL: ' + msg); } else console.log('  ok  ' + msg); }

/** 排好的结果自洽：同一条空里的方块不挤在一起、不出画面、引线落在方块底边上 */
function sane(items, W, lay, gap) {
  const bad = [];
  lay.placed.forEach(function (p) {
    if (p.left < -1e-9 || p.left + p.w > W + 1e-9) bad.push('出界 #' + p.i);
    if (p.x !== items[p.i].x) bad.push('引线挪了 #' + p.i);
    if (p.x < p.left + 6 - 0.01 || p.x > p.left + p.w - 6 + 0.01) bad.push('引线不在方块底边上 #' + p.i);
  });
  lay.placed.forEach(function (a, i) {
    lay.placed.forEach(function (b, j) {
      if (j <= i || a.band !== b.band) return;
      if (a.left < b.left + b.w + gap && b.left < a.left + a.w + gap) bad.push('挤在一起 #' + a.i + ' #' + b.i);
    });
  });
  const seen = {};
  lay.placed.forEach(function (p) { seen[p.i] = 1; });
  lay.dropped.forEach(function (i) { seen[i] = (seen[i] || 0) + 1; });
  for (let i = 0; i < items.length; i++) if (seen[i] !== 1) bad.push('没排也没放弃 / 重复 #' + i);
  return bad;
}

console.log('1. 一般情况');
{
  const W = 900, items = [{ x: 300, w: 140 }, { x: 320, w: 150, prefer: 'bottom' }, { x: 700, w: 130 }, { x: 60, w: 120 }, { x: 880, w: 120 }];
  const lay = S.layoutCallouts(items, W);
  const bad = sane(items, W, lay, 14);
  ok(bad.length === 0, '方块不重叠、不出界、引线没挪：' + (bad.join('；') || '都对'));
  ok(lay.dropped.length === 0 && lay.placed.length === 5, '五条都排进去了');
  const p1 = lay.placed.filter(p => p.i === 1)[0];
  ok(p1 && p1.band === 'bottom', '想放下面的那条放在下面');
  const p3 = lay.placed.filter(p => p.i === 3)[0], p4 = lay.placed.filter(p => p.i === 4)[0];
  ok(p3.left === 60 - 6 && p4.left + p4.w === 880 + 6, '字默认往引线右边排；靠右边放不下时改往左排');
}

console.log('2. 挤不下时从最不要紧的开始放弃');
{
  const W = 600, items = [];
  for (let i = 0; i < 9; i++) items.push({ x: 280 + i * 5, w: 150 });
  const lay = S.layoutCallouts(items, W);
  const bad = sane(items, W, lay, 14);
  ok(bad.length === 0, '还是不重叠：' + (bad.join('；') || '都对'));
  ok(lay.placed.length >= 2 && lay.placed.length <= 4 && lay.placed.some(p => p.i === 0) && lay.placed.some(p => p.i === 1),
    '排进去 ' + lay.placed.length + ' 条，最要紧的两条一定在');
  ok(lay.dropped.every(function (i, k) { return k === 0 || i > lay.dropped[k - 1]; }) && lay.dropped[0] >= 2, '放弃的是后面几条：' + lay.dropped.join(','));
  ok(JSON.stringify(S.layoutCallouts(items, W)) === JSON.stringify(lay), '同样的输入，结果每次一样');
}

console.log('3. 方块比画面还宽');
{
  const lay = S.layoutCallouts([{ x: 50, w: 200 }], 120);
  ok(lay.placed.length === 0 && lay.dropped[0] === 0, '放不下就放进图例');
}

console.log('\n' + (fails ? fails + ' 项不对' : '全部通过') + '（共 ' + checks + ' 项检查）');
process.exit(fails ? 1 : 0);
