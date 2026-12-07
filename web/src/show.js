/* 图版上的几块画布：赛道条（整场压成一条，外面带标注）、路线图、分享卡片。
 * 只用 ES5 和 canvas 2D，不依赖别的库。颜色和页面同一套：纸色的底、墨色的字和线，数据用颜料色。
 * 都是平涂：没有渐变、没有阴影，靠颜色和粗细分层次。
 * 标注怎么排（layoutCallouts）是纯计算，不碰画布，可以在 Node 里测。
 */
var TRShow = (function () {
  'use strict';

  var INK = '#2b2823', SOFT = '#6a6153', FAINT = '#9d9482', RULE = '#d8cdb6', PAPER = '#fbf8f1';
  var MUTE = '#d8cdb6', STOP = '#6a6153';
  var FF = '"Source Han Sans SC","Noto Sans SC","PingFang SC","Hiragino Sans GB","Microsoft YaHei UI","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif';
  var NUM = 'Bahnschrift,"DIN Alternate","Avenir Next Condensed","Roboto Condensed","Arial Narrow",Arial,' + FF;

  function font(px, bold, fam) { return (bold ? 'bold ' : '') + px + 'px ' + (fam || FF); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function isNum(v) { return v !== null && v !== undefined && isFinite(v); }
  function mix(a, b, u) {
    if (!isNum(a)) return b;
    if (!isNum(b)) return a;
    return a + (b - a) * u;
  }
  function med(arr) {
    var a = arr.slice().sort(function (p, q) { return p - q; }), n = a.length;
    return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  }

  /** 按 CSS 尺寸和像素比重设画布大小，返回缩放好的 2d 上下文。底是透明的，透出页面的纸色 */
  function prep(canvas, W, H, bg) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
    return ctx;
  }

  /** 调色板按 0~1 取色：在两档之间插值出连续的 RGB，相邻像素只差一点点，
   *  一整条画下来是色带而不是一格一格的马赛克（仍然是纯色块，不用渐变） */
  function makeRamp(pal) {
    var rgb = [], i;
    for (i = 0; i < pal.length; i++) {
      var h = String(pal[i]).charAt(0) === '#' ? String(pal[i]).substr(1) : String(pal[i]);
      if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
      var v = parseInt(h, 16);
      rgb.push([(v >> 16) & 255, (v >> 8) & 255, v & 255]);
    }
    var n = rgb.length - 1;
    return function (t) {
      if (!n) return pal[0];
      var x = clamp(t, 0, 1) * n, i2 = Math.min(n - 1, Math.floor(x)), u = x - i2, a = rgb[i2], b = rgb[i2 + 1];
      return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * u) + ',' + Math.round(a[1] + (b[1] - a[1]) * u) + ',' + Math.round(a[2] + (b[2] - a[2]) * u) + ')';
    };
  }

  /** 快的绿、慢的红、没数据的灰（和地图上「比坡度预期快/慢」用的是同一套颜色） */
  function colorOf(dev, ramp) {
    if (!isNum(dev)) return MUTE;
    return ramp((dev + 1) / 2);
  }

  /** ±r 格的中值平滑：去掉落单格的跳变，空缺用两边的值补上 */
  function smoothSeries(a, r) {
    var n = a.length, out = [], i, j, w, last;
    for (i = 0; i < n; i++) {
      w = [];
      for (j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) if (isNum(a[j])) w.push(a[j]);
      out[i] = w.length ? med(w) : null;
    }
    last = null;
    for (i = 0; i < n; i++) { if (isNum(out[i])) last = out[i]; else out[i] = last; }
    last = null;
    for (i = n - 1; i >= 0; i--) { if (isNum(out[i])) last = out[i]; else out[i] = last; }
    return out;
  }

  /** 横轴上公里刻度的间隔：保证相邻两个标签至少隔开 minPx 像素 */
  function kmStep(totalM, pxW, minPx) {
    var list = [0.5, 1, 2, 5, 10, 20, 50, 100], i;
    for (i = 0; i < list.length; i++) if (list[i] * 1000 / totalM * pxW >= (minPx || 46)) return list[i];
    return list[list.length - 1];
  }

  /** 赛道条的底线在哪个高度（光标、刻度、山形都按这个高度对齐） */
  function stripBase(y, h, big) { return y + h - (big ? 26 : 20); }

  /** 赛道条：整场按里程压成一条，山形是海拔，颜色是这一段比平时快（绿）还是慢（红）。
   *  按像素列插值再上色，相邻列最多差一个档位，看起来是一条色带而不是一排马赛克。
   *  spec: { bins, total, palette, big }。返回每一列山顶的高度（标注的引线落在这里） */
  function paintStrip(ctx, x, y, w, h, spec) {
    var bins = spec.bins || [], nb = bins.length;
    var ramp = makeRamp(spec.palette && spec.palette.length ? spec.palette : [MUTE]);
    var big = !!spec.big, fs = big ? 12.5 : 10, k, b;
    var base = stripBase(y, h, big), top = y + (big ? 8 : 10);

    if (!nb) {
      ctx.fillStyle = SOFT; ctx.font = font(13); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('还没有可以画的数据', x + w / 2, y + h / 2);
      return { tops: [], cw: 1, base: base };
    }

    // 每格的海拔（用最高的那点）和偏差；这一格里大半时间在停留、又没有速度，就标成灰
    var e1 = [], dv = [], gray = [], lo = Infinity, hi = -Infinity;
    for (k = 0; k < nb; k++) {
      b = bins[k];
      e1[k] = b.e1;
      dv[k] = b.dev;
      gray[k] = !isNum(b.dev) && b.stop > 0.4;
      if (isNum(b.e0) && b.e0 < lo) lo = b.e0;
      if (isNum(b.e1)) { if (b.e1 < lo) lo = b.e1; if (b.e1 > hi) hi = b.e1; }
    }
    var hasEle = hi >= lo;
    if (!hasEle) { lo = 0; hi = 1; }
    if (!(hi > lo)) hi = lo + 1;
    // 只有落单一格的灰色不画成灰，交给前后插值——否则平坦的路段上会出现一条一条的细灰线
    for (k = 0; k < nb; k++) {
      if (!gray[k]) continue;
      var a = k;
      while (k < nb && gray[k]) k++;
      if (k - a < 2) for (var j2 = a; j2 < k; j2++) gray[j2] = false;
    }
    var sm = smoothSeries(dv, big ? 3 : 2);

    var cols = Math.max(8, Math.round(w)), cw = w / cols, px, i0, u, ee, yTop, tops = [];
    for (px = 0; px < cols; px++) {
      var t = (px + 0.5) / cols * nb - 0.5;
      i0 = Math.floor(t);
      u = t - i0;
      if (i0 < 0) { i0 = 0; u = 0; }
      if (i0 > nb - 2) { i0 = Math.max(0, nb - 2); u = clamp(t - i0, 0, 1); }
      ee = mix(e1[i0], e1[i0 + 1], u);
      yTop = hasEle ? base - (ee - lo) / (hi - lo) * (base - top) : base - (big ? 26 : 16);
      if (yTop > base - 1) yTop = base - 1;
      tops[px] = yTop;
      ctx.fillStyle = (u < 0.5 ? gray[i0] : gray[i0 + 1]) ? MUTE : colorOf(mix(sm[i0], sm[i0 + 1], u), ramp);
      ctx.fillRect(x + px * cw, yTop, cw + 0.5, base - yTop);
    }
    // 山脊线：一条细的墨线，把参差的柱顶连成清晰的山形
    ctx.strokeStyle = INK; ctx.lineWidth = big ? 1.6 : 1.2; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (px = 0; px < cols; px++) {
      if (px) ctx.lineTo(x + (px + 0.5) * cw, tops[px]);
      else ctx.moveTo(x + 0.5 * cw, tops[px]);
    }
    ctx.stroke();

    // 基线
    ctx.strokeStyle = INK; ctx.lineWidth = big ? 3 : 2;
    ctx.beginPath(); ctx.moveTo(x, base + (big ? 1.5 : 1)); ctx.lineTo(x + w, base + (big ? 1.5 : 1)); ctx.stroke();

    // 停留：基线下面的深色短条
    var step = w / nb;
    ctx.fillStyle = STOP;
    for (k = 0; k < nb; k++) {
      if (bins[k].stop > 0.02) ctx.fillRect(x + k * step, base + (big ? 4 : 2.5), Math.max(1.5, step - 0.5), big ? 6 : 5);
    }

    // 公里刻度
    var total = spec.total || 0;
    if (total > 0) {
      var st = kmStep(total, w, big ? 70 : 48), v, cxp;
      ctx.font = font(fs, false, NUM); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      var avoid = spec.avoid || [];
      for (v = st; v * 1000 < total; v += st) {
        cxp = x + v * 1000 / total * w;
        var near = false;
        for (k = 0; k < avoid.length; k++) if (Math.abs(avoid[k] - cxp) < 16) near = true;
        if (near) continue;
        ctx.fillStyle = INK;
        ctx.fillRect(cxp - 0.5, base + 2, 1, big ? 3 : 4);
        ctx.fillStyle = SOFT;
        ctx.fillText(String(v), cxp, base + (big ? 11 : 7));
      }
      if (big) { ctx.textAlign = 'right'; ctx.fillStyle = FAINT; ctx.fillText('km', x + w, base + 11); }
    }
    return { tops: tops, cw: cw, base: base };
  }

  /** 播放位置：右边压一层纸色，左边是已经跑过的 */
  function drawCursor(ctx, x, y, w, h, frac, big) {
    if (!isNum(frac)) return;
    var base = stripBase(y, h, big), cx = x + clamp(frac, 0, 1) * w;
    // 还没跑到的那段压一层纸色；停在起点（还没开始放）时不压，整条颜色都看得清
    if (frac > 0 && frac < 1) {
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, base - y); ctx.clip();
      ctx.fillStyle = 'rgba(251,248,241,0.5)';
      ctx.fillRect(cx, y, x + w - cx, base - y);
      ctx.restore();
    }
    ctx.strokeStyle = INK; ctx.lineWidth = big ? 2.4 : 2;
    ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx, base); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(cx, base + 0.5);
    ctx.lineTo(cx - (big ? 6 : 5), base + (big ? 11 : 8));
    ctx.lineTo(cx + (big ? 6 : 5), base + (big ? 11 : 8));
    ctx.closePath(); ctx.fill();
  }

  // ---------------------------------------------------------------------------
  // 标注的排法：赛道条上下各留一条空，每条标注是一个小方块（编号 + 两行字），用竖的引线落到它说的那个位置。
  // 一条空里只排一行，所以引线永远不会穿过别的标注。按要紧程度一条一条放：
  // 每条试「上 / 下」两条空、「字往右 / 往左 / 居中」三种摆法，挑代价最小、又不和已经放好的标注挤在一起的；
  // 哪种都放不下就放弃，交给画下面的图例。结果只取决于输入，每次一样。
  /** items: [{ x: 引线的横坐标, w: 方块宽, prefer: 'top'|'bottom' }]（已经按要紧程度排好）；
   *  W: 可用宽度；opt.gap: 两个方块之间至少留多少像素（默认 14）；opt.inset: 引线离方块边至少多远（默认 6）。
   *  返回 { placed: [{ i, band, left, w, x }], dropped: [i] } */
  function layoutCallouts(items, W, opt) {
    opt = opt || {};
    var gap = opt.gap === undefined ? 14 : opt.gap, inset = opt.inset === undefined ? 6 : opt.inset;
    var used = { top: [], bottom: [] }, placed = [], dropped = [], i, k;
    function free(band, l, r) {
      var list = used[band];
      for (var q = 0; q < list.length; q++) if (l < list[q][1] + gap && r > list[q][0] - gap) return false;
      return true;
    }
    for (i = 0; i < items.length; i++) {
      var it = items[i], w = it.w, x = it.x, best = null;
      var bands = it.prefer === 'bottom' ? ['bottom', 'top'] : ['top', 'bottom'];
      for (k = 0; k < bands.length; k++) {
        // 三种摆法：字从引线往右排（最好读）、往左排、以引线为中心；靠边放不下时整块往里推，但引线仍要落在方块底边上
        var lefts = [[x - inset, 0], [x + inset - w, 1], [x - w / 2, 2]];
        for (var a = 0; a < lefts.length; a++) {
          var l = clamp(lefts[a][0], 0, W - w), r = l + w;
          if (w > W || x < l + inset - 0.01 || x > r - inset + 0.01) continue;
          if (!free(bands[k], l, r)) continue;
          var cost = k * 10 + lefts[a][1] + Math.abs(l - lefts[a][0]) / 50;
          if (!best || cost < best.cost) best = { cost: cost, band: bands[k], left: l };
        }
      }
      if (!best) { dropped.push(i); continue; }
      used[best.band].push([best.left, best.left + w]);
      placed.push({ i: i, band: best.band, left: best.left, w: w, x: x });
    }
    return { placed: placed, dropped: dropped };
  }

  var CALL = { band: 52, boxH: 34, fs: 12.5, line: 16, badge: 17 };

  /** 一条标注要多宽：编号方块 + 两行字里较长的那行 */
  function calloutWidth(ctx, it) {
    ctx.font = font(CALL.fs, true);
    var a = ctx.measureText(it.term).width;
    ctx.font = font(CALL.fs);
    var b = ctx.measureText(it.value).width;
    return Math.ceil(CALL.badge + 7 + Math.max(a, b) + 2);
  }

  /** 编号的小方块：墨底白字（图版上和路线图上用同一个样子） */
  function badge(ctx, x, y, n, sz) {
    sz = sz || CALL.badge;
    ctx.fillStyle = INK; ctx.fillRect(x, y, sz, sz);
    ctx.fillStyle = PAPER; ctx.font = font(sz * 0.68, true, NUM); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), x + sz / 2, y + sz / 2 + 0.5);
  }

  /** 图版：赛道条加上下两条写标注的空。spec: { bins, total, palette, cursor, key, items: TR.highlights 的结果, height: 赛道条本身多高 }
   *  canvas._strip 记下赛道条的横向范围（点它跳转用），canvas._callouts 记下哪些标注摆进去了、哪些落到图例里 */
  function plate(canvas, spec) {
    var W = boxW(canvas, 900), SH = spec.height || 190, top = CALL.band, H = top + SH + CALL.band;
    var x0 = 6, x1 = W - 6, sw = x1 - x0, items = spec.items || [], total = spec.total || 0;
    var ctx = prep(canvas, W, H);
    var key = W + 'x' + H + '|' + (spec.key || '') + '|' + ((spec.bins || []).length) + '|' + items.length;
    if (!canvas._base || canvas._baseKey !== key) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2.5), cv = canvas._base || (canvas._base = document.createElement('canvas'));
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      var b = cv.getContext('2d');
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      b.clearRect(0, 0, W, H);
      var boxes = [], k, avoid = [];
      for (k = 0; k < items.length; k++) {
        var it = items[k], x = total > 0 ? x0 + clamp(it.km * 1000 / total, 0, 1) * sw : x0;
        boxes.push({ x: x, w: calloutWidth(b, it), prefer: it.key === 'stop' || it.key === 'fade' || it.key === 'slow' ? 'bottom' : 'top' });
      }
      var lay = layoutCallouts(boxes, W);
      // 下面那条空里的引线要穿过公里刻度那一行：引线附近的刻度字不写，免得线压字
      for (k = 0; k < lay.placed.length; k++) if (lay.placed[k].band === 'bottom') avoid.push(lay.placed[k].x);
      var geo = paintStrip(b, x0, top, sw, SH, { bins: spec.bins, total: total, palette: spec.palette, big: true, avoid: avoid });
      for (k = 0; k < lay.placed.length; k++) {
        var p = lay.placed[k], item = items[p.i], up = p.band === 'top';
        var by = up ? 4 : top + SH + (CALL.band - CALL.boxH - 4);
        var col = geo.tops.length ? Math.round(clamp((p.x - x0) / geo.cw - 0.5, 0, geo.tops.length - 1)) : 0;
        var ty = up ? (geo.tops.length ? geo.tops[col] : top + SH / 2) : geo.base + 7;
        // 覆盖一段路的（最慢的一公里、最大的爬坡）：在落点那一侧画一道粗线标出范围
        if (total > 0 && item.km1 > item.km0) {
          var ra = x0 + clamp(item.km0 * 1000 / total, 0, 1) * sw, rb = x0 + clamp(item.km1 * 1000 / total, 0, 1) * sw;
          b.fillStyle = INK;
          b.fillRect(ra, up ? top - 3 : top + SH + 1, Math.max(2, rb - ra), 3);
        }
        b.strokeStyle = INK; b.lineWidth = 1;
        b.beginPath();
        if (up) { b.moveTo(p.x + 0.5, by + CALL.boxH); b.lineTo(p.x + 0.5, ty); }
        else { b.moveTo(p.x + 0.5, by); b.lineTo(p.x + 0.5, ty); }
        b.stroke();
        b.fillStyle = PAPER; b.strokeStyle = INK; b.lineWidth = 1.2;
        b.beginPath(); b.arc(p.x + 0.5, ty, 3, 0, 6.3); b.fill(); b.stroke();
        badge(b, p.left, by, p.i + 1);
        b.textAlign = 'left'; b.textBaseline = 'top';
        b.fillStyle = INK; b.font = font(CALL.fs, true);
        b.fillText(item.term, p.left + CALL.badge + 7, by);
        b.fillStyle = SOFT; b.font = font(CALL.fs);
        b.fillText(item.value, p.left + CALL.badge + 7, by + CALL.line + 1);
      }
      canvas._lay = lay;
      canvas._baseKey = key;
    }
    ctx.drawImage(canvas._base, 0, 0, W, H);
    drawCursor(ctx, x0, top, sw, SH, spec.cursor, true);
    canvas._strip = { x0: x0, x1: x1, total: total, y0: top, y1: top + SH };
    var lay2 = canvas._lay || { placed: [], dropped: [] };
    canvas._callouts = { placed: lay2.placed.map(function (q) { return { n: q.i + 1, key: items[q.i] && items[q.i].key, band: q.band, left: q.left, w: q.w, x: q.x }; }),
      dropped: lay2.dropped.map(function (i) { return { n: i + 1, key: items[i] && items[i].key }; }) };
  }

  /** 路线上按里程进度取一点（抽稀后的折线上插值） */
  function shapeAt(sh, p) {
    var j = 0, n = sh.n;
    while (j < n - 2 && sh.fr[j + 1] <= p) j++;
    var du = sh.fr[j + 1] - sh.fr[j], u = du > 0 ? clamp((p - sh.fr[j]) / du, 0, 1) : 0;
    return { j: j, x: sh.x[j] + (sh.x[j + 1] - sh.x[j]) * u, y: sh.y[j] + (sh.y[j + 1] - sh.y[j]) * u };
  }

  /** 路线图：只画形状，不要底图。已经跑过的部分是彩色，没跑的是浅色。
   *  spec: { shape, progress(0~1), color, scale(线宽倍数), pad, marks: [{ fr, n }] 标注的编号, bg } */
  function drawRoute(ctx, x, y, w, h, spec) {
    var sh = spec.shape, xs = sh.x, ys = sh.y, n = sh.n, i, lw = spec.scale || 1, pad = spec.pad === undefined ? 14 : spec.pad;
    if (!n) return;
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (i = 0; i < n; i++) {
      if (xs[i] < x0) x0 = xs[i]; if (xs[i] > x1) x1 = xs[i];
      if (ys[i] < y0) y0 = ys[i]; if (ys[i] > y1) y1 = ys[i];
    }
    var dx = Math.max(x1 - x0, 1e-9), dy = Math.max(y1 - y0, 1e-9);
    var sc = Math.min((w - 2 * pad) / dx, (h - 2 * pad) / dy);
    var ox = x + (w - dx * sc) / 2 - x0 * sc, oy = y + (h - dy * sc) / 2 - y0 * sc;
    function PX(k) { return xs[k] * sc + ox; }
    function PY(k) { return ys[k] * sc + oy; }

    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = FAINT; ctx.lineWidth = 2.2 * lw;
    ctx.beginPath();
    for (i = 0; i < n; i++) { if (i) ctx.lineTo(PX(i), PY(i)); else ctx.moveTo(PX(i), PY(i)); }
    ctx.stroke();

    var p = clamp(spec.progress === undefined ? 1 : spec.progress, 0, 1), at = shapeAt(sh, p), j = at.j;
    var cx = at.x * sc + ox, cy = at.y * sc + oy;
    var col = spec.color || INK;
    if (p > 0) {
      ctx.strokeStyle = col; ctx.lineWidth = 3.6 * lw;
      ctx.beginPath(); ctx.moveTo(PX(0), PY(0));
      for (i = 1; i <= j; i++) ctx.lineTo(PX(i), PY(i));
      ctx.lineTo(cx, cy); ctx.stroke();
    }
    // 起点空心圆、终点实心方块
    ctx.lineWidth = 2 * lw;
    ctx.fillStyle = spec.bg || PAPER; ctx.strokeStyle = INK;
    ctx.beginPath(); ctx.arc(PX(0), PY(0), 4.5 * lw, 0, 6.3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillRect(PX(n - 1) - 4 * lw, PY(n - 1) - 4 * lw, 8 * lw, 8 * lw);
    // 标注的编号：和赛道条外面那几条是同一个号
    var marks = spec.marks || [];
    for (i = 0; i < marks.length; i++) {
      var mk = shapeAt(sh, clamp(marks[i].fr, 0, 1)), mx = mk.x * sc + ox, my = mk.y * sc + oy, s = 15 * lw;
      ctx.strokeStyle = INK; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + 7 * lw, my - 7 * lw); ctx.stroke();
      ctx.fillStyle = spec.bg || PAPER; ctx.beginPath(); ctx.arc(mx, my, 2.6 * lw, 0, 6.3); ctx.fill(); ctx.stroke();
      badge(ctx, mx + 6 * lw, my - 6 * lw - s, marks[i].n, s);
    }
    // 当前位置：纸色的心 + 彩色粗圈，外面再套一圈细的，压在山形上也看得清
    if (p < 1 && spec.dot !== false) {
      ctx.strokeStyle = col; ctx.lineWidth = 1.2 * lw;
      ctx.beginPath(); ctx.arc(cx, cy, 11 * lw, 0, 6.3); ctx.stroke();
      ctx.fillStyle = spec.bg || PAPER; ctx.strokeStyle = col; ctx.lineWidth = 3 * lw;
      ctx.beginPath(); ctx.arc(cx, cy, 6 * lw, 0, 6.3); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  /** 画在页面里的赛道条（地图下面那条小的）。底图缓存起来，回放时只重画光标。
   *  spec 里的 key 变了（换了轨迹或换算曲线）才重画底图。canvas 上留一份布局，点它时换算里程用。 */
  function strip(canvas, spec) {
    var W = boxW(canvas, 600), H = spec.height || 150;
    var ctx = prep(canvas, W, H);
    var key = W + 'x' + H + '|' + (spec.key || '') + '|' + ((spec.bins || []).length);
    if (!canvas._base || canvas._baseKey !== key) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2.5), cv = canvas._base || (canvas._base = document.createElement('canvas'));
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      var bctx = cv.getContext('2d');
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.clearRect(0, 0, W, H);
      paintStrip(bctx, 4, 0, W - 8, H, spec);
      canvas._baseKey = key;
    }
    ctx.drawImage(canvas._base, 0, 0, W, H);
    drawCursor(ctx, 4, 0, W - 8, H, spec.cursor, !!spec.big);
    canvas._strip = { x0: 4, x1: W - 4, total: spec.total || 0 };
  }

  /** 画在页面里的路线图 */
  function route(canvas, spec) {
    var W = boxW(canvas, 400), H = spec.height || 340;
    var ctx = prep(canvas, W, H);
    drawRoute(ctx, 0, 0, W, H, spec);
    canvas._route = { W: W, H: H };
  }

  /** 画布的可用宽度：按容器的宽度减去左右内边距算，容器还没显示时用一个默认值 */
  function boxW(canvas, dflt) {
    var p = canvas.parentNode;
    if (!p) return dflt;
    var cs = window.getComputedStyle(p);
    var w = p.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    return w > 40 ? Math.floor(w) : dflt;
  }

  /** 分享卡片：1080×1350 的 PNG。spec: { name, subtitle, color, shape, bins, palette, total, stats: [{ k, v, u }], foot, foot2 } */
  function card(spec) {
    var W = 1080, H = 1350, cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
    // 顶上一道粗墨线，和页面每一行的开头一样
    ctx.fillStyle = INK; ctx.fillRect(68, 68, 944, 8);

    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = font(54, true);
    var title = String(spec.name || '未命名');
    while (title.length > 1 && ctx.measureText(title).width > 920) title = title.slice(0, title.length - 2) + '…';
    ctx.fillText(title, 68, 148);
    ctx.font = font(23);
    ctx.fillStyle = SOFT;
    ctx.fillText(spec.subtitle || '', 68, 190);

    // 路线：只画形状，跑过的部分用轨迹颜色
    drawRoute(ctx, 60, 220, 960, 530, { shape: spec.shape, progress: 1, color: spec.color, scale: 1.5, pad: 20, dot: false });

    // 赛道条
    paintStrip(ctx, 68, 786, 944, 210, { bins: spec.bins, total: spec.total, palette: spec.palette, big: true, cursor: null });

    // 四个数字：每个数字顶上一道细墨线
    var stats = spec.stats || [], i, sw = 944 / Math.max(stats.length, 1);
    for (i = 0; i < stats.length; i++) {
      var sx = 68 + i * sw;
      ctx.fillStyle = INK; ctx.fillRect(sx, 1040, sw - 22, 2);
      ctx.textAlign = 'left';
      ctx.fillStyle = SOFT; ctx.font = font(21);
      ctx.fillText(stats[i].k, sx, 1076);
      ctx.fillStyle = INK; ctx.font = font(58, false, NUM);
      var v = String(stats[i].v);
      while (v.length > 1 && ctx.measureText(v).width > sw - 30) v = v.slice(0, v.length - 1);
      var vw = ctx.measureText(v).width;
      ctx.fillText(v, sx, 1138);
      if (stats[i].u) {
        ctx.fillStyle = SOFT; ctx.font = font(18);
        ctx.fillText(stats[i].u, sx + vw + 8, 1138);
      }
    }
    ctx.fillStyle = RULE; ctx.fillRect(68, 1210, 944, 1);
    ctx.fillStyle = SOFT; ctx.font = font(21); ctx.textAlign = 'left';
    ctx.fillText(spec.foot || '', 68, 1256);
    ctx.textAlign = 'right';
    ctx.fillText(spec.foot2 || '', 1012, 1256);
    ctx.textAlign = 'left';
    return cv;
  }

  /** 把画布存成 PNG */
  function save(canvas, name, cb) {
    if (!canvas.toBlob) { cb(false); return; }
    canvas.toBlob(function (blob) {
      if (!blob) { cb(false); return; }
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      cb(true);
    }, 'image/png');
  }

  /** 复制到剪贴板（浏览器不支持时返回 false，由调用方改存文件） */
  function copy(canvas, cb) {
    if (!navigator.clipboard || !window.ClipboardItem || !canvas.toBlob) { cb(false); return; }
    canvas.toBlob(function (blob) {
      if (!blob) { cb(false); return; }
      var item;
      try { item = new window.ClipboardItem({ 'image/png': blob }); } catch (e) { cb(false); return; }
      navigator.clipboard.write([item]).then(function () { cb(true); }, function () { cb(false); });
    }, 'image/png');
  }

  return { strip: strip, plate: plate, route: route, card: card, save: save, copy: copy, makeRamp: makeRamp, colorOf: colorOf, kmStep: kmStep,
    layoutCallouts: layoutCallouts, INK: INK, SOFT: SOFT, RULE: RULE, PAPER: PAPER, FONT: FF, NUM_FONT: NUM };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TRShow;
