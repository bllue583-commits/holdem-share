/* engine.js — 7-card evaluator, equity, matchup classification. window.PokerEngine */
(function (root) {
  'use strict';
  const RANKS = '23456789TJQKA';
  const SUITS = 'shdc';
  const RANK_KO = { A: '에이스', K: '킹', Q: '퀸', J: '잭', T: '10' };

  // card int: rank*4 + suit (rank 0..12 => 2..A)
  function toInt(code) {
    const r = RANKS.indexOf(code[0].toUpperCase());
    const s = SUITS.indexOf(code[1].toLowerCase());
    if (r < 0 || s < 0) throw new Error('bad card ' + code);
    return r * 4 + s;
  }
  function toCode(i) { return RANKS[i >> 2] + SUITS[i & 3]; }

  const CAT_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];

  // top-5 bits of a 13-bit mask, as rank values (2..14) high->low
  function topBits(mask, n) {
    const out = [];
    for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r + 2);
    return out;
  }
  function straightHigh(mask) {
    // bit r for rank r (0=2 .. 12=A); add ace-low
    const m = (mask << 1) | ((mask >> 12) & 1); // bit0 = ace low, bit r+1 = rank r
    for (let hi = 13; hi >= 4; hi--) {
      if (((m >> (hi - 4)) & 31) === 31) return hi + 1; // value: hi bit index +1 => 5..14
    }
    return 0;
  }
  function pack(cat, kick) {
    let v = cat;
    for (let i = 0; i < 5; i++) v = v * 16 + (kick[i] || 0);
    return v;
  }

  // evaluate array of card ints (5..7). Higher = better.
  function evaluate(cards) {
    const cnt = new Array(13).fill(0);
    const suitMask = [0, 0, 0, 0];
    let mask = 0;
    for (const c of cards) {
      const r = c >> 2, s = c & 3;
      cnt[r]++; suitMask[s] |= 1 << r; mask |= 1 << r;
    }
    for (let s = 0; s < 4; s++) {
      const sm = suitMask[s];
      if (popcount(sm) >= 5) {
        const sh = straightHigh(sm);
        if (sh) return pack(8, [sh]);
        var flush = pack(5, topBits(sm, 5));
      }
    }
    let quad = -1, trips = [], pairs = [];
    for (let r = 12; r >= 0; r--) {
      if (cnt[r] === 4) quad = r;
      else if (cnt[r] === 3) trips.push(r);
      else if (cnt[r] === 2) pairs.push(r);
    }
    if (quad >= 0) return pack(7, [quad + 2, topBits(mask & ~(1 << quad), 1)[0]]);
    if (trips.length && (trips.length > 1 || pairs.length)) {
      const t = trips[0];
      const p = Math.max(trips.length > 1 ? trips[1] : -1, pairs.length ? pairs[0] : -1);
      return pack(6, [t + 2, p + 2]);
    }
    if (flush) return flush;
    const sh = straightHigh(mask);
    if (sh) return pack(4, [sh]);
    if (trips.length) {
      const t = trips[0];
      return pack(3, [t + 2].concat(topBits(mask & ~(1 << t), 2)));
    }
    if (pairs.length >= 2) {
      const a = pairs[0], b = pairs[1];
      return pack(2, [a + 2, b + 2, topBits(mask & ~(1 << a) & ~(1 << b), 1)[0]]);
    }
    if (pairs.length === 1) {
      const a = pairs[0];
      return pack(1, [a + 2].concat(topBits(mask & ~(1 << a), 3)));
    }
    return pack(0, topBits(mask, 5));
  }
  function popcount(x) { let n = 0; while (x) { x &= x - 1; n++; } return n; }
  function category(score) { return Math.floor(score / 1048576); } // 16^5
  // 내 패 이름: codes = 내 카드 2장 + 보드. 보드에만 있는 페어·트리플은 모두의 것이므로 '내 패'로 치지 않는다 (사용자 지적: 9♦5♠9♣에 AQ는 원페어가 아니라 에이스 하이)
  const HIGH_KO = { A: '에이스', K: '킹', Q: '퀸', J: '잭', T: '텐' };
  // other=true면 상대 패: 주어 '내'를 빼고 '손 카드'로 부른다(회의 #17 F-11). 기본은 지금처럼 '내'.
  function describe(codes, other) {
    const MY = other ? '손 카드' : '내 카드', TOP = other ? '최고 카드' : '내 최고 카드';
    const s = evaluate(codes.map(toInt)), c = category(s), name = CAT_NAMES[c];
    if (codes.length < 5) return name;
    const hole = codes.slice(0, 2), board = codes.slice(2), R = '23456789TJQKA';
    const bCount = {}; board.forEach(x => { bCount[x[0]] = (bCount[x[0]] || 0) + 1; });
    const pocket = hole[0][0] === hole[1][0], hits = hole.filter(x => bCount[x[0]]).length;
    const bMax = Math.max(...Object.values(bCount)), bPairs = Object.values(bCount).filter(v => v >= 2).length;
    const boardName = bMax >= 4 ? '포카드' : bMax === 3 && bPairs >= 2 ? '풀하우스' : bMax === 3 ? '트리플' : bPairs >= 2 ? '투페어' : bPairs === 1 ? '페어' : '';
    const hi = hole.map(x => x[0]).sort((a, b) => R.indexOf(b) - R.indexOf(a))[0], hiKo = (HIGH_KO[hi] || hi) + ' 하이';
    // 보드 5장만으로 같은 세기면 '보드 플레이'
    if (board.length === 5 && evaluate(board.map(toInt)) >= s) return `보드 그대로(${name}) · ${MY}는 안 쓰여요`;
    // 2차 리뷰: Q♣7♠2♠에 4♣3♣을 '4 하이'라 부르면 5장 족보(퀸 하이)와 어긋난다 → 보드 카드가 더 높으면 그렇게 밝힌다
    const bTop = board.map(x => x[0]).sort((a, b) => R.indexOf(b) - R.indexOf(a))[0], rk = r => (r === 'T' ? '10' : r);
    if (c === 0) return R.indexOf(bTop) > R.indexOf(hi) ? `노 페어 (${HIGH_KO[bTop] || rk(bTop)} 하이 · ${TOP} ${rk(hi)})` : hiKo;
    if (c >= 1 && c <= 3 && !pocket && !hits) return `${hiKo} (보드 ${boardName})`;              // 페어·투페어·트리플이 모두 보드에서
    if (c === 3) return pocket ? '셋(트리플)' : '트립스(트리플)';                                   // 포켓 페어 + 보드 1장 = 셋, 보드 페어 + 내 1장 = 트립스
    if (c === 2 && boardName && (pocket || hits === 1)) {   // 내 몫은 한 페어뿐. 회의 #16: 두 페어의 숫자를 밝혀 서로 다른 투페어가 같은 이름으로 보이지 않게
      const all = {}; codes.forEach(x => { all[x[0]] = (all[x[0]] || 0) + 1; });
      const pr = Object.keys(all).filter(r => all[r] >= 2).sort((a, b) => R.indexOf(b) - R.indexOf(a)).slice(0, 2), rk = r => (r === 'T' ? '10' : r);
      const mine = pr.filter(r => hole.some(x => x[0] === r));
      const kick = codes.map(x => x[0]).filter(r => !pr.includes(r)).sort((a, b) => R.indexOf(b) - R.indexOf(a))[0];
      const kTxt = kick && hole.some(x => x[0] === kick) ? `, 키커 ${rk(kick)}` : '';   // 키커가 내 카드일 때만 밝힌다(AK와 K3이 같은 이름으로 보이지 않게)
      return pr.length === 2 && mine.length === 1 ? `투페어 ${rk(pr[0])}·${rk(pr[1])} (${MY}는 ${rk(mine[0])} 페어${kTxt})` : `원페어 + 보드 ${boardName} (투페어)`;
    }
    return name;
  }

  // ---- deterministic RNG + memo (회의 #2: 같은 상황은 화면마다 같은 승률) ----
  function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function seeded(seed) { let a = seed >>> 0; return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const MEMO = new Map();
  function memo(key, fn) { if (MEMO.has(key)) return MEMO.get(key); const v = fn(); if (MEMO.size > 5000) MEMO.clear(); MEMO.set(key, v); return v; }

  // ---- equity ----
  // hands: array of [code,code] or null (= random hand). board: array of codes (0..5).
  // Exact enumeration when remaining combos small, else Monte Carlo.
  function equity(hands, board, opts) {
    opts = opts || {};
    const key = 'eq|' + hands.map(h => (h ? h.join('') : '*')).join('/') + '|' + (board || []).join('') + '|' + (opts.iters || 60000);
    return memo(key, () => equityRaw(hands, board, opts, seeded(hashStr(key))));
  }
  function equityRaw(hands, board, opts, rand) {
    const iters = opts.iters || 60000;
    const known = [];
    const hInts = hands.map(h => (h ? h.map(toInt) : null));
    hInts.forEach(h => h && known.push(...h));
    const bInts = (board || []).map(toInt);
    known.push(...bInts);
    const deck = [];
    for (let i = 0; i < 52; i++) if (!known.includes(i)) deck.push(i);
    const need = 5 - bInts.length;
    const anyRandom = hInts.some(h => !h);
    const wins = new Array(hands.length).fill(0);
    let ties = 0, total = 0;

    function scoreBoard(full, hs) {
      let best = -1, bestIdx = [];
      for (let k = 0; k < hs.length; k++) {
        const v = evaluate(hs[k].concat(full));
        if (v > best) { best = v; bestIdx = [k]; } else if (v === best) bestIdx.push(k);
      }
      if (bestIdx.length === 1) wins[bestIdx[0]]++;
      else { ties++; bestIdx.forEach(k => (wins[k] += 1 / bestIdx.length)); }
      total++;
    }

    if (!anyRandom && need <= 2) {
      // exact
      const n = deck.length;
      if (need === 0) scoreBoard(bInts, hInts);
      else if (need === 1) for (let i = 0; i < n; i++) scoreBoard(bInts.concat(deck[i]), hInts);
      else for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) scoreBoard(bInts.concat(deck[i], deck[j]), hInts);
      return { equity: wins.map(w => w / total), tie: ties / total, exact: true, samples: total };
    }
    const d = deck.slice();
    for (let it = 0; it < iters; it++) {
      // partial Fisher-Yates
      let take = need + hInts.filter(h => !h).length * 2;
      for (let k = 0; k < take; k++) {
        const j = k + Math.floor(rand() * (d.length - k));
        const t = d[k]; d[k] = d[j]; d[j] = t;
      }
      let p = 0;
      const hs = hInts.map(h => h || [d[p++], d[p++]]);
      const full = bInts.concat(d.slice(p, p + need));
      scoreBoard(full, hs);
    }
    return { equity: wins.map(w => w / total), tie: ties / total, exact: false, samples: total };
  }

  // ---- preflop matchup classification (Korean explanation + textbook ids) ----
  function rv(c) { return RANKS.indexOf(c[0]) + 2; }
  function rn(v) { const ch = RANKS[v - 2]; return RANK_KO[ch] || ch; }
  function handName(h) {
    const a = rv(h[0]), b = rv(h[1]);
    const hi = Math.max(a, b), lo = Math.min(a, b);
    const H = RANKS[hi - 2], L = RANKS[lo - 2];
    if (hi === lo) return H + H;
    return H + L + (h[0][1] === h[1][1] ? 's' : 'o');
  }
  function classify(h1, h2) {
    const a = [rv(h1[0]), rv(h1[1])].sort((x, y) => y - x);
    const b = [rv(h2[0]), rv(h2[1])].sort((x, y) => y - x);
    const pa = a[0] === a[1], pb = b[0] === b[1];
    const ids = ['preflop_matchups'];
    let label, text;
    const nm1 = handName(h1), nm2 = handName(h2);
    if (a[0] === b[0] && a[1] === b[1]) {   // K8o 대 K8o를 '지배 70:30'이라고 하던 것(회의 #19)
      label = '같은 패끼리';
      text = `${nm1} 대 ${nm2}: 숫자가 같은 패라 대부분 팟을 나눠 가져요. 한쪽만 플러시를 만들 때만 갈려요.`;
    } else if (pa && pb) {
      label = '페어 vs 페어';
      text = `${nm1} 대 ${nm2}: 높은 페어가 약 80:20으로 크게 앞서요. 낮은 페어는 셋(트리플)을 맞춰야 하는데 두 장 남은 카드 중 하나가 나올 확률이 보드 5장 동안 약 19% 정도예요.`;
    } else if (pa || pb) {
      const P = pa ? a : b, O = pa ? b : a, pn = pa ? nm1 : nm2, on = pa ? nm2 : nm1;
      const over = O.filter(x => x > P[0]).length;
      if (O.includes(P[0])) {
        label = '페어 vs 같은 랭크 포함 핸드';
        text = over >= 1
          ? `${pn} 쪽이 ${on}의 한 장을 막고(블로킹) 있지만 상대에게 오버카드가 한 장 있어 페어 쪽이 약 65~70%예요(예: K-K 대 A-K는 약 70:30).`
          : `${pn} 쪽이 ${on}의 한 장을 막고(블로킹) 있고 상대의 다른 한 장도 낮아 페어 쪽이 약 90%로 압도적이에요.`;
        ids.push('dominated_hands');
      } else if (over === 2) {
        label = '코인플립 (페어 vs 오버카드 2장)';
        text = `${pn} 대 ${on}: 전형적인 "코인플립"이에요. 페어가 약 52~57%로 근소하게 앞서며, 오버카드 쪽은 어느 한 장만 맞춰도 역전해요.`; ids.push('coinflip');
      } else if (over === 1) {
        label = '페어 vs 오버카드 1장';
        text = `${pn} 대 ${on}: 페어가 약 70%로 앞서요. 상대는 오버카드 한 장(아웃츠 3장)과 스트레이트/플러시 가능성에 기대야 해요.`;
      } else {
        label = '페어 vs 언더카드 2장';
        text = `${pn} 대 ${on}: 페어가 약 80~85%로 크게 앞서요. 언더카드는 투페어 이상이나 드로우가 필요해요.`;
      }
    } else {
      const shared = a.filter(x => b.includes(x));
      if (shared.length) {
        label = '지배(도미네이트)';
        text = `${nm1} 대 ${nm2}: 같은 랭크(${rn(shared[0])})를 공유해 키커가 높은 쪽이 약 70:30으로 "지배"해요. 공유 카드가 맞아도 키커 때문에 지는 경우가 많아요.`; ids.push('dominated_hands');
      } else if (a[0] > b[0] && a[1] > b[1] || b[0] > a[0] && b[1] > a[1]) {
        label = '높은 두 장 vs 낮은 두 장';
        text = `${nm1} 대 ${nm2}: 두 장 모두 높은 쪽이 약 60~65%로 앞서요. 수티드·커넥터 여부에 따라 몇 % 달라져요.`;
      } else {
        label = '교차(오버카드 한 장 + 언더카드 한 장)';
        text = `${nm1} 대 ${nm2}: 서로 한 장씩 위아래로 엇갈린 형태로, 가장 높은 카드를 가진 쪽이 약 55~60%로 근소하게 앞서요.`;
      }
    }
    return { label, text, principles: ids };
  }

  // ---------- ICM (Malmuth–Harville) ----------
  // stacks: 남은 선수 전원의 칩, payouts: 1등부터의 상금. 반환: 선수별 상금 기대값.
  // P(i가 1등) = s_i / Σs, 1등을 뺀 나머지에서 같은 규칙을 반복한다. (research/judgment-math.md §8)
  function icm(stacks, payouts) {
    const n = stacks.length, out = new Array(n).fill(0), memo = new Map();
    const rec = (mask, place) => {            // mask: 아직 순위가 정해지지 않은 선수 집합
      if (place >= payouts.length || !mask) return new Array(n).fill(0);
      const key = mask * 16 + place; if (memo.has(key)) return memo.get(key);
      let tot = 0; for (let i = 0; i < n; i++) if (mask >> i & 1) tot += stacks[i];
      const res = new Array(n).fill(0);
      for (let i = 0; i < n; i++) { if (!(mask >> i & 1) || stacks[i] <= 0) continue; const p = stacks[i] / tot; res[i] += p * payouts[place]; const sub = rec(mask & ~(1 << i), place + 1); for (let j = 0; j < n; j++) res[j] += p * sub[j]; }
      memo.set(key, res); return res;
    };
    const r = rec((1 << n) - 1, 0); for (let i = 0; i < n; i++) out[i] = r[i]; return out;
  }
  // 버블 팩터: i가 j를 상대로 amt를 걸 때 (지금 − 졌을 때 상금 기대값) ÷ (이겼을 때 − 지금). 1이면 칩EV와 같고, 클수록 콜에 더 높은 승률이 필요하다.
  function bubbleFactor(stacks, payouts, i, j, amt) {
    amt = Math.min(amt, stacks[i], stacks[j]);
    const now = icm(stacks, payouts)[i];
    const w = stacks.slice(); w[i] += amt; w[j] -= amt; const l = stacks.slice(); l[i] -= amt; l[j] += amt;
    const alive = a => a.map(x => Math.max(0, x));
    const win = icm(alive(w), payouts)[i], lose = l[i] <= 0 ? (payouts[stacks.length - 1] || 0) : icm(alive(l), payouts)[i];
    return (now - lose) / Math.max(1e-9, win - now);
  }
  root.PokerEngine = { icm, bubbleFactor, hashStr, seeded, memo, toInt, toCode, evaluate, category, describe, equity, classify, handName, CAT_NAMES, RANKS, SUITS };
})(typeof window !== 'undefined' ? window : globalThis);
