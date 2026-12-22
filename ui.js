/* =====================================================================
   PokerUI — visual layer for the No-Limit Hold'em trainer.
   Plain JS, no dependencies. Exposes window.PokerUI.
   ===================================================================== */
(function () {
  'use strict';

  var RANKS = 'AKQJT98765432';
  var SUITS = 'shdc';
  var DENOMS = [1000000, 100000, 25000, 5000, 1000, 500, 100, 25, 5, 1];
  var SUIT_NAME = { s: '스페이드', h: '하트', d: '다이아몬드', c: '클럽' };
  var SUIT_CHAR = { s: '♠', h: '♥', d: '♦', c: '♣' };

  var SUIT_PATH = {
    h: '<path d="M50 90C22 68 4 51 4 31 4 15 16 5 30 5c9 0 16 5 20 12 4-7 11-12 20-12 14 0 26 10 26 26 0 20-18 37-46 59z"/>',
    d: '<path d="M50 2 88 50 50 98 12 50z"/>',
    s: '<path d="M50 3C40 21 6 39 6 61c0 13 10 22 22 22 8 0 14-4 18-9-1 11-5 18-13 23h34c-8-5-12-12-13-23 4 5 10 9 18 9 12 0 22-9 22-22C94 39 60 21 50 3z"/>',
    c: '<circle cx="50" cy="27" r="20"/><circle cx="27" cy="58" r="20"/><circle cx="73" cy="58" r="20"/>' +
       '<circle cx="50" cy="50" r="11"/><path d="M46 52c0 22-5 34-14 45h36c-9-11-14-23-14-45z"/>'
  };
  function suitSvg(s) {
    return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">' + SUIT_PATH[s] + '</svg>';
  }

  /* ---------------- motion helpers ---------------- */
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reducedOverride = null;
  function reduced() { return reducedOverride !== null ? reducedOverride : !!(mq && mq.matches); }
  var SPEED = 1;                                   // 헤더의 '속도' 설정을 모션에도 적용한다
  function setSpeed(v) { SPEED = Math.max(0.25, Math.min(4, +v || 1)); }
  // 사용자 피드백(2026-12-06): 연출이 전체적으로 너무 짧다 → 바탕 박자를 1.5배 늦춘다. 속도 설정('느리게/보통/빠르게')은 그 위에 곱한다.
  //   이미 11~16초인 판 시작 서사(ringStory)는 그대로 둔다(그 안에서는 PACE를 곱하지 않는 T를 쓴다).
  var PACE = 1.5;
  function T(ms) { return ms * PACE / SPEED; }
  function dur(ms) { return reduced() ? 1 : T(ms); }
  function dly(ms) { return reduced() ? 0 : Math.max(0, +ms || 0) * PACE / SPEED; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function finished(anim) {
    if (!anim) return Promise.resolve();
    return anim.finished ? anim.finished.catch(function () {}) :
      new Promise(function (r) { anim.onfinish = r; });
  }
  function canAnimate(el) { return !!(el && typeof el.animate === 'function'); }
  function center(rect) { return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; }

  /* ---------------- formatting ---------------- */
  function trimNum(v, decimals) {
    var s = (Math.round(v * Math.pow(10, decimals)) / Math.pow(10, decimals)).toFixed(decimals);   // 회의 #20: 10.85가 10.8과 10.9로 갈리지 않게 다른 화면과 같은 반올림
    return s.indexOf('.') >= 0 ? s.replace(/\.?0+$/, '') : s;
  }
  function formatChips(n) {
    n = Number(n);
    if (!isFinite(n)) return '0';
    var neg = Math.round(n) < 0; n = Math.abs(Math.round(n));   // 회의 #17 F-09: -0.4 → '-0'이 되지 않게
    var out;
    if (n < 10000) {
      out = n.toLocaleString('en-US');
    } else {
      var units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
      out = null;
      for (var i = 0; i < units.length; i++) {
        var v = n / units[i][0];
        if (v >= 1) {
          var d = v < 10 ? 2 : v < 100 ? 1 : 0;
          var s = trimNum(v, d);
          // 999,999 -> "1000K" -> promote to the next unit
          if (parseFloat(s) >= 1000 && i > 0) {
            v = n / units[i - 1][0];
            s = trimNum(v, 2) + units[i - 1][1];
          } else {
            s = s + units[i][1];
          }
          out = s;
          break;
        }
      }
    }
    return (neg ? '-' : '') + out;
  }

  /* 금액 표시 단위: 빅 블라인드(BB)를 기본으로 쓴다. setBB(0)이면 칩 그대로. (회의 #5) */
  var BB_SIZE = 0;
  var VIS = 1;   // 칩 그림용 축척: 1BB가 20만 칩을 넘는 대회는 가장 큰 칩만 쌓이지 않게 10씩 줄여 그린다(숫자 표시는 그대로)
  function setBB(v) { BB_SIZE = Math.max(0, +v || 0); VIS = 1; while (BB_SIZE / VIS > 200000) VIS *= 10; }
  function formatBB(n) {
    var v = Number(n) / BB_SIZE;
    if (!isFinite(v) || Math.abs(v) < 0.05) return '0BB';   // 회의 #17 F-09: '-0BB'·'+0BB' 대신 부호 없는 0 (부호 붙이는 쪽은 v>=0.05일 때만 '+')
    return (Math.abs(v) >= 100 ? String(Math.round(v)) : trimNum(v, 1)) + 'BB';
  }
  function formatAmt(n) { return BB_SIZE > 0 ? formatBB(n) : formatChips(n); }

  /* ---------------- cards ---------------- */
  function parseCode(code) {
    if (typeof code !== 'string') return null;
    code = code.trim();
    if (code.length === 3 && code.slice(0, 2) === '10') code = 'T' + code[2];
    if (code.length !== 2) return null;
    var r = code[0].toUpperCase(), s = code[1].toLowerCase();
    if (RANKS.indexOf(r) < 0 || SUITS.indexOf(s) < 0) return null;
    return { r: r, s: s };
  }

  // 숫자 카드의 무늬 자리(카드 폭·높이에 대한 비율). 표준 덱 배치: 열 L·C·R, 아래 절반은 뒤집어 그린다
  var PL = 0.37, PC = 0.5, PR = 0.63;
  var PIPS = {
    2: [[PC, .2], [PC, .8]],
    3: [[PC, .2], [PC, .5], [PC, .8]],
    4: [[PL, .2], [PR, .2], [PL, .8], [PR, .8]],
    5: [[PL, .2], [PR, .2], [PC, .5], [PL, .8], [PR, .8]],
    6: [[PL, .2], [PR, .2], [PL, .5], [PR, .5], [PL, .8], [PR, .8]],
    7: [[PL, .2], [PR, .2], [PC, .35], [PL, .5], [PR, .5], [PL, .8], [PR, .8]],
    8: [[PL, .2], [PR, .2], [PC, .35], [PL, .5], [PR, .5], [PC, .65], [PL, .8], [PR, .8]],
    9: [[PL, .2], [PR, .2], [PL, .4], [PR, .4], [PC, .5], [PL, .6], [PR, .6], [PL, .8], [PR, .8]],
    10: [[PL, .2], [PR, .2], [PC, .3], [PL, .4], [PR, .4], [PL, .6], [PR, .6], [PC, .7], [PL, .8], [PR, .8]]
  };

  function cardEl(code, opts) {
    opts = opts || {};
    var el = document.createElement('div');
    el.className = 'pk-card';
    el.innerHTML = '<div class="pk-card-inner"><div class="pk-face"></div><div class="pk-back"></div></div>';
    if (opts.size != null) el.style.setProperty('--card-w', typeof opts.size === 'number' ? opts.size + 'px' : String(opts.size));
    setCard(el, code);
    if (opts.faceDown) el.classList.add('back');
    return el;
  }

  function setCard(el, code) {
    if (!el) return;
    var c = parseCode(code);
    var face = el.querySelector('.pk-face');
    el.classList.remove('suit-s', 'suit-h', 'suit-d', 'suit-c', 'red', 'black', 'court', 'unknown');
    if (!c) {
      el.dataset.code = '??';
      face.innerHTML = '';
      el.classList.add('unknown', 'back');
      el.setAttribute('aria-label', '뒷면 카드');
      return;
    }
    el.dataset.code = c.r + c.s;
    el.classList.add('suit-' + c.s, (c.s === 'h' || c.s === 'd') ? 'red' : 'black');
    if ('JQK'.indexOf(c.r) >= 0) el.classList.add('court');
    var rankTxt = c.r === 'T' ? '10' : c.r;
    var rankCls = c.r === 'T' ? 'pk-rank ten' : 'pk-rank';
    var corner = '<span class="' + rankCls + '">' + rankTxt + '</span>' + suitSvg(c.s);
    // 2026-12-11 사용자: 실제 고급 카드처럼. 숫자 카드는 실제 무늬 배치, A는 큰 장식 무늬, J·Q·K는 금박 틀의 양방향 그림판
    var mid;
    if (c.r === 'A') mid = '<div class="pk-ace">' + suitSvg(c.s) + '</div>';
    else if ('JQK'.indexOf(c.r) >= 0) {
      var half = '<span class="pk-cl">' + c.r + '</span>' + suitSvg(c.s);
      mid = '<div class="pk-court"><div class="pk-ch top">' + half + '</div><div class="pk-ch bot">' + half + '</div></div>';
    } else {
      var n = c.r === 'T' ? 10 : +c.r;
      mid = PIPS[n].map(function (q) {
        return '<div class="pk-p' + (q[1] > 0.52 ? ' flip' : '') + '" style="left:' + (q[0] * 100) + '%;top:' + (q[1] * 100) + '%">' + suitSvg(c.s) + '</div>';
      }).join('');
    }
    face.innerHTML =
      '<div class="pk-corner tl">' + corner + '</div>' + mid +
      '<div class="pk-corner br">' + corner + '</div>';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', rankTxt + SUIT_CHAR[c.s] + ' (' + SUIT_NAME[c.s] + ')');
  }

  function waitTransition(el, ms) {
    return new Promise(function (resolve) {
      var done = false;
      function fin() {
        if (done) return; done = true;
        el.removeEventListener('transitionend', onEnd);
        resolve();
      }
      function onEnd(e) { if (e.target === el && e.propertyName === 'transform') fin(); }
      el.addEventListener('transitionend', onEnd);
      setTimeout(fin, dur(ms) + 60);
    });
  }

  var FLIP_MS = 500;
  function flip(el, toCode) {
    if (!el) return Promise.resolve(el);
    if (toCode) setCard(el, toCode);
    if (!el.classList.contains('back')) return Promise.resolve(el);
    if (el.classList.contains('unknown')) {
      // nothing to reveal — keep it face down
      return Promise.resolve(el);
    }
    var inner = el.querySelector('.pk-card-inner');
    void inner.offsetWidth; // make sure the face-down state is rendered before flipping
    if (reduced()) inner.style.transitionDuration = '1ms';
    el.classList.remove('back');
    // little lift while turning
    if (!reduced() && canAnimate(el)) {
      el.animate([{ transform: 'none' }, { transform: 'translateY(-6px) scale(1.06)', offset: 0.45 }, { transform: 'none' }],
        { duration: T(FLIP_MS), easing: 'ease-out' });
    }
    if (!reduced()) inner.style.transitionDuration = T(FLIP_MS) + 'ms';
    return waitTransition(inner, T(FLIP_MS)).then(function () {
      inner.style.transitionDuration = '';
      return el;
    });
  }

  function tableOf(node) {
    return (node && node.closest && node.closest('.pk-table')) || document.querySelector('.pk-table');
  }

  var DEAL_MS = 440;
  function deal(code, target, opts) {
    opts = opts || {};
    var card = cardEl(code, { faceDown: !!opts.faceDown, size: opts.size });
    if (!target) return Promise.resolve(card);
    target.appendChild(card);
    if (reduced() || !canAnimate(card)) {
      return (reduced() ? Promise.resolve() : sleep(dly(opts.delay))).then(function () { return card; });
    }
    var to = center(card.getBoundingClientRect());
    var from;
    if (opts.from) {
      from = center(opts.from.getBoundingClientRect());
    } else {
      var t = tableOf(target);
      if (t) {
        var tr = t.getBoundingClientRect();
        from = { x: tr.left + tr.width / 2, y: tr.top + Math.min(36, tr.height * 0.08) };
      } else {
        from = { x: window.innerWidth / 2, y: -80 };
      }
    }
    var dx = from.x - to.x, dy = from.y - to.y;
    var rot = (dx > 0 ? -1 : 1) * (40 + Math.random() * 80);
    card.style.zIndex = '50';
    // 보드 카드는 반듯하게 줄 세우지 않고 딜러가 놓은 것처럼 조금씩 어긋나게 둔다
    if (target.classList && target.classList.contains('pk-board')) {
      card.style.rotate = ((Math.random() - 0.5) * 3.4).toFixed(2) + 'deg';
      card.style.translate = '0 ' + ((Math.random() - 0.5) * 4).toFixed(1) + 'px';
    }
    var anim = card.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + rot + 'deg) scale(0.7)', opacity: 0 },
      { opacity: 1, offset: 0.1 },
      { transform: 'translate(' + (dx * 0.03) + 'px,' + (dy * 0.03) + 'px) rotate(' + (rot * 0.04) + 'deg) scale(1.03)', opacity: 1, offset: 0.82 },
      { transform: 'translate(0,0) rotate(0deg) scale(1)', opacity: 1 }
    ], { duration: T(DEAL_MS), delay: dly(opts.delay), easing: 'cubic-bezier(.18,.8,.25,1)', fill: 'backwards' });
    return finished(anim).then(function () { card.style.zIndex = ''; return card; });
  }

  /* ---------------- chips ---------------- */
  function breakdown(amount) {
    var out = [];
    var rest = Math.max(0, Math.round(+amount || 0));
    for (var i = 0; i < DENOMS.length; i++) {
      var d = DENOMS[i], n = Math.floor(rest / d);
      if (n > 0) { out.push({ d: d, n: n }); rest -= n * d; }
    }
    return out;
  }
  var MAX_PER_COL = 8, MAX_COLS = 4;
  function stackColumns(amount) {
    var cols = [];
    var parts = breakdown(amount);
    for (var i = 0; i < parts.length && cols.length < MAX_COLS; i++) {
      var n = parts[i].n;
      while (n > 0 && cols.length < MAX_COLS) {
        var k = Math.min(n, MAX_PER_COL);
        cols.push({ d: parts[i].d, n: k });
        n -= k;
      }
    }
    return cols;
  }

  /* ---- 자연스러운 칩 더미 (사용자 요청: 획일적이지 않게) ----
     같은 금액이면 늘 같은 모양이 나오도록 금액을 씨앗으로 쓴다(다시 그릴 때 흔들리지 않게).
     1) 큰 칩 몇 개를 작은 칩으로 헐어 색을 섞고, 칩 수는 금액(BB)에 따라 늘린다 — 덩치가 곧 금액이라는 정보.
     2) 기둥 높이를 들쭉날쭉하게 자르고, 많으면 두 줄(뒤·앞)로 놓는다.
     3) 칩마다 조금씩 어긋나게, 기둥마다 살짝 기울게 쌓는다. 줄무늬 방향도 제각각. */
  function hashStr(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function seeded(seed) {
    var x = (seed >>> 0) || 0x9e3779b9;
    return function () { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  }
  function chipTarget(amount, cap) {
    var bb = BB_SIZE > 0 ? amount / BB_SIZE : 0;
    var t = bb > 0 ? Math.round(2 + 4.4 * Math.log(1 + bb) / Math.LN2) : 0;
    return Math.max(1, Math.min(cap || 34, t));
  }
  function richBreakdown(amount, target, rnd) {
    var cnt = {}, total = 0;
    breakdown(Math.max(1, Math.round(amount / VIS))).forEach(function (p) { cnt[p.d] = p.n; total += p.n; });
    for (var guard = 0; total < target && guard < 80; guard++) {
      var done = false, held = false;
      for (var i = 0; i < DENOMS.length - 1 && !done; i++) {
        var d = DENOMS[i], d2 = DENOMS[i + 1], r = d / d2;
        if (!cnt[d] || total + r - 1 > target + 2) continue;
        if (cnt[d] > 1 && rnd() < 0.3) { held = true; continue; }   // 가끔은 큰 칩을 남겨 색이 섞이게
        cnt[d]--; cnt[d2] = (cnt[d2] || 0) + r; total += r - 1; done = true;
      }
      if (!done && !held) break;   // 남겨 둔 칩 때문에 못 헐었으면 다음 바퀴에 다시 (큰 금액이 칩 서너 개로 그려지던 문제)
    }
    return DENOMS.filter(function (d) { return cnt[d] > 0; }).map(function (d) { return { d: d, n: cnt[d] }; });
  }
  function layoutStack(amount, o) {
    o = o || {};
    amount = Math.max(0, Math.round(+amount || 0));
    var rnd = seeded(hashStr(amount + '|' + (o.salt || '')));
    var maxCols = o.maxCols || 6, cap = o.cap || 34;
    var target = chipTarget(amount, cap), cols = [];
    function build(parts) {
      var out = [];
      parts.forEach(function (p) {
        var n = p.n;
        while (n > 0 && out.length <= maxCols) {
          var hmax = 5 + Math.floor(rnd() * 5);                // 기둥 높이 5~9
          var k = Math.min(n, hmax);
          if (n - k === 1 && k > 2) k -= 1;                    // 한 개만 남기지 않는다(둘이면 낱칩처럼 보여 자연스럽다)
          out.push({ d: p.d, n: k });
          n -= k;
        }
      });
      return out;
    }
    // 기둥이 너무 많으면 칩 수를 줄여(큰 칩으로 바꿔) 다시 쌓는다
    for (var tries = 0; tries < 6; tries++) {
      cols = build(richBreakdown(amount, target, rnd));
      if (cols.length <= maxCols) break;
      target = Math.max(1, Math.floor(target * 0.6));
    }
    if (cols.length > maxCols) cols = cols.slice(0, maxCols);
    var back = [], front = [];
    if (cols.length <= 3 || o.oneRow) front = cols.slice();
    else {
      var order = cols.slice().sort(function (a, b) { return b.n - a.n; });
      var nb = Math.ceil(cols.length / 2);
      back = order.slice(0, nb); front = order.slice(nb);
      // 같은 줄 안에서는 섞어서 높이가 계단처럼 보이지 않게
      back.sort(function () { return rnd() - 0.5; }); front.sort(function () { return rnd() - 0.5; });
    }
    var out = [], w = 0, nm = 1, ym = 0;
    function place(list, x0, y0, z) {
      list.forEach(function (c, i) {
        var x = x0 + i * 1.07 + (rnd() - 0.5) * 0.09, y = y0 + rnd() * 0.07;
        var lean = (rnd() - 0.5) * 0.03, chips = [];
        for (var k = 0; k < c.n; k++) {
          var slip = rnd() < 0.12 ? (rnd() - 0.5) * 0.16 : (rnd() - 0.5) * 0.05;   // 가끔 하나가 삐져나온다
          chips.push({ jx: +(lean * k + slip).toFixed(3), rot: Math.floor(rnd() * 45), so: Math.floor(rnd() * 12) });
        }
        x = Math.max(0, x);
        out.push({ d: c.d, n: c.n, x: +x.toFixed(3), y: +y.toFixed(3), z: z, chips: chips });
        w = Math.max(w, x + 1.06); nm = Math.max(nm, c.n); ym = Math.max(ym, y);
      });
    }
    place(back, front.length >= back.length ? 0.5 : 0.04, 0.34, 1);
    place(front, back.length && front.length < back.length ? 0.55 : 0.04, 0, 2);
    return { cols: out, w: +w.toFixed(3), nm: nm, ym: +ym.toFixed(3) };
  }
  function chipHTML(d, i, txt, v) {
    var st = i != null ? '--i:' + i + ';' : '';
    if (v) st += '--jx:' + v.jx + ';--rot:' + v.rot + 'deg;--so:' + v.so + ';';
    return '<span class="pk-chip" data-d="' + d + '"' + (st ? ' style="' + st + '"' : '') + '>' +
      (txt ? '<span class="pk-chip-txt">' + txt + '</span>' : '') + '</span>';
  }

  function chipStackEl(amount, opts) {
    var el = document.createElement('div');
    el.className = 'pk-stack';
    updateChipStack(el, amount, opts);
    return el;
  }

  function updateChipStack(el, amount, opts) {
    if (!el) return;
    opts = opts || el._pkOpts || {};
    el._pkOpts = opts;
    amount = Math.max(0, Math.round(+amount || 0));
    el.dataset.amount = String(amount);
    el.classList.toggle('empty', amount === 0);
    var L = layoutStack(amount, opts);
    var html = '<div class="pk-stack-chips" style="--w:' + L.w + ';--nm:' + L.nm + ';--ym:' + L.ym + '">';
    for (var c = 0; c < L.cols.length; c++) {
      var col = L.cols[c];
      html += '<div class="pk-stack-col" style="--n:' + col.n + ';--x:' + col.x + ';--y:' + col.y + ';--z:' + col.z + '">';
      for (var i = 0; i < col.n; i++) html += chipHTML(col.d, i, null, col.chips[i]);
      html += '</div>';
    }
    html += '</div><div class="pk-stack-label" title="칩 ' + amount.toLocaleString('en-US') + '">' + formatAmt(amount) + '</div>';
    el.innerHTML = html;
  }

  var CHIP_MS = 560;
  function flyingChip(d, x, y, size) {
    var c = document.createElement('span');
    c.className = 'pk-chip pk-flying tilt';
    c.dataset.d = d;
    c.style.setProperty('--chip-size', size + 'px');
    c.style.setProperty('--chip-gap', (size * 0.15) + 'px');
    c.style.setProperty('--rot', Math.floor(Math.random() * 45) + 'deg');
    c.style.left = (x - size / 2) + 'px';
    c.style.top = (y - size * 0.3) + 'px';
    document.body.appendChild(c);
    return c;
  }
  function flightChips(amount, cap) {
    var out = [];
    richBreakdown(amount, Math.min(cap, chipTarget(amount, cap)), Math.random).forEach(function (p) {
      for (var i = 0; i < p.n && out.length < cap; i++) out.push(p.d);
    });
    return out;
  }
  function moveChips(amount, fromEl, toEl, opts) {
    opts = opts || {};
    amount = Math.round(+amount || 0);
    if (!fromEl || !toEl || amount <= 0) return Promise.resolve();
    var delay = dly(opts.delay);
    if (reduced()) return Promise.resolve();
    var a = center(fromEl.getBoundingClientRect());
    var b = center(toEl.getBoundingClientRect());
    var chips = flightChips(amount, opts.max || 12);
    var size = chipSizeOf(toEl);
    var dx = b.x - a.x, dy = b.y - a.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var arc = Math.min(70, dist * 0.2) * (opts.flat ? 0.15 : 1);
    var spread = opts.spread != null ? opts.spread : 12;
    var jobs = chips.map(function (d, i) {
      var sx = (Math.random() - 0.5) * 16, sy = (Math.random() - 0.5) * 10;
      var c = flyingChip(d, a.x + sx, a.y + sy, size);
      if (!canAnimate(c)) { c.remove(); return Promise.resolve(); }
      var ex = dx - sx + (Math.random() - 0.5) * spread * 2, ey = dy - sy + (Math.random() - 0.5) * spread - i * 1.5;
      var up = arc * (0.6 + Math.random() * 0.8), side = (Math.random() - 0.5) * dist * 0.12;
      var anim = c.animate([
        { transform: 'translate(0,0) scale(0.9)', opacity: 0 },
        { opacity: 1, offset: 0.08 },
        { transform: 'translate(' + (ex / 2 + side) + 'px,' + (ey / 2 - up) + 'px) scale(1.1)', offset: 0.5 },
        { transform: 'translate(' + ex + 'px,' + (ey + 1) + 'px) scale(1)', opacity: 1, offset: 0.88 },
        { transform: 'translate(' + ex + 'px,' + (ey - 4) + 'px) scale(1)', opacity: 1, offset: 0.94 },
        { transform: 'translate(' + ex + 'px,' + ey + 'px) scale(1)', opacity: 1 }
      ], { duration: T(CHIP_MS * (0.85 + Math.random() * 0.35)), delay: delay + T(i * 42 + Math.random() * 40), easing: 'cubic-bezier(.35,.1,.25,1)', fill: 'both' });
      return finished(anim).then(function () { return c; });
    });
    return Promise.all(jobs).then(function (cs) {
      // 도착한 칩은 잠깐 머물렀다가 사라진다(바로 뒤에 실제 더미가 그려진다)
      return sleep(T(opts.hold != null ? opts.hold : 60)).then(function () { cs.forEach(function (c) { if (c && c.remove) c.remove(); }); });
    });
  }

  /* 숫자가 올라가거나 내려가는 것을 보여 준다 (팟, 남은 스택) */
  function countTo(el, from, to, ms, fmtFn) {
    if (!el) return Promise.resolve();
    fmtFn = fmtFn || formatAmt;
    if (reduced() || from === to) { el.textContent = fmtFn(to); return Promise.resolve(); }
    var t0 = performance.now(), d = T(ms || 500), tok = (el._pkCount = (el._pkCount || 0) + 1);
    return new Promise(function (resolve) {
      function step(now) {
        if (el._pkCount !== tok) return resolve();
        var k = Math.min(1, (now - t0) / d), e = 1 - Math.pow(1 - k, 3);
        el.textContent = fmtFn(from + (to - from) * e);
        if (k < 1) requestAnimationFrame(step); else { el.textContent = fmtFn(to); resolve(); }
      }
      requestAnimationFrame(step);
    });
  }

  /* 테이블 가운데를 스치는 한 줄 알림 (플랍 · 턴 · 리버 · 쇼다운) */
  function banner(tableEl, html, opts) {
    opts = opts || {};
    if (!tableEl || reduced()) return Promise.resolve();
    var b = document.createElement('div');
    b.className = 'pk-banner' + (opts.type ? ' ' + opts.type : '');
    b.innerHTML = '<span>' + html + '</span>';
    b.style.setProperty('--ms', T(opts.ms || 1100) + 'ms');
    tableEl.appendChild(b);
    return sleep(T(opts.ms || 1100)).then(function () { b.remove(); });
  }

  /* 이긴 쪽에 금빛 조각이 한 번 튄다 */
  // host를 주면 조각을 host 안의 overflow:hidden 층(.pk-fx)에 붙이고 좌표도 host 기준으로 바꾼다 (회의 #14 X2: 패널 위로 날아가 겹치지 않게)
  function burst(el, n, host) {
    if (!el || reduced()) return;
    var c = center(el.getBoundingClientRect()), layer = document.body;
    if (host) {
      layer = host.querySelector(':scope > .pk-fx');
      if (!layer) { layer = document.createElement('div'); layer.className = 'pk-fx'; layer.setAttribute('aria-hidden', 'true'); host.appendChild(layer); }
      var hr = host.getBoundingClientRect();
      c = { x: c.x - hr.left - host.clientLeft, y: c.y - hr.top - host.clientTop };
    }
    for (var i = 0; i < (n || 14); i++) {
      var s = document.createElement('span');
      s.className = 'pk-spark';
      s.style.left = c.x + 'px'; s.style.top = c.y + 'px';
      layer.appendChild(s);
      var ang = Math.random() * Math.PI * 2, r = 40 + Math.random() * 70;
      (function (s) {
        if (!canAnimate(s)) { s.remove(); return; }
        finished(s.animate([
          { transform: 'translate(-50%,-50%) scale(.4)', opacity: 1 },
          { transform: 'translate(calc(-50% + ' + (Math.cos(ang) * r) + 'px), calc(-50% + ' + (Math.sin(ang) * r - 20) + 'px)) scale(1)', opacity: 1, offset: 0.6 },
          { transform: 'translate(calc(-50% + ' + (Math.cos(ang) * r * 1.15) + 'px), calc(-50% + ' + (Math.sin(ang) * r + 26) + 'px)) scale(.3)', opacity: 0 }
        ], { duration: T(700 + Math.random() * 500), easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' })).then(function () { s.remove(); });
      })(s);
    }
  }

  /* ---------------- chip selector (bet builder) ---------------- */
  function chipSelector(container, o) {
    o = o || {};
    var min = Math.max(0, +o.min || 0);
    var max = Math.max(0, +o.max || 0);
    var step = Math.max(1, +o.step || 1);
    var pot = 0, callTo = 0;
    var onChange = typeof o.onChange === 'function' ? o.onChange : null;
    if (min > max) min = max;

    var root = document.createElement('div');
    root.className = 'pk-selector';
    root.innerHTML =
      '<div class="pk-sel-top"><div class="pk-sel-preview"></div>' +
      '<div class="pk-sel-amount"><span class="pk-sel-amount-big"></span><span class="pk-sel-amount-exact"></span></div></div>' +
      '<div class="pk-sel-chips" role="group" aria-label="칩 (클릭: 추가, 우클릭/Shift+클릭: 빼기)"></div>' +
      '<div class="pk-sel-quick">' +
      '<button type="button" class="pk-qbtn" data-q="min">최소</button>' +
      '<button type="button" class="pk-qbtn" data-q="half">½팟</button>' +
      '<button type="button" class="pk-qbtn" data-q="tq">¾팟</button>' +
      '<button type="button" class="pk-qbtn" data-q="pot">팟</button>' +
      '<button type="button" class="pk-qbtn" data-q="allin">올인</button>' +
      '<button type="button" class="pk-qbtn" data-q="clear">지우기</button></div>' +
      '<div class="pk-sel-range"><input type="range" class="pk-sel-slider" step="any" aria-label="베팅 금액">' +
      '<input type="number" class="pk-sel-input" inputmode="decimal" aria-label="베팅 금액 입력(BB)"><span class="pk-sel-unit">BB</span></div>';
    container.appendChild(root);

    var preview = root.querySelector('.pk-sel-preview');
    var big = root.querySelector('.pk-sel-amount-big');
    var exact = root.querySelector('.pk-sel-amount-exact');
    var chipsBox = root.querySelector('.pk-sel-chips');
    var slider = root.querySelector('.pk-sel-slider');
    var input = root.querySelector('.pk-sel-input');
    var stack = chipStackEl(0);
    preview.appendChild(stack);

    function norm(v) {
      v = Number(v);
      if (!isFinite(v)) v = min;
      if (v >= max) return max;
      v = Math.round(v / step) * step;
      if (v > max) v = max;
      if (v < min) v = min;
      return v;
    }
    var value = norm(o.value != null ? o.value : min);

    function buildChips() {
      var ds = DENOMS.filter(function (d) { return d <= max && d >= step && d * 1000 >= max; }).slice(0, 6);
      if (!ds.length) {
        var fb = DENOMS.filter(function (d) { return d <= Math.max(max, 1); });
        ds = [fb[0] || 1];
      }
      ds.reverse(); // small -> large, left to right
      chipsBox.innerHTML = ds.map(function (d) {
        return '<button type="button" class="pk-chip-btn" data-d="' + d + '" title="+' + d.toLocaleString('en-US') +
          ' (우클릭/Shift: −)">' + chipHTML(d, null, formatChips(d)) + '</button>';
      }).join('');
    }

    function render() {
      updateChipStack(stack, value);
      big.textContent = formatAmt(value);
      exact.textContent = '칩 ' + value.toLocaleString('en-US') + (value === max && max > 0 ? ' · 올인' : '');
      slider.min = String(min);
      slider.max = String(max);
      slider.value = String(value);
      // 입력칸도 BB 단위(회의 #5): 칩이 아니라 BB 몇 개인지로 적는다
      if (document.activeElement !== input) input.value = BB_SIZE > 0 ? trimNum(value / BB_SIZE, 1) : String(value);
      if (BB_SIZE > 0) { input.min = trimNum(min / BB_SIZE, 1); input.max = trimNum(max / BB_SIZE, 1); input.step = '0.1'; input.title = 'BB 단위'; }
      else { input.min = String(min); input.max = String(max); input.step = String(step); }
      root.querySelectorAll('[data-q="half"],[data-q="tq"],[data-q="pot"]').forEach(function (b) { b.disabled = !(pot > 0); });
      slider.disabled = input.disabled = max <= min;
    }

    function setValue(v) {
      var nv = norm(v);
      var changed = nv !== value;
      value = nv;
      render();
      if (changed && onChange) onChange(value);
      return value;
    }

    function adjust(d, sign) { setValue(value + sign * d); }

    chipsBox.addEventListener('click', function (e) {
      var b = e.target.closest('.pk-chip-btn'); if (!b) return;
      adjust(+b.dataset.d, e.shiftKey ? -1 : 1);
    });
    chipsBox.addEventListener('contextmenu', function (e) {
      var b = e.target.closest('.pk-chip-btn'); if (!b) return;
      e.preventDefault();
      adjust(+b.dataset.d, -1);
    });
    root.querySelector('.pk-sel-quick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]'); if (!b || b.disabled) return;
      var q = b.dataset.q;
      if (q === 'min' || q === 'clear') setValue(min);
      else if (q === 'allin') setValue(max);
      else if (q === 'half') setValue(callTo + pot * 0.5);
      else if (q === 'tq') setValue(callTo + pot * 0.75);
      else if (q === 'pot') setValue(callTo + pot);
    });
    slider.addEventListener('input', function () { setValue(slider.value); });
    function fromInput() { var v = parseFloat(input.value); if (!isFinite(v)) return; setValue(BB_SIZE > 0 ? v * BB_SIZE : v); }
    function showInput() { input.value = BB_SIZE > 0 ? trimNum(value / BB_SIZE, 1) : String(value); }
    input.addEventListener('change', function () { fromInput(); showInput(); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { fromInput(); showInput(); } });
    input.addEventListener('blur', showInput);

    buildChips();
    render();

    return {
      el: root,
      getValue: function () { return value; },
      setValue: setValue,
      setRange: function (mn, mx) {
        min = Math.max(0, +mn || 0); max = Math.max(0, +mx || 0);
        if (min > max) min = max;
        buildChips();
        setValue(value);
      },
      setPot: function (p, base) { pot = Math.max(0, +p || 0); callTo = Math.max(0, +base || 0); render(); },   // base: 상대가 이번 스트리트에 낸 총액(레이즈할 때만 0보다 크다)
      destroy: function () { root.remove(); }
    };
  }

  /* ---------------- toast / highlight ---------------- */
  var toastBox = null;
  function toast(html, opts) {
    opts = opts || {};
    var type = opts.type === 'good' || opts.type === 'bad' ? opts.type : 'info';
    var ms = opts.ms != null ? +opts.ms : 2500;
    if (!toastBox || !toastBox.isConnected) {
      toastBox = document.createElement('div');
      toastBox.className = 'pk-toasts';
      toastBox.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastBox);
    }
    // 회의 #16: 머리줄(속도·문항 선택)을 가리지 않게, 머리줄이 보이면 그 아래에 띄운다
    // 2차 리뷰: 대회명·단계 배지(#hand-title·#hand-meta)도 가리지 않게, 화면 위쪽에 보이면 그 아래로 내린다
    var hd = document.querySelector('header'), top = hd ? Math.round(hd.getBoundingClientRect().bottom) : 0;
    var hm = document.getElementById('hand-meta');
    if (hm && hm.offsetParent) { var r = hm.getBoundingClientRect(); if (r.bottom > top && r.bottom < window.innerHeight * 0.4) top = Math.round(r.bottom); }
    toastBox.style.top = Math.max(16, top + 8) + 'px';
    var t = document.createElement('div');
    t.className = 'pk-toast ' + type;
    t.setAttribute('role', 'status');
    t.innerHTML = html;
    toastBox.appendChild(t);
    while (toastBox.children.length > 4) toastBox.firstElementChild.remove();
    return new Promise(function (resolve) {
      setTimeout(function () {
        t.classList.add('out');
        setTimeout(function () { t.remove(); resolve(); }, reduced() ? 1 : 230);
      }, ms);
    });
  }

  // 회의 #17 F-22: 새 결정 화면이 열릴 때 앞 화면의 토스트가 버튼·안내를 덮지 않게 남은 토스트를 모두 지운다
  function clearToast() {
    if (toastBox && toastBox.isConnected) toastBox.innerHTML = '';
    var left = document.querySelectorAll('.pk-toast');
    for (var i = 0; i < left.length; i++) left[i].remove();
  }

  var HL = { good: '61,220,132', bad: '255,90,95', info: '79,195,247' };
  function highlight(el, type) {
    if (!el) return Promise.resolve();
    var c = HL[type] || HL.good;
    if (!canAnimate(el)) return Promise.resolve();
    var base = getComputedStyle(el).boxShadow;
    base = base && base !== 'none' ? ', ' + base : '';
    var anim = el.animate([
      { boxShadow: '0 0 0 0 rgba(' + c + ',0)' + base },
      { boxShadow: '0 0 0 4px rgba(' + c + ',.95), 0 0 26px 8px rgba(' + c + ',.6)' + base, offset: 0.3 },
      { boxShadow: '0 0 0 4px rgba(' + c + ',.7), 0 0 18px 4px rgba(' + c + ',.4)' + base, offset: 0.6 },
      { boxShadow: '0 0 0 0 rgba(' + c + ',0)' + base }
    ], { duration: dur(1000), easing: 'ease-out' });
    return finished(anim);
  }

  function setFourColor(on) {
    document.documentElement.classList.toggle('pk-four-color', !!on);
  }

  /* extra (not in the contract): force reduced motion on/off; null = follow the OS setting */
  function setReducedMotion(v) {
    reducedOverride = v == null ? null : !!v;
    document.documentElement.classList.toggle('pk-reduced-motion', reducedOverride === true);
  }

  /* =====================================================================
     Betting motion: speech bubble, animateBet (stack-then-push), dragBet
     ===================================================================== */
  function chipSizeOf(el) {
    var host = el && el.isConnected ? el : document.body;
    var probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:var(--chip-size);height:0';
    host.appendChild(probe);
    var w = probe.offsetWidth; probe.remove();
    return w > 0 ? w : 30;
  }
  function chipGapOf(el) { return chipSizeOf(el) * 0.15; }
  function flatChips(amount, cap) {
    var out = [];
    breakdown(amount).forEach(function (p) {
      for (var i = 0; i < p.n && out.length < cap; i++) out.push(p.d);
    });
    return out;
  }
  function shakeTable(seatEl) {
    var t = tableOf(seatEl);
    if (!t || reduced() || !canAnimate(t)) return;
    t.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(0,2px)' },
      { transform: 'translate(-1px,-1px)' }, { transform: 'translate(1px,1px)' }, { transform: 'translate(0,0)' }
    ], { duration: 180, easing: 'ease-out' });
  }

  /* speech bubble above a seat's nameplate. Returns a Promise resolved when it disappears. */
  function bubble(seatEl, html, opts) {
    opts = opts || {};
    if (!seatEl) return Promise.resolve();
    var anchor = seatEl.querySelector('.pk-nameplate') || seatEl;
    var r = anchor.getBoundingClientRect();
    var b = document.createElement('div');
    b.className = 'pk-bubble' + (opts.type ? ' ' + opts.type : '');
    b.innerHTML = html;
    b.setAttribute('role', 'status');
    b.style.left = (r.left + r.width / 2) + 'px';
    b.style.top = (r.top - 8) + 'px';
    document.body.appendChild(b);
    var ms = opts.ms != null ? +opts.ms : 1500;
    return new Promise(function (resolve) {
      setTimeout(function () {
        b.classList.add('out');
        setTimeout(function () { b.remove(); resolve(); }, reduced() ? 1 : 220);
      }, T(ms));
    });
  }

  /* -------- animateBet: 칩이 내 더미에서 나와 베팅 자리로 간다. 넣는 방식은 액션과 금액에 따라 달라진다 --------
     콜은 바닥을 밀어서, 벳·레이즈는 쌓아서 밀거나 하나씩 던져서, 올인은 더미째 민다 (늘 같은 동작이면 기계처럼 보인다) */
  function animateBet(amount, seatEl, opts) {
    opts = opts || {};
    amount = Math.round(+amount || 0);
    if (!seatEl || amount <= 0) return Promise.resolve();
    var pileEl = seatEl.querySelector('.pk-seatchips');
    var fromEl = opts.from || (pileEl && pileEl.offsetWidth > 8 ? pileEl : null) || seatEl.querySelector('.pk-stackval') || seatEl;
    var toEl = opts.to || seatEl.querySelector('.pk-bet') || seatEl;
    if (opts.allin) bubble(seatEl, opts.say || '올인!', { type: 'allin', ms: 1700 });
    if (reduced()) return Promise.resolve();
    var a = center(fromEl.getBoundingClientRect());
    var b = center(toEl.getBoundingClientRect());
    var size = chipSizeOf(toEl), gap = size * 0.15;
    if (opts.allin) return pushBlock(amount, a, b, seatEl, size);
    var style = opts.style || (opts.kind === 'call' || opts.kind === 'post' ? 'slide' : (hashStr(amount + '|' + opts.kind) % 2 ? 'toss' : 'stack'));
    if (style === 'toss') return moveChips(amount, fromEl, toEl, { max: 10, spread: 9, hold: 40 });
    if (style === 'slide') return moveChips(amount, fromEl, toEl, { max: 8, flat: true, spread: 7, hold: 40 });
    return stackAndPush(amount, a, b, seatEl, size, gap);
  }

  function stackAndPush(amount, a, b, seatEl, size, gap) {
    var p = { x: a.x + (b.x - a.x) * 0.55, y: a.y + (b.y - a.y) * 0.55 };
    var pile = document.createElement('div');
    pile.className = 'pk-pile';
    pile.style.left = (p.x - size / 2) + 'px';
    pile.style.top = (p.y + size / 2) + 'px';
    pile.style.setProperty('--chip-size', size + 'px');
    document.body.appendChild(pile);
    pile.style.setProperty('--chip-gap', gap + 'px');
    var chips = flightChips(amount, 9).sort(function (x, y) { return y - x; });
    var jobs = chips.map(function (d, i) {
      var c = document.createElement('span');
      c.className = 'pk-chip';
      c.dataset.d = d;
      c.style.bottom = (i * gap) + 'px';
      c.style.setProperty('--jx', ((Math.random() - 0.5) * 0.07).toFixed(3));
      c.style.setProperty('--rot', Math.floor(Math.random() * 45) + 'deg');
      pile.appendChild(c);
      var fx = a.x - p.x, fy = a.y - p.y + i * gap;
      return finished(c.animate([
        { transform: 'translate(' + fx + 'px,' + fy + 'px) scale(.85)', opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { transform: 'translate(0,-9px) scale(1)', opacity: 1, offset: 0.72 },
        { transform: 'translate(0,1.5px) scale(1.03,.94)', offset: 0.86 },
        { transform: 'translate(0,0) scale(1)', opacity: 1 }
      ], { duration: T(300), delay: T(i * 70), easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'both' }));
    });
    var label = document.createElement('span');
    label.className = 'pk-pile-label';
    label.textContent = formatAmt(amount);
    label.style.bottom = (size * 0.3 - 9) + 'px';
    return Promise.all(jobs).then(function () {
      pile.appendChild(label);
      return sleep(T(140));
    }).then(function () {
      var dx = b.x - p.x, dy = b.y - p.y;
      return finished(pile.animate([
        { transform: 'translate(0,0)' },
        { transform: 'translate(' + (dx * -0.04) + 'px,' + (dy * -0.04) + 'px)', offset: 0.12 },
        { transform: 'translate(' + (dx * 1.04) + 'px,' + (dy * 1.04) + 'px)', offset: 0.82 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px)' }
      ], { duration: T(400), easing: 'cubic-bezier(.45,0,.25,1)', fill: 'forwards' }));
    }).then(function () { pile.remove(); });
  }

  function pushBlock(amount, a, b, seatEl, size) {
    var wrap = document.createElement('div');
    wrap.className = 'pk-pile block';
    wrap.style.left = a.x + 'px';
    wrap.style.top = a.y + 'px';
    wrap.style.setProperty('--chip-size', size + 'px');
    var st = chipStackEl(amount, { salt: 'push', maxCols: 5, cap: 30 });
    st.classList.add('row');
    wrap.appendChild(st);
    document.body.appendChild(wrap);
    var dx = b.x - a.x, dy = b.y - a.y;
    return finished(st.animate([
      { transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }
    ], { duration: T(240), easing: 'ease-out', fill: 'both' })).then(function () {
      return sleep(T(380));
    }).then(function () {
      return finished(st.animate([
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: 'translate(' + (dx * -0.05) + 'px,' + (dy * -0.05) + 'px) scale(1.05,.97)', offset: 0.18 },
        { transform: 'translate(' + (dx * 1.04) + 'px,' + (dy * 1.04) + 'px) scale(1.02)', offset: 0.84 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(1)', opacity: 1 }
      ], { duration: T(560), easing: 'cubic-bezier(.5,0,.25,1)', fill: 'forwards' }));
    }).then(function () {
      shakeTable(seatEl);
      wrap.remove();
    });
  }

  /* -------- dragBet: interactive chip staging + push-across-the-line betting for my seat -------- */
  var DRAG_HELP = '칩을 끌어다 쌓고, 쌓은 칩을 베팅 라인 너머로 밀면 베팅. 말없이 큰 칩 하나만 던지면 실전에선 \'콜\'로 처리돼요(싱글 칩 룰) — 올인은 \'올인\' 선언 후 스택 전체를 밀어 넣으세요.';

  function usefulDenoms(max, step) {
    var ds = DENOMS.filter(function (d) { return d <= max && d >= step && d * 1000 >= max; }).slice(0, 6);
    if (!ds.length) {
      var fb = DENOMS.filter(function (d) { return d <= Math.max(max, 1); });
      ds = [fb[0] || 1];
    }
    return ds.reverse(); // small -> large
  }
  function greedyList(v) {
    var out = [];
    breakdown(v).forEach(function (p) { for (var i = 0; i < p.n; i++) out.push(p.d); });
    return out;
  }
  function sumList(l) { var s = 0; for (var i = 0; i < l.length; i++) s += l[i]; return s; }

  function dragBet(seatEl, o) {
    o = o || {};
    var min = Math.max(0, +o.min || 0);
    var max = Math.max(0, +o.max || 0);
    var toCall = Math.max(0, +o.toCall || 0);
    var pot = Math.max(0, +o.pot || 0);
    var step = Math.max(1, +o.step || 1);
    var onChange = typeof o.onChange === 'function' ? o.onChange : null;
    var onCommit = typeof o.onCommit === 'function' ? o.onCommit : null;
    var staged = [];       // list of chip denominations the player has put in front of them
    var busy = false;
    var destroyed = false;
    var MAX_COLS_STAGE = 6;

    var betEl = seatEl.querySelector('.pk-bet');
    seatEl.classList.add('pk-dragbet-on');

    var tray = document.createElement('div');
    tray.className = 'pk-tray';
    tray.setAttribute('role', 'group');
    tray.setAttribute('aria-label', '칩 트레이 (끌어오거나 탭해서 쌓기)');
    tray.title = '칩을 끌어 앞으로 가져오거나 탭해서 쌓으세요';

    var stage = document.createElement('div');
    stage.className = 'pk-stage';
    stage.title = DRAG_HELP;
    stage.innerHTML =
      '<div class="pk-line"><span>베팅 라인</span></div>' +
      '<button type="button" class="pk-mini pk-help" aria-label="도움말">?</button>' +
      '<div class="pk-stage-body">' +
        '<div class="pk-stage-empty">칩을 여기로 끌어오거나 탭해서 쌓으세요</div>' +
        '<div class="pk-stage-pile" aria-label="내 앞에 쌓은 칩 (라인 너머로 밀면 베팅, 칩 클릭 시 하나 빼기)"></div>' +
        '<div class="pk-stage-info"><span class="pk-stage-amt"></span><span class="pk-stage-hint"></span></div>' +
      '</div>' +
      '<div class="pk-stage-btns">' +
        '<button type="button" class="pk-mini" data-act="undo">되돌리기</button>' +
        '<button type="button" class="pk-mini allin" data-act="allin">모두 넣기(올인)</button>' +
      '</div>';

    if (betEl && betEl.nextSibling) seatEl.insertBefore(stage, betEl.nextSibling); else seatEl.appendChild(stage);
    seatEl.appendChild(tray);

    var pile = stage.querySelector('.pk-stage-pile');
    var amtEl = stage.querySelector('.pk-stage-amt');
    var hintEl = stage.querySelector('.pk-stage-hint');

    function value() { return sumList(staged); }

    function buildTray() {
      tray.innerHTML = usefulDenoms(max, step).map(function (d) {
        return '<div class="pk-tray-slot" data-d="' + d + '" role="button" tabindex="0" title="' +
          d.toLocaleString('en-US') + ' 칩 — 탭: 추가 / 끌기: 앞으로 가져오기">' +
          chipHTML(d, 0) + chipHTML(d, 1) + chipHTML(d, 2, formatChips(d)) + '</div>';
      }).join('');
    }

    function normalize() {
      // clamp to max, and colour-up if the pile would get too wide
      if (value() > max) staged = greedyList(max);
      var cols = 0, counts = {};
      staged.forEach(function (d) { counts[d] = (counts[d] || 0) + 1; });
      Object.keys(counts).forEach(function (d) { cols += Math.ceil(counts[d] / MAX_PER_COL); });
      if (cols > MAX_COLS_STAGE) staged = greedyList(value());
    }

    function render() {
      var v = value();
      var counts = {};
      staged.forEach(function (d) { counts[d] = (counts[d] || 0) + 1; });
      var html = '';
      DENOMS.forEach(function (d) {
        var n = counts[d] || 0;
        while (n > 0) {
          var k = Math.min(n, MAX_PER_COL);
          html += '<div class="pk-stack-col" data-d="' + d + '" style="--n:' + k + '">';
          var jr = seeded(hashStr(d + '|' + n));
          for (var i = 0; i < k; i++) html += chipHTML(d, i, null, { jx: +((jr() - 0.5) * 0.07).toFixed(3), rot: Math.floor(jr() * 45), so: Math.floor(jr() * 12) });
          html += '</div>';
          n -= k;
        }
      });
      pile.innerHTML = html;
      stage.classList.toggle('has-chips', v > 0);
      amtEl.textContent = v > 0 ? formatAmt(v) : '';
      amtEl.title = v.toLocaleString('en-US');
      var hint = '', warn = false;
      if (v > 0) {
        if (v >= max) hint = '올인';
        else if (toCall > 0 && v === toCall) hint = '콜';
        else if (v < min && v !== toCall) {
          warn = true;
          hint = (toCall > 0 ? '최소 레이즈 ' : '최소 벳 ') + formatAmt(min);
          if (toCall > 0 && v < toCall) hint = '콜 ' + formatAmt(toCall) + ' · ' + hint;
        } else hint = toCall > 0 ? '레이즈' : '벳';
        if (!warn && pot > 0 && v < max && v !== toCall) hint += ' · 팟의 ' + Math.round(v / pot * 100) + '%';
      }
      hintEl.textContent = hint;
      hintEl.classList.toggle('warn', warn);
    }

    function changed(silent) {
      normalize();
      render();
      if (!silent && onChange) onChange(value());
    }

    function bounceTop(d) {
      if (reduced()) return;
      var cols = pile.querySelectorAll('.pk-stack-col[data-d="' + d + '"]');
      var col = cols[cols.length - 1];
      var chip = col && col.lastElementChild;
      if (chip && canAnimate(chip)) {
        chip.animate([
          { transform: 'translateY(-12px)', opacity: 0.6 },
          { transform: 'translateY(1.5px) scale(1.03,.94)', offset: 0.7 },
          { transform: 'none', opacity: 1 }
        ], { duration: 180, easing: 'ease-in' });
      }
    }

    function addChip(d) {
      staged.push(d);
      changed();
      bounceTop(d);
    }

    function removeChip(d) {
      var i = staged.lastIndexOf(d);
      if (i < 0) return;
      staged.splice(i, 1);
      changed();
    }

    function stageTarget() {
      var r = pile.getBoundingClientRect();
      if (r.width < 4) r = stage.querySelector('.pk-stage-body').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.bottom - 14 };
    }

    function flyChip(d, fromPt, size) {
      if (reduced()) return Promise.resolve();
      var to = stageTarget();
      var c = document.createElement('span');
      c.className = 'pk-chip pk-flying';
      c.dataset.d = d;
      c.style.setProperty('--chip-size', size + 'px');
      c.style.left = (fromPt.x - size / 2) + 'px';
      c.style.top = (fromPt.y - size / 2) + 'px';
      document.body.appendChild(c);
      return finished(c.animate([
        { transform: 'translate(0,0)' },
        { transform: 'translate(' + (to.x - fromPt.x) + 'px,' + (to.y - fromPt.y) + 'px) scale(.8)' }
      ], { duration: 200, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' })).then(function () { c.remove(); });
    }

    function inRect(x, y, r, pad) {
      pad = pad || 0;
      return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    }
    function lineY() { return stage.getBoundingClientRect().top + 10; }
    function overCommitZone(x, y) {
      if (y < lineY()) return true;
      var t = tableOf(seatEl);
      var potEl = t && t.querySelector('.pk-pot');
      return !!(potEl && inRect(x, y, potEl.getBoundingClientRect(), 20));
    }

    /* ---- tray: tap to add, drag to stage ---- */
    var trayDrag = null;
    tray.addEventListener('pointerdown', function (e) {
      var slot = e.target.closest('.pk-tray-slot');
      if (!slot || busy || e.button > 0) return;
      e.preventDefault();
      var d = +slot.dataset.d;
      var size = chipSizeOf(slot);
      trayDrag = { d: d, slot: slot, x0: e.clientX, y0: e.clientY, size: size, ghost: null, id: e.pointerId };
      try { slot.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    tray.addEventListener('pointermove', function (e) {
      if (!trayDrag || e.pointerId !== trayDrag.id) return;
      var dx = e.clientX - trayDrag.x0, dy = e.clientY - trayDrag.y0;
      if (!trayDrag.ghost && dx * dx + dy * dy > 36) {
        var g = document.createElement('span');
        g.className = 'pk-chip pk-flying pk-ghost';
        g.dataset.d = trayDrag.d;
        g.style.setProperty('--chip-size', trayDrag.size + 'px');
        g.innerHTML = '<span class="pk-chip-txt">' + formatChips(trayDrag.d) + '</span>';
        document.body.appendChild(g);
        trayDrag.ghost = g;
      }
      if (trayDrag.ghost) {
        trayDrag.ghost.style.left = (e.clientX - trayDrag.size / 2) + 'px';
        trayDrag.ghost.style.top = (e.clientY - trayDrag.size / 2) + 'px';
        stage.classList.toggle('drop-hover', inRect(e.clientX, e.clientY, stage.getBoundingClientRect(), 24));
      }
    });
    function endTrayDrag(e, cancelled) {
      if (!trayDrag || e.pointerId !== trayDrag.id) return;
      var td = trayDrag; trayDrag = null;
      stage.classList.remove('drop-hover');
      if (!td.ghost) {
        if (cancelled) return;
        // tap: fly a chip from the tray to the pile
        var r = td.slot.getBoundingClientRect();
        flyChip(td.d, { x: r.left + r.width / 2, y: r.top + r.height / 2 }, td.size).then(function () { if (!destroyed) addChip(td.d); });
        return;
      }
      var g = td.ghost;
      var sr = stage.getBoundingClientRect();
      if (!cancelled && (inRect(e.clientX, e.clientY, sr, 24) || overCommitZone(e.clientX, e.clientY))) {
        g.remove();
        addChip(td.d);
      } else {
        // fly back to the tray
        var tr = td.slot.getBoundingClientRect();
        var gx = parseFloat(g.style.left), gy = parseFloat(g.style.top);
        if (reduced() || !canAnimate(g)) { g.remove(); return; }
        finished(g.animate([{ transform: 'none' }, {
          transform: 'translate(' + (tr.left - gx) + 'px,' + (tr.top - gy) + 'px)', opacity: 0.4
        }], { duration: 220, easing: 'ease-in', fill: 'forwards' })).then(function () { g.remove(); });
      }
    }
    tray.addEventListener('pointerup', function (e) { endTrayDrag(e, false); });
    tray.addEventListener('pointercancel', function (e) { endTrayDrag(e, true); });
    tray.addEventListener('keydown', function (e) {
      var slot = e.target.closest('.pk-tray-slot');
      if (slot && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); addChip(+slot.dataset.d); }
    });
    tray.addEventListener('contextmenu', function (e) { if (e.target.closest('.pk-tray-slot')) e.preventDefault(); });

    /* ---- pile: drag across the line to commit, tap a chip to remove it ---- */
    var pileDrag = null;
    pile.addEventListener('pointerdown', function (e) {
      if (busy || !staged.length || e.button > 0) return;
      e.preventDefault();
      var chip = e.target.closest('.pk-stack-col');
      pileDrag = { x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, d: chip ? +chip.dataset.d : null, id: e.pointerId };
      try { pile.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    pile.addEventListener('pointermove', function (e) {
      if (!pileDrag || e.pointerId !== pileDrag.id) return;
      var dx = e.clientX - pileDrag.x0, dy = e.clientY - pileDrag.y0;
      if (!pileDrag.moved && dx * dx + dy * dy > 36) { pileDrag.moved = true; pile.classList.add('dragging'); }
      if (!pileDrag.moved) return;
      pileDrag.dx = dx; pileDrag.dy = dy;
      pile.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      var r = pile.getBoundingClientRect();
      stage.classList.toggle('armed', overCommitZone(r.left + r.width / 2, r.top + r.height / 2) || overCommitZone(e.clientX, e.clientY));
    });
    function endPileDrag(e, cancelled) {
      if (!pileDrag || e.pointerId !== pileDrag.id) return;
      var pd = pileDrag; pileDrag = null;
      pile.classList.remove('dragging');
      var armed = stage.classList.contains('armed');
      stage.classList.remove('armed');
      if (!pd.moved) {
        if (!cancelled && pd.d) removeChip(pd.d);
        return;
      }
      if (!cancelled && armed) { commit(false, pd.dx, pd.dy); return; }
      // spring back
      if (reduced() || !canAnimate(pile)) { pile.style.transform = ''; return; }
      finished(pile.animate([
        { transform: 'translate(' + pd.dx + 'px,' + pd.dy + 'px)' },
        { transform: 'translate(0,0)' }
      ], { duration: 240, easing: 'cubic-bezier(.3,1.4,.5,1)' })).then(function () { });
      pile.style.transform = '';
    }
    pile.addEventListener('pointerup', function (e) { endPileDrag(e, false); });
    pile.addEventListener('pointercancel', function (e) { endPileDrag(e, true); });

    /* ---- commit: push the pile into .pk-bet, then call onCommit ---- */
    function commit(allin, dx, dy) {
      var v = value();
      if (busy || v <= 0) return Promise.resolve();
      busy = true;
      dx = dx || 0; dy = dy || 0;
      allin = allin || v >= max;
      if (allin) bubble(seatEl, '올인!', { type: 'allin', ms: 1500 });
      var anim = Promise.resolve();
      if (!reduced() && betEl && canAnimate(pile)) {
        var pr = pile.getBoundingClientRect(), br = betEl.getBoundingClientRect();
        var tx = dx + (br.left + br.width / 2) - (pr.left + pr.width / 2);
        var ty = dy + (br.top + br.height / 2) - (pr.top + pr.height / 2);
        var wait = allin && !dx && !dy ? 380 : 0;
        anim = sleep(wait).then(function () {
          return finished(pile.animate([
            { transform: 'translate(' + dx + 'px,' + dy + 'px)' },
            { transform: 'translate(' + (dx + (tx - dx) * -0.04) + 'px,' + (dy + (ty - dy) * -0.04) + 'px) scale(1.04,.97)', offset: 0.15 },
            { transform: 'translate(' + (dx + (tx - dx) * 1.04) + 'px,' + (dy + (ty - dy) * 1.04) + 'px)', offset: 0.84 },
            { transform: 'translate(' + tx + 'px,' + ty + 'px)' }
          ], { duration: allin ? 540 : 380, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'forwards' }));
        });
      }
      return anim.then(function () {
        if (allin) shakeTable(seatEl);
        var committed = staged.slice();
        staged = [];
        pile.style.transform = '';
        pile.getAnimations && pile.getAnimations().forEach(function (an) { an.cancel(); });
        render();
        busy = false;
        var res = onCommit ? onCommit(v, { allin: allin }) : undefined;
        return Promise.resolve(res).then(function (ok) {
          if (ok === false && !destroyed) { staged = committed; changed(true); }
        });
      });
    }

    stage.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || busy) return;
      if (b.classList.contains('pk-help')) { toast(DRAG_HELP, { type: 'info', ms: 6500 }); return; }
      if (b.dataset.act === 'undo') { staged = []; changed(); }
      else if (b.dataset.act === 'allin') {
        if (max <= 0) return;
        staged = greedyList(max);
        changed();
        commit(true, 0, 0);
      }
    });

    buildTray();
    staged = o.value ? greedyList(Math.min(max, Math.max(0, +o.value))) : [];
    changed(true);

    return {
      el: stage,
      tray: tray,
      getValue: value,
      setValue: function (v) {
        v = Math.max(0, Math.min(max, Math.round(+v || 0)));
        if (v === value()) return v;
        staged = greedyList(v);
        changed(true);
        return value();
      },
      setRange: function (mn, mx) {
        min = Math.max(0, +mn || 0); max = Math.max(0, +mx || 0);
        buildTray();
        var before = value();
        normalize(); render();
        if (value() !== before && onChange) onChange(value());
      },
      setPot: function (p) { pot = Math.max(0, +p || 0); render(); },
      setToCall: function (c) { toCall = Math.max(0, +c || 0); render(); },
      commit: function (opts) { return commit(!!(opts && opts.allin), 0, 0); },
      destroy: function () {
        destroyed = true;
        stage.remove(); tray.remove();
        seatEl.classList.remove('pk-dragbet-on');
      }
    };
  }

  /* =====================================================================
     ringStory — 판이 시작되기 전의 일을 큰 테이블 위에서 보여 준다 (회의 #11 P19)
     네 토막, 토막마다 자막 한 줄, 한 번에 하나만 움직인다:
       ① 자리와 딜러 버튼, 블라인드·앤티  ② 카드 두 장씩  ③ 차례가 돌며 앞자리가 접힘, 첫 참가자에서 멈춤
       ④ 나머지 자리가 접히고 접은 블라인드의 칩(데드머니)이 팟에 남음 → 두 사람만 남는다
     버튼은 없다. 테이블을 탭하면 건너뛴다. spec은 game.js가 만든다.
     ===================================================================== */
  function ringStory(tableEl, spec) {
    var api = { promise: Promise.resolve(), skip: function () {} };
    if (!tableEl || !spec || !spec.seats || spec.seats.length < 3 || reduced()) return api;
    var n = spec.seats.length, me = Math.max(0, spec.me | 0), fmt = spec.fmt || formatAmt, cap = spec.captions || {};
    var skipped = false, wakers = [], timers = [];
    var T = function (ms) { return ms / SPEED; };   // 서사는 이미 충분히 길다: 바탕 박자(PACE)를 곱하지 않는다
    function wait(ms) {
      if (skipped) return Promise.resolve();
      return new Promise(function (r) { wakers.push(r); timers.push(setTimeout(r, T(ms))); });
    }
    var hold = spec.quick ? 0.62 : 1;
    var ring = document.createElement('div');
    ring.className = 'pk-ring' + (n > 6 ? ' many' : '');
    ring.setAttribute('role', 'img');
    ring.setAttribute('aria-label', spec.label || '');
    var size = chipSizeOf(tableEl) * (n > 6 ? 0.68 : 0.78);
    ring.style.setProperty('--chip-size', size + 'px');
    ring.style.setProperty('--chip-gap', (size * 0.15) + 'px');
    // 좌석: 나는 늘 아래(실제 화면과 같은 자리), 차례는 시계 방향으로 돈다
    var slim = tableEl.clientWidth < 520, RX = slim ? 37 : 40, CX = slim ? 24 : 28.5;
    var pos = spec.seats.map(function (s, i) {
      var th = Math.PI / 2 + (i - me) * 2 * Math.PI / n;
      return { x: 50 + RX * Math.cos(th), y: 50 + 39 * Math.sin(th), cx: 50 + CX * Math.cos(th), cy: 50 + 25 * Math.sin(th), th: th };
    });
    var html = '<div class="rs-center"><div class="rs-pot"></div><div class="rs-potlabel"></div></div>' +
      '<div class="rs-cap"><p aria-live="polite"></p><div class="rs-steps"><i></i><i></i><i></i><i></i></div><span class="rs-skip">탭하면 넘어가요</span></div>' +
      '<div class="rs-turn"></div><div class="rs-dealer">D</div>';
    spec.seats.forEach(function (s, i) {
      html += '<div class="rs-seat' + (s.role ? ' ' + s.role : '') + '" data-i="' + i + '" style="left:' + pos[i].x.toFixed(2) + '%;top:' + pos[i].y.toFixed(2) + '%;--k:' + i + '">' +
        '<span class="rs-cards"><i></i><i></i></span><b>' + s.pos + '</b>' + (s.sub ? '<small>' + s.sub + '</small>' : '') + '<em>폴드</em></div>' +
        '<div class="rs-chips" data-i="' + i + '" style="left:' + pos[i].cx.toFixed(2) + '%;top:' + pos[i].cy.toFixed(2) + '%"></div>';
    });
    ring.innerHTML = html;
    tableEl.classList.add('pk-story');
    tableEl.appendChild(ring);
    var seatEls = [].slice.call(ring.querySelectorAll('.rs-seat')), chipEls = [].slice.call(ring.querySelectorAll('.rs-chips'));
    var capP = ring.querySelector('.rs-cap p'), steps = ring.querySelectorAll('.rs-steps i'), turn = ring.querySelector('.rs-turn');
    var dealer = ring.querySelector('.rs-dealer'), potEl = ring.querySelector('.rs-pot'), potLabel = ring.querySelector('.rs-potlabel');
    var total = 0;
    // 좁은 화면(360px 안팎): 자리판이 테이블 밖으로 나가지 않게 당기고, 칩 자리는 자막·자리판·팟과 겹치지 않는 곳을 고른다 (회의 #12 화면 점검)
    if (slim) (function () {
      var W = ring.clientWidth, H = ring.clientHeight, capEl = ring.querySelector('.rs-cap');
      if (!W || !H) return;
      var box = function (cx, cy, w, h) { return { l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 }; };
      var over = function (a, b) { var x = Math.min(a.r, b.r) - Math.max(a.l, b.l), y = Math.min(a.b, b.b) - Math.max(a.t, b.t); return x > 0 && y > 0 ? x * y : 0; };
      seatEls.forEach(function (el) {
        var w = el.offsetWidth, x = el.offsetLeft, nx = Math.max(w / 2 + 3, Math.min(W - w / 2 - 3, x));
        if (Math.abs(nx - x) > 0.5) el.style.left = nx + 'px';
      });
      var seatB = seatEls.map(function (el) { return box(el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight); });
      var fixed = [box(capEl.offsetLeft, capEl.offsetTop, capEl.offsetWidth - 16, capEl.offsetHeight), box(W / 2, H * 0.31, 96, 74)];
      var cw = 44, ch = 42, taken = [];
      chipEls.forEach(function (el, i) {
        if (!spec.seats[i].blind) return;
        var sb = seatB[i], sx = (sb.l + sb.r) / 2, sy = (sb.t + sb.b) / 2, inX = sx < W / 2 ? 1 : -1, inY = sy < H / 2 ? 1 : -1;
        var edgeX = inX > 0 ? sb.r : sb.l, edgeY = inY > 0 ? sb.b : sb.t;
        var cand = [[pos[i].cx / 100 * W, pos[i].cy / 100 * H], [edgeX + inX * (cw / 2 + 2), sy], [edgeX + inX * (cw / 2 - 6), edgeY + inY * (ch / 2 + 2)], [sx, edgeY + inY * (ch / 2 + 3)],
          [edgeX + inX * (cw / 2 - 6), sy - inY * (sb.b - sb.t + ch) / 2], [sx, sy - inY * ((sb.b - sb.t) / 2 + ch / 2 + 3)]];
        var best = null, bestV = Infinity;
        cand.forEach(function (c, k) {
          var b = box(c[0], c[1], cw, ch), v = k * 0.01;
          if (b.l < 2 || b.r > W - 2 || b.t < 2 || b.b > H - 2) v += 4000;
          fixed.concat(seatB, taken).forEach(function (o) { v += over(b, o); });
          if (v < bestV) { bestV = v; best = c; }
        });
        el.style.left = best[0] + 'px'; el.style.top = best[1] + 'px'; taken.push(box(best[0], best[1], cw, ch));
      });
    })();
    function say(k, text) {
      for (var i = 0; i < steps.length; i++) { steps[i].className = i < k ? 'done' : i === k ? 'on' : ''; }
      capP.innerHTML = '<span>' + text + '</span>';
      if (canAnimate(capP)) capP.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: T(260), easing: 'ease-out' });
    }
    function setPot(to, instant) {
      var from = total; total = to;
      potLabel.textContent = '';
      if (to <= 0) return Promise.resolve();
      if (instant) { potLabel.textContent = '팟 ' + fmt(to); return Promise.resolve(); }
      return countTo(potLabel, from, to, 520, function (v) { return '팟 ' + fmt(v); });
    }
    function potChips(amount) {
      potEl.innerHTML = '';
      if (amount > 0) potEl.appendChild(chipStackEl(amount, { salt: 'pot', maxCols: 5, cap: 26 }));
    }
    function putBlind(i, instant) {
      var s = spec.seats[i]; if (!s.blind) return Promise.resolve();
      var el = chipEls[i];
      el.innerHTML = '';
      el.appendChild(chipStackEl(s.blind, { salt: 'blind' + i, maxCols: 2, cap: 7 }));
      var tag = document.createElement('span'); tag.className = 'rs-tag'; tag.textContent = s.blindLabel || ''; el.appendChild(tag);
      if (instant || !canAnimate(el)) return Promise.resolve();
      var a = center(seatEls[i].getBoundingClientRect()), b = center(el.getBoundingClientRect());
      return finished(el.animate([
        { transform: 'translate(calc(-50% + ' + (a.x - b.x) + 'px), calc(-50% + ' + (a.y - b.y) + 'px)) scale(.6)', opacity: 0 },
        { opacity: 1, offset: 0.25 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }
      ], { duration: T(420), easing: 'cubic-bezier(.3,.7,.3,1)' }));
    }
    function moveTurn(i) {
      turn.style.left = pos[i].x + '%'; turn.style.top = pos[i].y + '%';
      turn.classList.add('on');
      seatEls.forEach(function (el, k) { el.classList.toggle('turn', k === i); });
    }
    function fold(i, instant) {
      var el = seatEls[i]; if (el.classList.contains('fold')) return;
      var cards = el.querySelectorAll('.rs-cards i');
      if (!instant && canAnimate(el)) {
        var c = center(ring.getBoundingClientRect());
        [].forEach.call(cards, function (cd, k) {
          var r = center(cd.getBoundingClientRect());
          cd.animate([
            { transform: 'none', opacity: 1 },
            { transform: 'translate(' + ((c.x - r.x) * 0.55) + 'px,' + ((c.y - r.y) * 0.55) + 'px) rotate(' + (k ? 70 : -50) + 'deg) scale(.8)', opacity: 0 }
          ], { duration: T(380), delay: T(k * 50), easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
        });
      }
      el.classList.add('fold');
    }
    function finish() {
      timers.forEach(clearTimeout);
      ring.classList.add('out');
      if (!tableEl.querySelector('.pk-ring:not(.out)')) tableEl.classList.remove('pk-story');   // 새 서사가 이미 시작됐으면 그 서사의 표시를 지우지 않는다
      return sleep(reduced() ? 1 : 320).then(function () { ring.remove(); });
    }
    function onTap() { api.skip(); }
    api.skip = function () {
      if (skipped) return; skipped = true;
      timers.forEach(clearTimeout); wakers.forEach(function (r) { r(); });
    };
    tableEl.addEventListener('click', onTap);

    var beforeIdx = [], afterIdx = [];
    spec.seats.forEach(function (s, i) { if (s.fold) (s.before ? beforeIdx : afterIdx).push(i); });
    var deadIdx = []; spec.seats.forEach(function (s, i) { if (s.fold && s.blind) deadIdx.push(i); });

    async function run() {
      if (spec.brief) {
        // 같은 판을 다시 볼 때: 끝 장면만 잠깐
        spec.seats.forEach(function (s, i) { seatEls[i].classList.add('dealt'); if (s.blind && !s.fold) putBlind(i, true); if (s.fold) fold(i, true); });
        placeDealer(true); potChips(spec.potEnd); setPot(spec.total, true);
        say(3, cap.brief || '');
        await wait(1900 * hold);
        return;
      }
      // ① 자리 · 버튼 · 블라인드
      ring.classList.add('enter');
      say(0, cap.seats || '');
      await wait(1500 * hold); if (skipped) return;
      placeDealer(false);
      await wait(520); if (skipped) return;
      say(0, cap.blinds || '');
      if (spec.antes > 0) { potChips(spec.antes); setPot(spec.antes); }
      for (var i = 0; i < n; i++) if (spec.seats[i].blind) { putBlind(i, false); setPot(total + spec.seats[i].blind); await wait(380); if (skipped) return; }
      await wait(1500 * hold); if (skipped) return;
      // ② 카드
      say(1, cap.deal || '');
      var c0 = center(ring.getBoundingClientRect()), start = spec.btn >= 0 ? (spec.btn + 1) % n : 0, step = n > 6 ? 38 : 55;
      for (var round = 0; round < 2; round++) for (var j = 0; j < n; j++) {
        var si = (start + j) % n, cd = seatEls[si].querySelectorAll('.rs-cards i')[round], r = center(cd.getBoundingClientRect());
        cd.classList.add('in');
        if (canAnimate(cd)) cd.animate([
          { transform: 'translate(' + (c0.x - r.x) + 'px,' + (c0.y - r.y) + 'px) rotate(' + (120 + Math.random() * 120) + 'deg) scale(.6)', opacity: 0 },
          { opacity: 1, offset: 0.15 },
          { transform: 'none', opacity: 1 }
        ], { duration: T(300), delay: T((round * n + j) * step), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
      }
      await wait(2 * n * step + 300 + 700 * hold); if (skipped) return;
      // ③ 차례가 돈다
      say(2, cap.turn || '');
      await wait(500 * hold); if (skipped) return;
      for (var b = 0; b < beforeIdx.length; b++) {
        moveTurn(beforeIdx[b]);
        await wait(n > 6 ? 250 : 330); if (skipped) return;
        fold(beforeIdx[b], false);
        await wait(n > 6 ? 170 : 240); if (skipped) return;
      }
      if (spec.first >= 0) { moveTurn(spec.first); seatEls[spec.first].classList.add('hold'); }
      await wait(350); if (skipped) return;
      say(2, cap.stop || '');
      await wait(2300 * hold); if (skipped) return;
      // ④ 나머지 자리와 데드머니
      say(3, cap.rest || '');
      turn.classList.remove('on');
      for (var a = 0; a < afterIdx.length; a++) { fold(afterIdx[a], false); await wait(70); if (skipped) return; }
      await wait(650); if (skipped) return;
      if (deadIdx.length) {
        deadIdx.forEach(function (i) { chipEls[i].classList.add('dead'); var t = chipEls[i].querySelector('.rs-tag'); if (t) t.textContent = '데드머니'; });
        await wait(800 * hold); if (skipped) return;
        var cc = center(potEl.getBoundingClientRect());
        deadIdx.forEach(function (i) {
          var el = chipEls[i], r = center(el.getBoundingClientRect());
          if (canAnimate(el)) el.animate([
            { transform: 'translate(-50%,-50%)', opacity: 1 },
            { transform: 'translate(calc(-50% + ' + (cc.x - r.x) + 'px), calc(-50% + ' + (cc.y - r.y) + 'px)) scale(.8)', opacity: 0.2 }
          ], { duration: T(520), easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' });
        });
        await wait(520); if (skipped) return;
        potChips(spec.potEnd);
      }
      await wait(900 * hold); if (skipped) return;
      say(3, cap.end || '');
      seatEls.forEach(function (el, k) { el.classList.remove('turn', 'hold'); if (!spec.seats[k].fold) el.classList.add('live'); });
      await wait(1500 * hold);
    }
    function placeDealer(instant) {
      if (spec.btn < 0) { dealer.style.display = 'none'; return; }
      var p = pos[spec.btn], th = p.th + 0.42;
      if (instant) dealer.style.transition = 'none';
      if (slim && seatEls[spec.btn]) {
        // 좁은 화면: 가운데 자막을 가리지 않게 자리 모서리에 배지처럼 붙인다(본 테이블의 딜러 버튼과 같은 자리)
        var se = seatEls[spec.btn], inX = Math.cos(p.th) > 0.2 ? -1 : 1, inY = Math.sin(p.th) < -0.3 ? 1 : -1;
        dealer.style.left = (se.offsetLeft + inX * (se.offsetWidth / 2 + 3)) + 'px'; dealer.style.top = (se.offsetTop + inY * (se.offsetHeight / 2 + 3)) + 'px';
        dealer.style.width = dealer.style.height = '22px';
      } else { dealer.style.left = (50 + 33 * Math.cos(th)) + '%'; dealer.style.top = (50 + 31 * Math.sin(th)) + '%'; }
      dealer.classList.add('on');
    }
    api.promise = run().catch(function () {}).then(function () { tableEl.removeEventListener('click', onTap); return finish(); });
    return api;
  }

  window.PokerUI = {
    cardEl: cardEl,
    setCard: setCard,
    flip: flip,
    deal: deal,
    chipStackEl: chipStackEl,
    updateChipStack: updateChipStack,
    moveChips: moveChips,
    formatChips: formatChips,
    formatAmt: formatAmt,
    setBB: setBB,
    chipSelector: chipSelector,
    toast: toast,
    clearToast: clearToast,
    highlight: highlight,
    setFourColor: setFourColor,
    animateBet: animateBet,
    dragBet: dragBet,
    // extras
    setSpeed: setSpeed,
    countTo: countTo,
    banner: banner,
    burst: burst,
    ringStory: ringStory,
    chipSizeOf: chipSizeOf,
    bubble: bubble,
    setReducedMotion: setReducedMotion,
    reduced: reduced,
    breakdown: breakdown,
    DENOMS: DENOMS.slice()
  };
})();
