// 用无头 Chrome 打开拼好的单文件页面，走一遍主要功能并截图。
// 用法: node browser_test.js <html 路径> <data 目录> <输出目录>
// 页面是一张往下排的纸：图版（q0）+ 五行（q1~q5）+ 四扇门。截图按节截视口，不截整页长图。
'use strict';
const { launch } = require('./cdp.js');
const fs = require('fs');
const path = require('path');

const [htmlPath, dataDir, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const TR = require(path.join(path.dirname(htmlPath), 'src', 'core.js'));
const results = [];
function note(name, okFlag, detail) { results.push({ name, ok: !!okFlag, detail }); console.log((okFlag ? 'PASS ' : 'FAIL ') + name + (detail ? '  -> ' + detail : '')); }

// 页面里用的几段检查
const RADIUS_JS = `(function () { var all = document.querySelectorAll('*'), mx = 0, who = '', ks = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'];
  for (var i = 0; i < all.length; i++) { var cs = getComputedStyle(all[i]); for (var k = 0; k < 4; k++) { var parts = String(cs[ks[k]]).split(' ');
    for (var j = 0; j < parts.length; j++) { var v = /%/.test(parts[j]) ? 9999 : parseFloat(parts[j]) || 0; if (v > mx) { mx = v; who = all[i].tagName + '.' + all[i].className; } } } }
  return { max: mx, who: who, n: all.length }; })()`;
const FLAT_JS = `(function () { var all = document.querySelectorAll('*'), bad = [];
  for (var i = 0; i < all.length; i++) { var cs = getComputedStyle(all[i]);
    if ((cs.boxShadow && cs.boxShadow !== 'none') || /gradient/.test(cs.backgroundImage) || (cs.textShadow && cs.textShadow !== 'none') || (cs.filter && cs.filter !== 'none')) bad.push(all[i].tagName + '.' + all[i].getAttribute('class')); }
  return { n: all.length, bad: bad.slice(0, 6) }; })()`;
// 画布上画了东西没有：画布是透明的，数不透明、又不是纸色的像素
const DRAWN_FN = `function drawn(c) { if (!c || c.style.display === 'none' || c.offsetParent === null || c.width < 100) return false;
  var d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = 0;
  for (var k = 0; k < d.length; k += 4 * 97) if (d[k + 3] > 40 && (d[k] < 240 || d[k + 1] < 236 || d[k + 2] < 228)) n++; return n >= 30; }`;
const OVERFLOW = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

(async () => {
  const b = await launch({ width: 1440, height: 1000 });
  const go = async id => { await b.eval(`TRApp.go('${id}')`); await b.sleep(id === 'q4' ? 1200 : 500); };
  const shotAt = async (id, file) => { await b.eval(`TRApp.go('${id}')`); await b.sleep(350); await b.shot(path.join(outDir, file)); };
  const openFolds = sec => b.eval(`(function () { var f = document.querySelectorAll('#${sec} button.fold'), n = 0; for (var i = 0; i < f.length; i++) if (f[i].getAttribute('aria-expanded') !== 'true') { f[i].click(); n++; } return n; })()`);
  const tbl = id => b.eval(`[].map.call(document.getElementById('${id}').rows, function (r) { return [].map.call(r.cells, function (c) { return c.innerText; }); })`);
  const cap = id => b.eval(`(function () { var c = document.querySelector('#${id} caption'); return c ? c.innerText : ''; })()`);
  const drawn = id => b.eval(`(function () { ${DRAWN_FN} return drawn(document.getElementById('${id}')); })()`);
  const pickFocus = q => b.eval(`(function () { TRApp.combos.focus.open(true); TRApp.combos.focus.search(${JSON.stringify(q)}); TRApp.combos.focus.pick(0); return TRApp.focus().name; })()`);
  try {
    await b.goto('file:///' + htmlPath.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace('%3A', ':'));
    console.log('UA: ' + await b.eval('navigator.userAgent'));
    note('页面载入后没有脚本错误', b.logs.filter(l => /EXCEPTION|console\.error/.test(l)).length === 0, b.logs.join(' | '));

    // ---- 首页：空的图版、三步开始、使用说明 ----
    const land = await b.eval(`(function () { function vis(id) { var e = document.getElementById(id); return !!e && e.offsetParent !== null && e.getBoundingClientRect().height > 0; }
      return { body: document.body.className, invite: vis('invite'), howto: vis('howto'), guide: vis('guide'), plate: vis('plateFig'), answer: vis('answer'),
        rows: [].filter.call(document.querySelectorAll('.row[data-sec]'), function (r) { return r.offsetParent !== null; }).length, thumb: getComputedStyle(document.getElementById('thumb')).display,
        steps: document.querySelectorAll('#howto ol.guide li').length, qs: document.querySelectorAll('#guide .qlist a').length, guideLen: document.getElementById('guide').innerText.length }; })()`);
    note('首页：一张空的图版邀请拖文件进来，右边是三步开始，下面摊着使用说明；拇指索引和五行都藏着',
      land.body === 'empty' && land.invite && land.howto && land.guide && !land.plate && !land.answer && land.rows === 0 && land.thumb === 'none' && land.steps === 3 && land.qs === 5 && land.guideLen > 800, JSON.stringify(land));
    const r0 = await b.eval(RADIUS_JS); note('设计：直角，没有圆角（首页）', r0.max === 0 && r0.n > 100, JSON.stringify(r0));
    const flat0 = await b.eval(FLAT_JS); note('设计：纯色平涂，没有渐变、阴影、滤镜（首页）', flat0.n > 100 && flat0.bad.length === 0, JSON.stringify(flat0));
    const fonts = await b.eval(`(function () { return { body: getComputedStyle(document.body).fontFamily, num: getComputedStyle(document.querySelector('.bignum')).fontFamily, bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color, band: getComputedStyle(document.querySelector('header.band')).backgroundColor }; })()`);
    note('首页：顶栏贴着页面最上沿', (await b.eval(`document.querySelector('header.band').getBoundingClientRect().top`)) === 0);
    note('设计：正文用系统自带的中文黑体，大数字用 Bahnschrift 一类的窄体；纸色的底、墨色的字和横条',
      /^"Source Han Sans SC"/.test(fonts.body) && /^Bahnschrift/.test(fonts.num) && fonts.bg === 'rgb(251, 248, 241)' && fonts.ink === 'rgb(43, 40, 35)' && fonts.band === 'rgb(43, 40, 35)', JSON.stringify(fonts));
    await b.shot(path.join(outDir, '00_landing.png'));
    await b.shot(path.join(outDir, '00_landing_full.png'), { full: true });

    // ---- 载入 5 个真实 GPX ----
    const gpx = fs.readdirSync(dataDir).filter(f => /\.gpx$/i.test(f)).map(f => path.join(dataDir, f));
    const T5 = gpx.map(f => TR.buildTrack(TR.parseTrackFile(fs.readFileSync(f, 'utf8')).tracks[0])).sort((p, q) => p.startMs - q.startMs);
    await b.setFiles('#inFiles', gpx);
    await b.waitFor('window.TRApp.state.tracks.length === 5', 60000);
    await b.sleep(700);
    const ld = await b.eval(`(function () { var f = TRApp.focus(), t = TRApp.state.tracks; return { body: document.body.className, focus: f.name, isLast: f === t[t.length - 1], thumb: document.querySelectorAll('#thumb a').length,
      on: (document.querySelector('#thumb a.on') || {}).getAttribute ? document.querySelector('#thumb a.on').getAttribute('data-go') : '', status: document.getElementById('status').innerText, n: document.getElementById('nTracks').innerText }; })()`);
    note('5 个 GPX 全部载入：「这一场」默认是最近的一场，拇指索引出来了，停在 00 全景', ld.body === 'has' && ld.isLast && ld.thumb === 6 && ld.on === 'q0' && ld.n === '5', JSON.stringify(ld));
    console.log('轨迹: ' + JSON.stringify(await b.eval(`TRApp.state.tracks.map(function (e) { return e.name + ' | ' + e.info + ' | ' + e.color; })`)));

    // ---- 图版：答案栏、赛道条外面的标注、路线上的编号 ----
    const last = T5[4];
    const ans = await b.eval(`(function () { var dd = [].map.call(document.querySelectorAll('#aOthers dt'), function (x) { return x.innerText; });
      var a = document.getElementById('answer'), cs = getComputedStyle(a);
      return { key: document.getElementById('aKey').innerText, big: document.getElementById('aBig').innerText, sub: document.getElementById('aSub').innerText, dt: dd,
        line: cs.borderTopWidth + ' ' + cs.borderTopColor, sticky: cs.position, bigPx: parseFloat(getComputedStyle(document.getElementById('aBig')).fontSize) }; })()`);
    const clock = s => { s = Math.round(s); return Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
    note('答案栏：顶上一道 3 像素朱砂线、贴着不走；特大号的完赛用时，下面距离和爬升，再下面一排数',
      ans.key === '完赛用时' && ans.big === clock(last.stats.elapsed) && ans.sub.indexOf((last.stats.dist / 1000).toFixed(2) + ' km') === 0 && ans.dt.join() === '等效配速,ITRA 估分,移动时间,停留,平均心率' &&
      ans.line === '3px rgb(210, 60, 28)' && ans.sticky === 'sticky' && ans.bigPx >= 60, JSON.stringify(ans));
    const pl = await b.eval(`(function () { var c = document.getElementById('cPlate'), co = c._callouts, items = TRApp.state.play.items, bad = [];
      co.placed.forEach(function (a, i) { if (a.x < a.left + 5.9 || a.x > a.left + a.w - 5.9) bad.push('引线 ' + a.n); co.placed.forEach(function (q, j) { if (j > i && q.band === a.band && a.left < q.left + q.w + 14 && q.left < a.left + a.w + 14) bad.push('重叠 ' + a.n + '/' + q.n); }); if (a.left < 0 || a.left + a.w > c.clientWidth) bad.push('出界 ' + a.n); });
      return { n: items.length, placed: co.placed.map(function (q) { return q.n + q.band[0] + ':' + q.key; }), dropped: co.dropped.map(function (q) { return q.n + ':' + q.key; }), bad: bad,
        key: document.querySelectorAll('#plateKey li').length, h: c.clientHeight, w: c.clientWidth }; })()`);
    note('图版：赛道条上下两条空里排着编号标注（' + pl.placed.join('、') + '），互不重叠、引线落在方块底边上；摆不下的进了图例',
      pl.placed.length >= 4 && pl.placed.length + pl.dropped.length === pl.n && pl.bad.length === 0 && pl.key === 1 + pl.dropped.length && pl.placed[0].indexOf('1') === 0, JSON.stringify(pl));
    const hl = TR.highlights(last, {});
    note('标注的内容就是这一场的「最慢的一公里」「停得最久」「最大的爬坡」「最高点」……', await b.eval(`TRApp.state.play.items.map(function (x) { return x.key; }).join()`).then(k => ['slow', 'stop', 'climb', 'top'].every(x => k.indexOf(x) >= 0)), hl.map(h => h.term + ' ' + h.value).join(' / '));
    note('图版：路线图和赛道条都画出来了', (await drawn('cPlayRoute')) && (await drawn('cPlate')));
    await b.shot(path.join(outDir, '1_plate.png'));

    // ---- 回放：播放、空格暂停、点赛道条跳过去、分享图 ----
    {
      const pl0 = await b.eval(`(function () { var s = TRApp.state.play; return { frac: s.frac, cells: document.querySelectorAll('#playNow .pn').length, playing: s.playing, t: document.getElementById('pnT').innerText, d: document.getElementById('pnD').innerText, label: document.getElementById('btnPlay').innerText }; })()`);
      note('回放：停在起点，七格读数都在', pl0.frac === 0 && pl0.cells === 7 && !pl0.playing && pl0.t === '0:00:00' && /^0\.00/.test(pl0.d) && /播放/.test(pl0.label), JSON.stringify(pl0));
      await b.click('#btnPlay');
      await b.sleep(1200);
      const pl1 = await b.eval(`(function () { var s = TRApp.state.play; return { frac: s.frac, playing: s.playing, label: document.getElementById('btnPlay').innerText, t: document.getElementById('pnT').innerText, d: document.getElementById('pnD').innerText }; })()`);
      note('回放：点播放，进度自己往前走，按钮变成暂停，读数跟着变', pl1.frac > 0.005 && pl1.frac < 0.9 && pl1.playing && /暂停/.test(pl1.label) && pl1.t !== pl0.t && pl1.d !== pl0.d, JSON.stringify(pl1));
      note('图版上的回放按「整场多少秒播完」走：默认 20 秒，放了 1.2 秒走到 ' + (pl1.frac * 100).toFixed(1) + '%', (await b.eval(`document.getElementById('selDur').value`)) === '20' && pl1.frac > 0.035 && pl1.frac < 0.1);
      const sp = await b.eval(`(function () { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true })); return { playing: TRApp.state.play.playing, label: document.getElementById('btnPlay').innerText }; })()`);
      note('回放：空格键暂停', !sp.playing && /播放/.test(sp.label), JSON.stringify(sp));
      const sk = await b.eval(`(function () { var c = document.getElementById('cPlate'), L = c._strip, r = c.getBoundingClientRect(); return { x: r.left + L.x0 + (L.x1 - L.x0) * 0.8, y: r.top + (L.y0 + L.y1) / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sk.x, y: sk.y, button: 'left', clickCount: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sk.x, y: sk.y, button: 'left', clickCount: 1 });
      await b.sleep(250);
      const sk2 = await b.eval(`(function () { var s = TRApp.state.play, e = TRApp.focus(); return { frac: s.frac, d: parseFloat(document.getElementById('pnD').innerText), dist: e.tr.stats.dist / 1000 }; })()`);
      note('回放：点赛道条 80% 的位置，读数跳到那一段（' + sk2.d.toFixed(2) + ' / ' + sk2.dist.toFixed(2) + ' km）', Math.abs(sk2.d / sk2.dist - 0.8) < 0.03 && sk2.frac > 0.5 && sk2.frac < 1, JSON.stringify(sk2));
      const cd = await b.eval(`(function () { var c = TRApp.cardCanvas(); if (!c) return null; var d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = 0;
        for (var k = 0; k < d.length; k += 4 * 997) if (d[k] < 235 || d[k + 1] < 230 || d[k + 2] < 225) n++; return { w: c.width, h: c.height, n: n, corner: [].slice.call(c.getContext('2d').getImageData(5, 5, 1, 1).data) }; })()`);
      note('分享图：1080×1350 的纸色卡片，上面画了路线、赛道条和数字', !!cd && cd.w === 1080 && cd.h === 1350 && cd.n > 100 && cd.corner.slice(0, 3).join() === '251,248,241', JSON.stringify(cd));

      // 立体视角：能拖动转，回正，切回平面
      await b.click('.seg button[data-view="3d"]');
      await b.sleep(300);
      const v0 = await b.eval(`(function () { var p = TRApp.state.play; return { view: p.view, cam: p.v3 ? p.v3.camera() : null, exag: document.getElementById('lblExag').style.display !== 'none' }; })()`);
      note('立体：点「立体」换成 3D 视角，海拔夸张和「回正」出来了', v0.view === '3d' && !!v0.cam && v0.cam.pitch > 0.5 && v0.exag && await drawn('cPlayRoute'), JSON.stringify(v0));
      const cbox = await b.eval(`(function () { var r = document.getElementById('cPlayRoute').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cbox.x, y: cbox.y, button: 'left', clickCount: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cbox.x + 120, y: cbox.y - 40, button: 'left' });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cbox.x + 120, y: cbox.y - 40, button: 'left', clickCount: 1 });
      await b.sleep(250);
      const v1 = await b.eval(`TRApp.state.play.v3.camera()`);
      note('立体：横向拖动转视角、上下拖动改俯角', Math.abs(v1.az - v0.cam.az) > 0.3 && v1.pitch < v0.cam.pitch - 0.1, JSON.stringify([v0.cam.az.toFixed(2) + '->' + v1.az.toFixed(2), v0.cam.pitch.toFixed(2) + '->' + v1.pitch.toFixed(2)]));
      await b.shot(path.join(outDir, '1_plate_3d.png'));
      await b.click('#btnViewReset');
      await b.sleep(200);
      const v2 = await b.eval(`TRApp.state.play.v3.camera()`);
      note('立体：点「回正」回到默认角度', Math.abs(v2.az - (-0.4)) < 1e-6 && Math.abs(v2.pitch - 0.72) < 1e-6, JSON.stringify(v2));
      await b.click('.seg button[data-view="2d"]');
      await b.sleep(300);
      note('切回平面：3D 收起来，路线照样画出来', await b.eval(`TRApp.state.play.view === '2d' && !TRApp.state.play.v3`) && await drawn('cPlayRoute'));
    }

    // ---- 换「这一场」：◀ ▶ 和搜索 ----
    {
      await b.click('#btnPrev');
      await b.sleep(500);
      const f1 = await b.eval(`(function () { return { name: TRApp.focus().name, big: document.getElementById('aBig').innerText, next: document.getElementById('btnNext').disabled, frac: TRApp.state.play.frac }; })()`);
      note('◀ 换到上一场：答案栏、回放都跟着换', f1.big === clock(T5[3].stats.elapsed) && !f1.next && f1.frac === 0, JSON.stringify(f1));
      const nm = await pickFocus('251116');
      await b.sleep(400);
      note('点开「这一场」的名字搜 251116 也能换', /251116/.test(nm) && (await b.eval(`document.getElementById('aBig').innerText`)) === clock(T5[1].stats.elapsed), nm);
    }

    // ---- 往下五行：大字答案、图都画了、折起来的凭据点开才画 ----
    const allCaps = [], noCap = [];
    for (const sec of ['q1', 'q2', 'q3', 'q4']) {
      await go(sec);
      const before = await b.eval(`(function () { ${DRAWN_FN} var c = document.querySelectorAll('#${sec} canvas'), n = 0, k = 0; for (var i = 0; i < c.length; i++) { if (c[i].offsetParent === null) continue; k++; if (drawn(c[i])) n++; } return { shown: k, drawn: n, big: document.querySelector('#${sec} .big').innerText.replace(/\\n/g, ' '), say: document.querySelector('#${sec} .say').innerText.replace(/\\n/g, ' '), on: document.querySelector('#thumb a.on').getAttribute('data-go') }; })()`);
      note('第 ' + sec.slice(1) + ' 行：大字答案「' + before.big.slice(0, 40) + '」，露在外面的图都画了，拇指索引跟到这一行', before.shown >= 2 && before.drawn === before.shown && before.big.length > 4 && before.say.length > 8 && before.on === sec, JSON.stringify(before));
      await b.shot(path.join(outDir, `2_${sec}.png`));
      const n = await openFolds(sec);
      await b.sleep(sec === 'q4' ? 1500 : 600);
      const after = await b.eval(`(function () { ${DRAWN_FN} var c = document.querySelectorAll('#${sec} canvas'), out = []; for (var i = 0; i < c.length; i++) { if (c[i].offsetParent === null) continue; out.push(c[i].id + (drawn(c[i]) ? '' : ':BLANK')); }
        var tb = document.querySelectorAll('#${sec} table.data'), caps = [], no = []; for (i = 0; i < tb.length; i++) { if (!tb[i].rows.length || tb[i].offsetParent === null) continue; var cp = tb[i].querySelector('caption'), tx = cp ? cp.innerText.replace(/\\s+/g, ' ') : ''; if (tx.length >= 4 && tb[i].firstElementChild === cp) caps.push(tx); else no.push(tb[i].id); }
        return { canv: out, caps: caps, no: no }; })()`);
      note('第 ' + sec.slice(1) + ' 行：点开 ' + n + ' 处折起来的凭据，里面的图也画出来了', n >= 2 && after.canv.every(c => !/BLANK/.test(c)), after.canv.join(', '));
      after.caps.forEach(c => allCaps.push(sec + '：' + c)); after.no.forEach(c => noCap.push(sec + ' ' + c));
    }
    note('每张表格都有标题', allCaps.length >= 15 && noCap.length === 0, allCaps.length + ' 张；缺标题: ' + JSON.stringify(noCap));
    console.log('表格标题: ' + JSON.stringify(allCaps, null, 1));

    // 01：时间花在哪的色条，四份加起来是 100%
    const ts = await b.eval(`(function () { var d = document.querySelectorAll('#timeShare .bar4 div'), w = 0, all = document.querySelector('#timeShare .bar4').clientWidth; for (var i = 0; i < d.length; i++) w += d[i].getBoundingClientRect().width;
      return { n: d.length, fill: Math.round(w), all: all, lab: document.querySelector('#timeShare .lab').innerText.replace(/\\n/g, ' ') }; })()`);
    note('01：时间花在哪是一根按比例分开的色条，上坡、平路、下坡、停留四份正好排满', ts.n === 4 && Math.abs(ts.fill - ts.all) <= 2, JSON.stringify(ts));
    const gb = await b.eval(`[].map.call(document.querySelectorAll('#gradeBand div'), function (x) { return x.innerText.replace(/\\n/g, ' '); })`);
    const bs1 = TR.bucketStats(TR.gradeSamples(T5[1]));
    note('03：各坡度档的配速一档一格，和这一场的坡度表对得上', gb.length === 5 && gb.every((t, k) => t.indexOf(bs1.buckets[k].pace ? TR.fmtPace(bs1.buckets[k].pace) : '--') > 0), JSON.stringify(gb));

    // ---- 心率、步频、步幅：文件里有就进表格和图 ----
    {
      const runCols = await b.eval(`(function () { ${DRAWN_FN}
        function head(id) { return [].map.call(document.getElementById(id).rows[0].cells, function (c) { return c.innerText; }); }
        function row(id, r) { return [].map.call(document.getElementById(id).rows[r].cells, function (c) { return c.innerText; }); }
        function dr(id) { return drawn(document.getElementById(id)); }
        var out = {}, oh = head('tOverview'), or = row('tOverview', 1); out.ov = [or[oh.indexOf('步频')], or[oh.indexOf('步幅')]];
        var sh = head('tSplits'), s1 = row('tSplits', 1); out.sp = [sh.slice(-3).join(','), s1[sh.indexOf('步频')], s1[sh.indexOf('步幅')]];
        out.profile = [dr('cCad'), dr('cStride')]; out.grade = [dr('cG5'), dr('cG6')];
        var gh = head('tSegs'), g1 = row('tSegs', 1), kh = head('tCks'), k1 = row('tCks', 1);
        out.seg = [gh.slice(-3).join(','), g1.slice(-3).join(' | ')]; out.ck = [kh.slice(-3).join(','), k1.slice(-3).join(' | ')];
        out.route = [dr('cRouteHr'), dr('cRouteCad'), dr('cRouteStride')]; out.sum = document.getElementById('routeSummary').innerText;
        return out; })()`);
      const pairRe = /^\d{2,3} \/ \d{2,3} \| \d{2,3} \/ \d{2,3} \| \d\.\d\d \/ \d\.\d\d$/;
      note('各场汇总和每公里分段里有步频、步幅', /^\d{3} 步\/分$/.test(runCols.ov[0]) && /^0\.\d\d 米$/.test(runCols.ov[1]) && runCols.sp[0] === '平均心率,步频,步幅' && /^\d{2,3}$/.test(runCols.sp[1]) && /^\d\.\d\d$/.test(runCols.sp[2]), JSON.stringify([runCols.ov, runCols.sp]));
      note('沿途的图、坡度的图里画出了步频和步幅', runCols.profile.concat(runCols.grade).every(Boolean), JSON.stringify([runCols.profile, runCols.grade]));
      note('和对照比：两张表都有两边的心率、步频、步幅，并画出沿路线的三张图', runCols.seg[0] === '心率 A / B,步频 A / B,步幅 A / B' && pairRe.test(runCols.seg[1]) && runCols.ck[0] === runCols.seg[0] && pairRe.test(runCols.ck[1]) && runCols.route.every(Boolean) && /平均心率 A \d+ \/ B \d+，步频 A \d+ \/ B \d+ 步\/分，步幅 A \d\.\d\d \/ B \d\.\d\d 米/.test(runCols.sum),
        JSON.stringify([runCols.seg, runCols.ck, runCols.route]) + ' ' + runCols.sum.slice(-60));
    }

    // ---- 04：对照默认是离这一场最近的那场；时间差按坡度拆开 ----
    {
      const sg = (v, d) => (v > 0 ? '+' : '') + v.toFixed(d);
      const pair = await b.eval(`({ a: TRApp.focus().name, b: TRApp.combos.b.text(), list: TRApp.combos.b.items().map(function (x) { return x.name + ' / ' + x.sub; }), big: document.getElementById('a4').innerText.replace(/\\n/g, ' ') })`);
      note('04：这一场是 A，对照默认取中心点最近的那一场，大字是公共路段上的快慢', /251116/.test(pair.a) && /2603/.test(pair.b) && /这一场比对照(快|慢)/.test(pair.big), JSON.stringify(pair));
      const ta = await tbl('tAttr'), A5 = T5[1], B5 = T5[2];
      const at = TR.sameRoute(A5, B5, TR.matchSequential(A5, B5, TR.buildGrid(B5)), 1).attr, mins = c => parseFloat(c);
      const bandSum = ta.slice(1, 6).reduce((s, r) => s + mins(r[6]), 0);
      note('04：时间差按坡度拆开，各档相加等于移动时间之差', ta.length === 9 && ta.slice(1).map(r => r[0]).join() === TR.BUCKETS.map(x => x.name).concat(['移动时间合计', '停留', '总用时']).join() &&
        ta[1][6] === sg((at.bands[0].mB - at.bands[0].mA) / 60, 1) + ' 分' && Math.abs(bandSum - mins(ta[6][6])) <= 0.31 && Math.abs(mins(ta[6][6]) + mins(ta[7][6]) - mins(ta[8][6])) <= 0.16 && ta[8][2] === TR.fmtHms(at.elA) && await drawn('cAttr'),
        ta.slice(1).map(r => r[0].split(' ')[0] + ' ' + r[6]).join('，') + '；五档相加 ' + bandSum.toFixed(1));
      note('04：只匹配了这一场和对照这一对', (await b.eval(`Object.keys(TRApp.state.matches).length`)) <= 4, await b.eval(`Object.keys(TRApp.state.matches).join(' ')`));
      await shotAt('q4', '2_q4_open.png');

      // 带搜索的下拉栏：点开、输入关键字、点选（对照）
      await b.click('#selB .combo-btn');
      await b.sleep(150);
      note('下拉栏点开后出现搜索框和全部选项', await b.eval(`document.querySelector('#selB .combo-pop').style.display !== 'none' && document.querySelectorAll('#selB .combo-item').length === 4 && document.activeElement === document.querySelector('#selB .combo-search')`));
      await b.shot(path.join(outDir, '3_combo_open.png'));
      await b.eval(`(function () { var i = document.querySelector('#selB .combo-search'); i.value = '澜跑'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await b.sleep(150);
      const hits = await b.eval(`[].map.call(document.querySelectorAll('#selB .combo-item'), function (x) { return x.innerText.replace(/\\s+/g, ' '); })`);
      note('输入关键字后只剩匹配的选项', hits.length === 1 && /澜跑/.test(hits[0]), JSON.stringify(hits));
      await b.click('#selB .combo-item');
      await b.sleep(900);
      const after = await b.eval(`({ b: TRApp.combos.b.text(), popup: document.querySelector('#selB .combo-pop').style.display, sum: document.getElementById('cmpSummary').innerText })`);
      note('换了对照，下面跟着更新', /澜跑/.test(after.b) && after.popup === 'none' && after.sum.indexOf(after.b) >= 0, JSON.stringify(after));
      await b.eval(`(function () { var i = document.querySelector('#selB .combo-search'); document.querySelector('#selB .combo-btn').click(); i.value = '不存在的名字'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      note('搜不到时有提示', /没有匹配/.test(await b.eval(`document.querySelector('#selB .combo-list').innerText`)));
      await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 5, y: 300, button: 'left', clickCount: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 300, button: 'left', clickCount: 1 });
      note('点下拉栏外面会收起', await b.eval(`document.querySelector('#selB .combo-pop').style.display === 'none'`));
      // 澜跑和 FUGA 不是一条路线：重合不到 80%，不显示按坡度拆开的时间差
      await pickFocus('澜跑');
      await b.sleep(400);
      await go('q4');
      const lf = await b.eval(`({ b: TRApp.combos.b.text(), t: (function () { var t = document.getElementById('tAttr'), c = document.getElementById('cAttr'); return (t.rows.length === 0 || t.offsetParent === null) && (c.style.display === 'none' || c.offsetParent === null); })(), sum: document.getElementById('routeSummary').innerText.slice(0, 60) })`);
      note('这一场换成澜跑：对照跟着换成离它最近的 FUGA；路线重合不到 80% 时不拆时间差', /FUGA/.test(lf.b) && lf.t, JSON.stringify(lf));
    }

    // ---- 和基准场比、爬坡耐力、上下坡、掉速点、后半程对前半程 ----
    {
      const sg = (v, d) => (v > 0 ? '+' : '') + v.toFixed(d);
      await pickFocus('251019');
      await b.sleep(300);
      await go('q4');
      const items = T5.map(t => TR.perfItems(t));
      const scores = base => T5.map((t, i) => TR.perfIndex(items[i], items[base]).score.toFixed(0));
      let ixT = await tbl('tIndex');
      note('和基准场比：没挑过基准场时拿「这一场」当 100，五项各带百分数', ixT.length === 6 && ixT[0].join() === '轨迹,综合,等效速度,上坡爬升速率,平路速度,下坡速度,后半程保持' && /（基准）/.test(ixT[1][0]) && ixT.slice(1).map(r => r[1]).join() === scores(0).join() && ixT[1].slice(2).every(c => /（100）$/.test(c)) && ixT[3][2] === items[2][0].toFixed(1) + ' ekm/h（' + (items[2][0] / items[0][0] * 100).toFixed(0) + '）',
        '综合 ' + ixT.slice(1).map(r => r[1]).join(' / '));
      await b.eval(`(function () { TRApp.combos.base.open(true); TRApp.combos.base.search('251116'); TRApp.combos.base.pick(0); })()`);
      await b.sleep(200);
      ixT = await tbl('tIndex');
      const s1 = scores(1);
      note('换一个基准场，各场按新的基准重算', /251116/.test(await cap('tIndex')) && /（基准）/.test(ixT[2][0]) && ixT.slice(1).map(r => r[1]).join() === s1.join() && s1[1] === '100', '综合 ' + ixT.slice(1).map(r => r[1]).join(' / '));
      await b.eval(`(function () { var cb = document.querySelectorAll('#trackTable .t-vis')[2]; cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await go('q4');
      ixT = await tbl('tIndex');
      note('取消勾选别的轨迹，其余各场的数字不变', ixT.length === 5 && ixT.slice(1).map(r => r[1]).join() === s1.filter((v, i) => i !== 2).join(), '综合 ' + ixT.slice(1).map(r => r[1]).join(' / '));
      await b.eval(`(function () { var cb = document.querySelectorAll('#trackTable .t-vis')[2]; cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await b.sleep(300);

      await go('q3');
      const cl = await tbl('tClimb'), cb0 = TR.climbBest(T5[0]);
      note('03：爬坡耐力表和图', cl.length === 6 && cl[0].slice(1).join() === '升高 50 米,升高 100 米,升高 200 米,升高 300 米,升高 500 米' && cl[1][1].indexOf(cb0[0].vam.toFixed(0) + ' m/h（') === 0 && cl[1][5].indexOf(cb0[4].vam.toFixed(0) + ' m/h（') === 0 &&
        cl.slice(1).filter(r => r[5] === '--').length === T5.filter(t => !TR.climbBest(t)[4]).length && await drawn('cClimb'), cl.slice(1).map(r => r[0] + ' ' + r.slice(1).map(c => c.split('（')[0]).join(' / ')).join('；'));
      const tt = await tbl('tTerr'), ts0 = TR.terrainSegs(T5[0]), pct = c => parseFloat(/（(\d+)%）/.exec(c)[1]);
      const up0 = (ts0.sum[0].d / 1000).toFixed(1) + ' km（' + (ts0.sum[0].d / ts0.d * 100).toFixed(0) + '%）';
      note('03：每场的上坡、平路、下坡各占多少', tt.length === 6 && tt[0].length === 15 && tt[0].slice(1, 5).join() === '上坡路程,上坡时间,上坡速度,爬升速率' && tt[1][1] === up0 &&
        tt.slice(1).every(r => Math.abs(pct(r[1]) + pct(r[5]) + pct(r[8]) - 100) <= 1.5 && Math.abs(pct(r[2]) + pct(r[6]) + pct(r[9]) - 100) <= 1.5 && /^\d+ \/ \d+ \/ \d+$/.test(r[13]) && /^\d\.\d\d \/ \d\.\d\d \/ \d\.\d\d$/.test(r[14])),
        tt.slice(1).map(r => r[0] + ' 路程 ' + [r[1], r[5], r[8]].map(pct).join('/')).join('；'));
      let sl = await tbl('tSlopes');
      const big0 = TR.bigSlopes(T5[0]);
      note('03：「这一场」的每个大坡', /251019/.test(await cap('tSlopes')) && sl.length === big0.length + 1 && sl[1][1] === (big0[0].up ? '上坡' : '下坡') && sl[1][4] === sg(big0[0].de, 0) + ' m' && sl[1][9] === big0[0].rate.toFixed(0) + ' m/h' && /^\d+$/.test(sl[1][11]), (await cap('tSlopes')));
      await pickFocus('2603');
      await go('q3');
      sl = await tbl('tSlopes');
      note('03：换一场，大坡表跟着换', /2603/.test(await cap('tSlopes')) && sl.length === TR.bigSlopes(T5[2]).length + 1 && await drawn('cTerrEle'), await cap('tSlopes'));

      await go('q2');
      let all = [];
      const smp = T5.map(t => TR.gradeSamples(t));
      smp.forEach(x => { all = all.concat(x); });
      const cost = TR.fitCostCurve(all);
      const trends = T5.map((t, i) => TR.paceTrend(smp[i].map(x => x[4]), smp[i].map(x => x[1] * 3.6 / cost.f(x[0]))));
      const wantFade = T5.map((t, i) => trends[i].fadeAt === null ? '没有' : '第 ' + (trends[i].fadeAt * t.stats.dist / 1000).toFixed(1) + ' 公里（' + (trends[i].fadeAt * 100).toFixed(0) + '%）');
      const tf = await tbl('tFade');
      note('02：走势表和掉速点', tf.length === 6 && tf[0].join() === '轨迹,开头 25%,最后 25%,最后 ÷ 开头,全程走势,掉速点' && tf.slice(1).map(r => r[5]).join() === wantFade.join() && wantFade.filter(x => x === '没有').length >= 1 && wantFade.filter(x => x !== '没有').length >= 1,
        tf.slice(1).map(r => r[0] + ' ' + r[4] + ' ' + r[5]).join('；'));
      const a2 = await b.eval(`document.getElementById('a2').innerText.replace(/\\n/g, ' ')`), c2 = trends[2].change * 100;
      note('02：大字是这一场的全程走势（' + a2 + '）', a2.indexOf(Math.abs(c2).toFixed(0)) > 0 && a2.indexOf(c2 < 0 ? '−' : '+') > 0, c2.toFixed(1) + '%');
      const th = await tbl('tHalf'), wantAll = T5.map((t, i) => sg((TR.fadeByGrade(smp[i]).all.ratio - 1) * 100, 0) + '%');
      note('02：后半程对前半程，按坡度分开比', th.length === 6 && th[0].length === 7 && th.slice(1).every((r, i) => r.slice(1).every(c => c === '--' || /^\d+\.\d → \d+\.\d km\/h（[+-]?\d+%）$/.test(c)) && r[6].indexOf('（' + wantAll[i] + '）') > 0) && await drawn('cHalf'),
        th.slice(1).map(r => r[0] + ' ' + r[6]).join('；'));
    }

    // ---- ITRA：最下面那扇门 ----
    {
      await b.eval(`TRApp.openDoor('dItra', true)`);
      await b.eval(`TRApp.go('doors')`);
      await b.sleep(300);
      const itraSt = `(function () { var ins = document.querySelectorAll('#itraInputs input'), m = document.getElementById('itraMsg'), cm = document.getElementById('itraCalMsg');
        return { vals: [].map.call(ins, function (x) { return x.value; }), bad: [].map.call(ins, function (x) { return /bad/.test(x.className) ? 1 : 0; }).join(''),
          msg: m.style.display === 'none' ? '' : m.innerText, calMsg: cm.style.display === 'none' ? '' : cm.innerText, undo: document.getElementById('btnItraUndo').style.display !== 'none',
          state: document.getElementById('itraState').innerText, curve: TRApp.state.itra.curve.slice(), mode: TRApp.state.itra.mode,
          scores: [].map.call(document.getElementById('tItra').rows, function (r) { return r.cells[9].innerText; }).slice(1), saved: window.localStorage.getItem('tr.itra') }; })()`;
      const setCurve = (i, v) => b.eval(`(function () { var x = document.querySelectorAll('#itraInputs input')[${i}]; x.value = ${JSON.stringify(String(v))}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const D = TR.ITRA_DEFAULT, dText = D.map(String);
      const expect = curve => T5.map(t => TR.itraEstimate(t, curve).score.toFixed(0)).join(',');
      let st = await b.eval(itraSt);
      note('ITRA 门里显示六档的数字，表格按它计算', st.vals.join(',') === dText.join(',') && st.bad === '000000' && st.msg === '' && !st.undo && /没有标定/.test(st.state) && st.scores.join(',') === expect(D), '六档 ' + st.vals.join(' / ') + '，分数 ' + st.scores.join(' / '));
      await b.shot(path.join(outDir, '4_door_itra.png'));
      for (const [i, v, why, badMask] of [[2, '35', '大于 30', '001000'], [2, '9.9', '小于 10', '001000'], [2, '', '没填', '001000'], [2, '21.5', '80 这一档比 40 这一档快', '011000'], [5, '17.5', '250 这一档比 160 这一档快', '000011']]) {
        await setCurve(i, v);
        st = await b.eval(itraSt);
        note('ITRA 拒绝不合法的输入：' + why, st.bad === badMask && st.msg.length > 10 && st.undo && st.curve.join(',') === D.join(',') && st.mode === 'raw' && st.scores.join(',') === expect(D), st.msg.replace(/\n/g, ' / '));
        await setCurve(i, dText[i]);
      }
      st = await b.eval(itraSt);
      note('ITRA 改回合法的数字后报错消失', st.bad === '000000' && st.msg === '' && !st.undo && st.curve.join(',') === D.join(','));
      await setCurve(2, '21.5');
      await setCurve(1, '22');
      st = await b.eval(itraSt);
      const edited = D.slice(); edited[1] = 22; edited[2] = 21.5;
      note('ITRA 一组数字整体合法后才生效', st.bad === '000000' && st.msg === '' && st.curve.join(',') === edited.join(',') && st.mode === 'manual' && /手动改过/.test(st.state) && st.scores.join(',') === expect(edited) && JSON.parse(st.saved).curve.join(',') === edited.join(','));
      await setCurve(0, '5');
      await b.click('#btnItraUndo');
      st = await b.eval(itraSt);
      note('ITRA「撤销改动」回到上一组合法的数字', st.vals[0] === String(D[0]) && st.bad === '000000' && st.msg === '' && !st.undo && st.curve.join(',') === edited.join(','));
      await b.click('#btnItraReset');
      await b.eval(`(function () { TRApp.combos.itra.open(true); TRApp.combos.itra.search('251116'); TRApp.combos.itra.pick(0); })()`);
      const calWith = s => b.eval(`(function () { document.getElementById('inItraScore').value = ${JSON.stringify(s)}; document.getElementById('btnItraCal').click(); })()`);
      for (const [s, why] of [['', '没填'], ['20', '小于 50'], ['1200', '大于 1000'], ['900', '会让六档超出范围']]) {
        await calWith(s);
        st = await b.eval(itraSt);
        note('ITRA 标定拒绝不合理的分数：' + why, st.calMsg.length > 5 && st.mode === 'raw' && st.curve.join(',') === D.join(','), st.calMsg);
      }
      await setCurve(0, '5');
      await calWith('452');
      st = await b.eval(itraSt);
      note('ITRA 上面的数字有问题时不能标定', /先改对/.test(st.calMsg) && st.mode === 'raw', st.calMsg);
      await b.click('#btnItraUndo');
      await calWith('452');
      await b.sleep(300);
      st = await b.eval(itraSt);
      const anchorEst = TR.itraEstimate(T5[1], D), kCal = anchorEst.speed / 0.452 / anchorEst.v1000, calCurve = TR.itraScale(D, kCal);
      note('ITRA 标定：六档按同一比例调整，标定的那场正好是实际分数', st.mode === 'cal' && st.calMsg === '' && st.scores[1] === '452' && st.scores.join(',') === expect(calCurve) && st.curve.every((v, i) => Math.abs(v - calCurve[i]) < 1e-9) && /已按一场比赛标定/.test(st.state) && Object.keys(JSON.parse(st.saved)).sort().join() === 'calCat,calEkm,curve,mode',
        '比例 ' + kCal.toFixed(4) + '，分数 ' + st.scores.join(' / '));
      await pickFocus('251116');
      await b.sleep(300);
      note('标定过的那一场，答案栏里的 ITRA 估分就是实际分数', /^452\s*实际$/.test(await b.eval(`(function () { var d = document.querySelectorAll('#aOthers div'); for (var i = 0; i < d.length; i++) if (/ITRA/.test(d[i].innerText)) return d[i].querySelector('dd').innerText.replace(/\\s+/g, ' ').trim(); return ''; })()`)));
      await b.click('#btnItraReset');
      st = await b.eval(itraSt);
      note('ITRA 恢复默认', st.vals.join(',') === dText.join(',') && st.mode === 'raw' && /没有标定/.test(st.state) && st.scores.join(',') === expect(D));
    }

    // 四扇门：同一时间只开一扇；「使用说明」摊开下面的说明
    {
      await b.click('button.door[data-door="dMethod"]');
      const dm = await b.eval(`({ open: [].filter.call(document.querySelectorAll('.panel-door'), function (p) { return /open/.test(p.className); }).map(function (p) { return p.id; }), len: document.getElementById('dMethod').innerText.length })`);
      note('四扇门同一时间只开一扇', dm.open.join() === 'dMethod' && dm.len > 800, JSON.stringify(dm));
      await b.click('#btnHelp');
      await b.sleep(300);
      note('顶栏的「怎么用」摊开使用说明，问题列表点一下跳到那一行', await b.eval(`/help-open/.test(document.body.className) && document.getElementById('guide').offsetParent !== null`) &&
        await b.eval(`(function () { document.querySelector('#guide .qlist a[data-go="q3"]').click(); return true; })()`) && (await b.sleep(400), await b.eval(`document.querySelector('#thumb a.on').getAttribute('data-go') === 'q3'`)));
      await b.click('button.door[data-door="dHelp"]');
      await b.eval(`TRApp.openDoor('dTracks', true)`);
      await shotAt('doors', '4_doors.png');
    }

    // 图表悬停读数
    await go('q2');
    const box = await b.eval(`(function () { var r = document.getElementById('cGap1').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.55 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await b.sleep(200);
    await b.shot(path.join(outDir, '5_hover.png'));

    // ---- 05 地图：默认不加载 ----
    await go('q5');
    const tileReqBefore = b.events.filter(e => e.method === 'Network.requestWillBeSent' && /^https?:/.test(e.params.request.url)).length;
    note('打开地图前没有发出任何网络请求', tileReqBefore === 0, tileReqBefore + ' 个请求');
    note('地图默认只有提示文字', await b.eval(`document.getElementById('mapBox').className === 'mapbox off' && document.getElementById('mapBox').getElementsByTagName('canvas').length === 0`));
    async function wait2d(label) {
      const t0 = Date.now(); let st;
      while (Date.now() - t0 < 30000) { st = await b.eval('TRApp.state.map.obj.tileStats()'); if (st.ok >= 12 || st.fail >= 12) break; await b.sleep(300); }
      await b.sleep(1500);
      st = await b.eval('TRApp.state.map.obj.tileStats()');
      note('2D 底图 ' + label, st.ok > 0 && st.fail === 0, '成功 ' + st.ok + ' 张, 失败 ' + st.fail + ', 缩放 ' + st.z.toFixed(2));
    }
    await b.click('#btn2d');
    await wait2d('高德 卫星（默认）');
    await shotAt('q5', '6_2d_amap_sat.png');
    for (const [id, label] of [['esri-sat', 'Esri 卫星'], ['esri-topo', 'Esri 地形图']]) {
      await b.eval(`(function () { var s = document.getElementById('selSrc'); s.value = '${id}'; s.onchange(); })()`);
      await wait2d(label);
    }
    for (const mode of ['speed', 'dev']) {
      await b.eval(`(function () { var s = document.getElementById('selColor'); s.value = '${mode}'; s.onchange(); })()`);
      await b.sleep(500);
      console.log('图例 ' + mode + ': ' + await b.eval(`document.getElementById('mapLegend').innerText`));
    }
    await b.shot(path.join(outDir, '6_2d_dev.png'));
    const mb = await b.eval(`(function () { var r = document.getElementById('mapBox').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: mb.x + mb.w / 2, y: mb.y + mb.h / 2, deltaX: 0, deltaY: -800 });
    await b.sleep(2500);
    const pt = await b.eval(`(function () {
      var m = TRApp.state.map.obj.tileStats(), e = TRApp.state.tracks.filter(function (t) { return t.visible; })[0].tr, P = e._g || e._w, i = Math.floor(e.n * 0.3);
      var box = document.getElementById('mapBox'), sc = 256 * Math.pow(2, m.z), best = null, k;
      for (k = 0; k < e.n; k += 20) { var x = (P.x[k] - m.cx) * sc + box.clientWidth / 2, y = (P.y[k] - m.cy) * sc + box.clientHeight / 2; if (x > 100 && x < box.clientWidth - 300 && y > 100 && y < box.clientHeight - 100) { best = { x: x, y: y }; if (k > i) break; } }
      return best; })()`);
    if (pt) {
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mb.x + pt.x, y: mb.y + pt.y });
      await b.sleep(400);
      const tip = await b.eval(`(function () { var t = document.querySelector('#mapBox .tr-tip'); return t && t.style.display !== 'none' ? t.innerText : ''; })()`);
      note('2D 悬停提示', tip.length > 10, tip.replace(/\n/g, ' / '));
    }

    // ---- 3D ----
    async function wait3d(label, wantDem) {
      const t0 = Date.now(); let st;
      while (Date.now() - t0 < 60000) { st = await b.eval('TRApp.state.map.obj.stats()'); if (st.dem !== '' && st.grid && (wantDem ? st.texTotal > 0 && st.texOk + st.texFail >= st.texTotal : true)) break; await b.sleep(500); }
      await b.sleep(1500);
      st = await b.eval('TRApp.state.map.obj.stats()');
      note('3D ' + label, st.hasDem === wantDem && (wantDem ? st.texOk > 0 && st.texFail === 0 : true), JSON.stringify(st));
    }
    await b.eval(`(function () { var s = document.getElementById('selColor'); s.value = 'track'; s.onchange(); var q = document.getElementById('selSrc'); q.value = 'esri-sat'; q.onchange(); })()`);
    await b.click('#btn3d');
    await wait3d('Esri 卫星 + 地形', true);
    await shotAt('q5', '7_3d_esri.png');
    const s3 = await b.eval('TRApp.state.map.obj.stats()');
    note('3D 地形比轨迹范围往外扩了 10 公里', s3.outerKm && s3.innerKm && Math.abs(s3.outerKm[0] - s3.innerKm[0] - 20) < 0.3 && Math.abs(s3.outerKm[1] - s3.innerKm[1] - 20) < 0.3, '内圈 ' + s3.innerKm.join(' x ') + ' km，外圈 ' + s3.outerKm.join(' x ') + ' km');
    {
      const M = 'TRApp.state.map.obj';
      const r3 = await b.eval(`(function () { var e = document.getElementById('mapBox'); e.scrollIntoView({ block: 'center', behavior: 'instant' }); var r = e.getBoundingClientRect(); return { x: r.left + e.clientLeft, y: r.top + e.clientTop, w: e.clientWidth, h: e.clientHeight, vh: window.innerHeight }; })()`);
      await b.sleep(300);
      const cx = r3.w / 2, cy = r3.h / 2;
      note('3D 测试：整张地图都在视口里', r3.y >= 0 && r3.y + r3.h <= r3.vh, JSON.stringify(r3));
      const dragFrom = async (oy, dx, dy, mods) => {
        const x0 = r3.x + cx, y0 = r3.y + cy + oy;
        await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1, modifiers: mods });
        await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + dx, y: y0 + dy, button: 'left', buttons: 1, modifiers: mods });
        await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x0 + dx, y: y0 + dy, button: 'left', clickCount: 1, modifiers: mods });
        await b.sleep(150);
      };
      const setup = async () => {
        await b.eval(`${M}.setCamera({ az: 0, pitch: 0.7, dist: 6000, tx: 2500, ty: 1800 })`);
        await b.eval(`${M}.anchor()`);
        await b.sleep(200);
        const c = await b.eval(`${M}.camera()`);
        return { c, piv: [c.tx, c.ty], near: [c.tx, c.ty - 500], far: [c.tx, c.ty + 500] };
      };
      const at = async p => await b.eval(`${M}.screenOf(${p[0]}, ${p[1]})`);
      let g = await setup();
      let n0 = await at(g.near), f0 = await at(g.far);
      await dragFrom(120, 80, 0, 0);
      let n1 = await at(g.near), f1 = await at(g.far), p1 = await at(g.piv), c1 = await b.eval(`${M}.camera()`);
      note('3D 从画面下半部分向右拖：近处的地面跟着往右转，画面中心不动', n1[0] - n0[0] > 10 && f1[0] - f0[0] < -10 && c1.az > 0.3 && Math.abs(p1[0] - cx) < 2 && Math.abs(p1[1] - cy) < 2);
      g = await setup(); n0 = await at(g.near); f0 = await at(g.far);
      await dragFrom(-120, 80, 0, 0);
      n1 = await at(g.near); f1 = await at(g.far); p1 = await at(g.piv); c1 = await b.eval(`${M}.camera()`);
      note('3D 从画面上半部分向右拖：远处的地面跟着往右转，画面中心不动', f1[0] - f0[0] > 10 && n1[0] - n0[0] < -10 && c1.az < -0.3 && Math.abs(p1[0] - cx) < 2 && Math.abs(p1[1] - cy) < 2);
      g = await setup(); n0 = await at(g.near);
      await dragFrom(120, 0, 60, 0);
      n1 = await at(g.near); c1 = await b.eval(`${M}.camera()`);
      note('3D 向下拖：视角抬高，近处的地面跟着往下走', n1[1] - n0[1] > 5 && c1.pitch > 0.9);
      g = await setup();
      const q0 = await at(g.piv);
      await dragFrom(0, 90, 50, 8);
      const q1 = await at(g.piv), c3 = await b.eval(`${M}.camera()`);
      note('3D Shift+拖动：地面跟着鼠标平移', Math.abs(q1[0] - q0[0] - 90) < 12 && q1[1] - q0[1] > 25 && Math.abs(c3.az) < 1e-6);
      await b.eval(`${M}.resetView()`);
    }
    await b.eval(`(function () { TRApp.combos.region.open(true); TRApp.combos.region.search('2603'); TRApp.combos.region.pick(0); })()`);
    await wait3d('地形范围改成只看一条', true);
    await b.eval(`(function () { TRApp.combos.region.open(true); TRApp.combos.region.search(''); TRApp.combos.region.pick(0); })()`);
    await wait3d('地形范围改回全部', true);

    // ---- 第一人称回放：放的就是「这一场」 ----
    {
      await b.click('#btnFp');
      await b.sleep(1500);
      const f0 = await b.eval(`(function () { var m = TRApp.state.map, p = TRApp.state.play;
        return { fp: m.fp, fpId: m.fpId, focus: TRApp.focus().id, playing: p.playing, frac: p.frac, info: m.obj.followInfo(), strip: document.getElementById('mapStripBox').style.display !== 'none',
          track: TRApp.combos.fp.text(), name: TRApp.focus().name, label: document.getElementById('btnFp').innerText }; })()`);
      note('第一人称：点一下就贴到「这一场」的路线上，停在起点不自动播，下面出现赛道条',
        f0.fp && f0.fpId === f0.focus && f0.track === f0.name && !f0.playing && f0.frac === 0 && !!f0.info && f0.strip && f0.label === '退出第一人称', JSON.stringify([f0.fp, f0.track, f0.playing, f0.frac, !!f0.info, f0.strip]));
      await b.click('#btnFpPlay');
      await b.sleep(900);
      const f1 = await b.eval(`TRApp.state.play.frac`);
      note('第一人称：按播放才走，进度自己在前进（图版不在视口里也照样走）', f1 > f0.frac + 0.004, f0.frac.toFixed(3) + ' -> ' + f1.toFixed(3));
      const fb = await b.eval(`(function () { var r = document.getElementById('mapBox').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fb.x, y: fb.y, button: 'left', clickCount: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fb.x + 150, y: fb.y + 40, button: 'left', buttons: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fb.x + 150, y: fb.y + 40, button: 'left', clickCount: 1 });
      await b.sleep(250);
      const f2 = await b.eval(`TRApp.state.map.obj.followInfo()`);
      note('第一人称：拖动看四周', Math.abs(f2.headYaw - f0.info.headYaw) > 0.3 && f2.headPitch > f0.info.headPitch + 0.05, JSON.stringify([f2.headYaw.toFixed(2), f2.headPitch.toFixed(2)]));
      note('第一人称：镜头始终在地面之上', f2.eyeAlt !== null && f2.eyeAlt >= f2.ground + 1, '镜头海拔 ' + f2.eyeAlt.toFixed(0) + ' m，脚下地形 ' + f2.ground.toFixed(0) + ' m，轨迹海拔 ' + f2.ele.toFixed(0) + ' m');
      await b.eval(`(function () { var r = document.getElementById('rngEye'); r.value = '80'; r.oninput(); return 1; })()`);
      await b.sleep(300);
      const f3a = await b.eval(`TRApp.state.map.obj.followInfo()`);
      note('视点高度的滑杆推上去可以当无人机看', f3a.eyeH > f2.eyeH * 3 && f3a.eyeH < 400, f2.eyeH.toFixed(0) + ' -> ' + f3a.eyeH.toFixed(0) + ' m');
      const before0 = await b.eval(`TRApp.state.map.obj.followInfo().headYaw`);
      await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fb.x, y: fb.y, button: 'left', clickCount: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fb.x + 240, y: fb.y, button: 'left', buttons: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fb.x + 240, y: fb.y, button: 'left', clickCount: 1 });
      const g0 = await b.eval(`TRApp.state.map.obj.followInfo().headYaw`);
      await b.sleep(500);
      const g1 = await b.eval(`TRApp.state.map.obj.followInfo().headYaw`);
      note('拖动立刻生效，松手以后镜头就停住，没有惯性', Math.abs(g0 - before0) > 0.3 && Math.abs(g1 - g0) < 0.02);
      await b.shot(path.join(outDir, '8_first_person.png'));
      await b.click('#btnFp');
      await b.sleep(400);
      const f4 = await b.eval(`(function () { var m = TRApp.state.map; return { fp: m.fp, fpId: m.fpId, playing: TRApp.state.play.playing, info: m.obj.followInfo(), strip: document.getElementById('mapStripBox').style.display !== 'none' }; })()`);
      note('退出第一人称：回到自由视角，播放停下，赛道条收起来', !f4.fp && !f4.fpId && !f4.playing && f4.info === null && !f4.strip, JSON.stringify(f4));
    }
    await b.eval(`(function () { var s = document.getElementById('selSrc'); s.value = 'none'; s.onchange(); })()`);
    await wait3d('无底图（不联网）', false);
    await b.click('#btnMapOff');
    note('关闭地图后回到提示文字', await b.eval(`document.getElementById('mapBox').className === 'mapbox off' && TRApp.state.map.obj === null`));
    const r1 = await b.eval(RADIUS_JS); note('设计：直角，没有圆角（载入轨迹、点开所有凭据以后）', r1.max === 0 && r1.n > 300, JSON.stringify(r1));
    const flat1 = await b.eval(FLAT_JS); note('设计：纯色平涂，没有渐变、阴影、滤镜（载入轨迹以后）', flat1.n > 300 && flat1.bad.length === 0, JSON.stringify(flat1));
    const rows = await b.eval(`[].map.call(document.querySelectorAll('.row[data-sec]'), function (r) { var cs = getComputedStyle(r), l = r.querySelector('.left').getBoundingClientRect(); return cs.borderTopWidth + ' ' + cs.borderTopColor + ' ' + Math.round(l.width); })`);
    note('网格：每一行顶上一道 3 像素墨线，左栏 318 像素', rows.length === 5 && rows.every(r => r === '3px rgb(43, 40, 35) 318'), JSON.stringify(rows));
    const th = await b.eval(`(function () { var t = document.getElementById('thumb'), r = t.getBoundingClientRect(); return { w: Math.round(r.width), right: Math.round(window.innerWidth - r.right), pos: getComputedStyle(t).position, h: Math.round(r.height), vh: window.innerHeight }; })()`);
    note('拇指索引：62 像素宽，一直贴在右缘', th.w === 62 && th.right === 0 && th.pos === 'fixed' && th.h === th.vh, JSON.stringify(th));

    // ---- 其他格式：GPX 1.0（多轨迹 + 航点）、TCX、非轨迹文件、只有航点、重复文件 ----
    const src = T5[0];
    const p10 = [], ptc = [];
    for (let i = 0; i < src.n; i += 2) {
      const iso = new Date(src.startMs + 86400000 + src.t[i] * 1000).toISOString();
      p10.push(`<g:trkpt lat="${src.lat[i]}" lon="${src.lon[i]}"><g:ele>${src.ele[i]}</g:ele><g:time>${iso}</g:time><h:hr>${src.hr[i]}</h:hr><h:atemp>${(24 - src.ele[i] / 150).toFixed(1)}</h:atemp></g:trkpt>`);
      ptc.push(`<Trackpoint><Time>${new Date(src.startMs + 2 * 86400000 + src.t[i] * 1000).toISOString()}</Time><Position><LatitudeDegrees>${src.lat[i]}</LatitudeDegrees><LongitudeDegrees>${src.lon[i]}</LongitudeDegrees></Position><AltitudeMeters>${src.ele[i]}</AltitudeMeters><HeartRateBpm><Value>${src.hr[i]}</Value></HeartRateBpm></Trackpoint>`);
    }
    const mid = Math.floor(p10.length / 2);
    const wp = i => `lat="${src.lat[i]}" lon="${src.lon[i]}"`;
    const f10 = path.join(outDir, '旧格式 gpx10.gpx'), ftc = path.join(outDir, 'garmin 导出.tcx'), fbad = path.join(outDir, '说明.txt'), fempty = path.join(outDir, '只有航点.gpx');
    fs.writeFileSync(f10, `<?xml version="1.0"?><g:gpx version="1.0" creator="旧设备" xmlns:g="http://www.topografix.com/GPX/1/0"><g:wpt ${wp(Math.floor(src.n * 0.3))}><g:name>CP1 补给站</g:name></g:wpt><g:wpt ${wp(Math.floor(src.n * 0.6))}><g:name>山顶</g:name></g:wpt><g:trk><g:name>上半段</g:name><g:trkseg>${p10.slice(0, mid).join('')}</g:trkseg></g:trk><g:trk><g:name>下半段</g:name><g:trkseg>${p10.slice(mid).join('')}</g:trkseg></g:trk></g:gpx>`);
    fs.writeFileSync(ftc, `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Id>x</Id><Lap><Track>${ptc.slice(0, mid).join('')}</Track></Lap><Lap><Track>${ptc.slice(mid).join('')}</Track></Lap><Creator><Name>Forerunner 955</Name></Creator></Activity></Activities></TrainingCenterDatabase>`);
    fs.writeFileSync(fbad, 'not a track');
    fs.writeFileSync(fempty, '<gpx version="1.1" creator="x"><wpt lat="40" lon="116"><name>a</name></wpt></gpx>');
    const realTcx = fs.readdirSync(dataDir).filter(f => /\.tcx$/i.test(f)).map(f => path.join(dataDir, f));
    const want = 5 + 3 + realTcx.length;
    await b.setFiles('#inFiles', [f10, ftc, fbad, fempty, gpx[0]].concat(realTcx));
    await b.waitFor(`/载入了/.test(document.getElementById('status').innerText) && TRApp.state.tracks.length >= ${want}`, 60000);
    await b.sleep(500);
    const st2 = await b.eval(`document.getElementById('status').innerText`);
    note('GPX 1.0（2 条 trk + 航点）、TCX、非轨迹文件、只有航点、重复文件', (await b.eval('TRApp.state.tracks.length')) === want && /跳过 1 个/.test(st2) && /只有 1 个航点/.test(st2) && /内容相同/.test(st2), st2.replace(/\n/g, ' / '));
    console.log('轨迹列表: ' + JSON.stringify(await b.eval(`TRApp.state.tracks.map(function (e) { return e.name + ' [' + e.info + '] ' + (e.tr.stats.dist / 1000).toFixed(2) + 'km'; })`), null, 1));
    await go('q2');
    note('有温度数据时出现温度图', await b.eval(`document.getElementById('cTemp').style.display !== 'none' && document.getElementById('cTemp').width > 100`));

    // ---- 拖放、改名、移除、清空 ----
    await b.eval(`(function () {
      var dt = new DataTransfer();
      dt.items.add(new File(['<gpx version="1.1" creator="drop"><trk><trkseg><trkpt lat="39.9" lon="116.3"><ele>50</ele><time>2024-01-01T00:00:00Z</time></trkpt><trkpt lat="39.91" lon="116.3"><ele>60</ele><time>2024-01-01T00:10:00Z</time></trkpt><trkpt lat="39.92" lon="116.31"><ele>55</ele><time>2024-01-01T00:20:00Z</time></trkpt></trkseg></trk></gpx>'], '拖进来的.gpx'));
      ['dragenter', 'dragover', 'drop'].forEach(function (t) { document.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); });
    })()`);
    await b.waitFor('TRApp.state.tracks.length === ' + (want + 1), 15000);
    note('拖放载入（很短的轨迹也不报错）', true, await b.eval(`document.getElementById('status').innerText`));
    await go('q4');
    const bare = await b.eval(`(function () { var t = document.getElementById('tOverview'), h = [].map.call(t.rows[0].cells, function (c) { return c.innerText; }), i;
      for (i = 1; i < t.rows.length; i++) if (/拖进来的/.test(t.rows[i].cells[0].innerText)) { var c = t.rows[i].cells; return [c[h.indexOf('平均心率')].innerText, c[h.indexOf('步频')].innerText, c[h.indexOf('步幅')].innerText]; }
      return null; })()`);
    note('文件里没有心率和步频时，对应的格子空着（显示 --）', !!bare && bare.join(',') === '--,--,--', JSON.stringify(bare));
    // 把很短的那场当「这一场」：图版、五行都不该出错
    await pickFocus('拖进来的');
    for (const s of ['q0', 'q1', 'q2', 'q3', 'q4', 'q5']) await go(s);
    note('很短的轨迹当「这一场」时，每一节都能画', b.logs.filter(l => /EXCEPTION|console\.error/.test(l)).length === 0, await b.eval(`document.getElementById('aBig').innerText`));
    await b.eval(`(function () { var i = document.querySelector('#trackTable .t-name'); i.value = '改过的名字'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await b.sleep(200);
    note('改名生效', await b.eval(`TRApp.state.tracks[0].name === '改过的名字'`));
    await b.eval(`document.querySelector('#trackTable .x').click()`);
    note('移除一条', (await b.eval('TRApp.state.tracks.length')) === want);
    await b.click('#btnClear');
    await b.sleep(200);
    note('清空后回到首页', await b.eval(`TRApp.state.tracks.length === 0 && document.body.className === 'empty' && document.getElementById('invite').offsetParent !== null`));

    // ---- 中等宽度（并成一栏）和窄屏（手机）----
    await b.resize(1000, 900);
    await b.setFiles('#inFiles', gpx.slice(0, 3));
    await b.waitFor('TRApp.state.tracks.length === 3', 60000);
    await b.sleep(600);
    const mid1 = await b.eval(`(function () { var p = document.getElementById('q0'), a = document.getElementById('answer').getBoundingClientRect(), f = document.getElementById('plateFig').getBoundingClientRect(); return { answerBelow: a.top >= f.bottom - 1, overflow: ${OVERFLOW} }; })()`);
    note('1000 宽：图版并成一栏，答案栏落到图下面，没有横向溢出', mid1.answerBelow && mid1.overflow <= 1, JSON.stringify(mid1));
    await b.shot(path.join(outDir, '9_w1000_plate.png'));
    await b.resize(390, 800);
    await b.sleep(400);
    await b.eval('TRApp.go("q0")');
    await b.sleep(400);
    note('窄屏没有温度数据时温度图是隐藏的', await b.eval(`(function () { TRApp.go('q2'); return document.getElementById('cTemp').style.display === 'none'; })()`));
    for (const s of ['q0', 'q1', 'q2', 'q3', 'q4', 'q5']) {
      await shotAt(s, `c_mobile_${s}.png`);
      const ov = await b.eval(OVERFLOW);
      note('窄屏下 ' + s + ' 没有横向溢出', ov <= 1, '溢出 ' + ov + ' px');
    }
    note('窄屏下拇指索引收起来', await b.eval(`getComputedStyle(document.getElementById('thumb')).display === 'none'`));
    await b.eval(`TRApp.openDoor('dItra', true)`);
    await shotAt('doors', 'c_mobile_doors.png');
    note('窄屏下四扇门没有横向溢出', (await b.eval(OVERFLOW)) <= 1);

    const errs = b.logs.filter(l => /EXCEPTION|console\.error|log\.error/.test(l));
    note('全程没有脚本异常', errs.length === 0, errs.slice(0, 8).join(' | '));
    const hosts = {};
    b.events.filter(e => e.method === 'Network.requestWillBeSent' && /^https?:/.test(e.params.request.url)).forEach(e => { const h = new URL(e.params.request.url).host; hosts[h] = (hosts[h] || 0) + 1; });
    console.log('联网请求（按域名）: ' + JSON.stringify(hosts));
  } catch (e) {
    console.log('TEST ABORTED: ' + e.stack);
    try { await b.shot(path.join(outDir, 'zz_abort.png')); } catch (x) { /* ignore */ }
    console.log('logs: ' + b.logs.slice(-15).join('\n'));
    results.push({ name: 'aborted', ok: false });
  } finally {
    await b.close();
  }
  const bad = results.filter(r => !r.ok);
  console.log('\n' + (bad.length ? bad.length + ' 项失败' : '全部通过') + '（共 ' + results.length + ' 项）');
  process.exit(bad.length ? 1 : 0);
})();
