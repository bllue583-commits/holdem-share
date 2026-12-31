/* 내 행동 조언 (2026-12-10, 회의 #15 — meetings/2026-12-10-review-15-coach.md)
 * 결정 로그(window.TRAINER_LOG)에서 행동 패턴을 찾아 홈의 '플레이' 버튼 아래에 그림과 함께 자동으로 돌아가는 조언 카드로 보여 준다.
 * 지표·문턱·우선순위는 독립 검토자 셋(통계·포커 코치·학습과학)의 제안을 합친 것이다. 합의·이견은 회의록 §2·§3.
 *
 * 원칙(셋 모두 합의):
 *  - 결정의 질은 judge(m = e − need, 추정 레인지 기준)로만 본다. 결과(res)는 '아픈 판 다음'의 조건으로만 쓴다(결과 편향 방지, Baron & Hershey 1988).
 *  - 표본이 작으면 판정이 아니라 연습 신호다. 말투 3단계: 모으는 중 / 연습 신호(P ≥ 0.8) / 꾸준한 경향(P ≥ 0.95, n ≥ 30).
 *  - 비율은 분수로 보인다("8번 중 5번"). 사람이 아니라 장면과 행동을 말하고, 늘 '다음 판에 할 생각 한 가지'로 끝낸다(Kluger & DeNisi 1996, Hattie & Timperley 2007).
 *  - 강점 카드 한 장은 늘 넣고, 경고 카드는 순환의 절반을 넘지 않는다.
 *  - 켜진 신호는 P가 0.6 아래로 내려가야 꺼진다(히스테리시스). 결정마다 다시 계산해도 문구가 깜빡이지 않게.
 *
 * 통계: 두 집단 비율 차이 Δ = p̃A − p̃B. 각 집단은 Beta 사후분포(사전: 내 전체 비율 p0, 무게 k = 4 — Efron & Morris 1975식 수축).
 *   P(Δ > θ) ≈ Φ((E[Δ] − θ) / sd[Δ]) (Beta 평균·분산의 정규 근사). 난수를 안 써서 같은 기록이면 늘 같은 카드가 나온다.
 */
(function (root) {
  const SCORED = ['ok', 'close', 'overFold', 'overCall'];
  const isJ = l => l.judge && SCORED.includes(l.judge.type);
  const isBad = l => l.judge && (l.judge.type === 'overFold' || l.judge.type === 'overCall');
  const callLike = l => l.my && (l.my.act === 'call' || (l.my.act === 'allin' && l.judge && l.judge.type !== 'nojudge'));
  const aggr = a => a === 'bet' || a === 'raise' || a === 'allin';
  const passive = a => a === 'check' || a === 'call';
  const K = 4;

  // 표준 정규 누적분포 (Abramowitz–Stegun 7.1.26)
  function Phi(z) { const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2); return z >= 0 ? (1 + y) / 2 : (1 - y) / 2; }
  function beta(x, n, p0) { const a = x + K * p0 + 0.5, b = n - x + K * (1 - p0) + 0.5, s = a + b; return { m: a / s, v: a * b / (s * s * (s + 1)) }; }
  // P(pA − pB > θ)
  function pDiff(xA, nA, xB, nB, th) { const p0 = (xA + xB) / Math.max(1, nA + nB), A = beta(xA, nA, p0), B = beta(xB, nB, p0); return Phi((A.m - B.m - th) / Math.sqrt(A.v + B.v)); }
  // P(p > θ) (한 집단)
  function pOver(x, n, th, p0) { const A = beta(x, n, p0 == null ? 0.25 : p0); return Phi((A.m - th) / Math.sqrt(A.v)); }
  const frac = (x, n) => `${n}번 중 ${x}번`;
  // 받침에 따라 '이에요/예요'
  const ieyo = w => { const c = String(w).charCodeAt(String(w).length - 1); return c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 ? '이에요' : '예요'; };

  // 판 묶기 (store.js와 같은 play id)
  function plays(log) { const m = new Map(); log.forEach(l => { const k = l.play || l.handId; if (!m.has(k)) m.set(k, []); m.get(k).push(l); }); return [...m.values()]; }

  // 신호 단계: off | collect | signal | pattern. prevOn이면 0.6까지 버틴다
  function level(P, n, min, prevOn) {
    if (n < min) return 'collect';
    if (P >= 0.95 && n >= 30) return 'pattern';
    if (P >= 0.8 || (prevOn && P >= 0.6)) return 'signal';
    return 'off';
  }

  // ---------------- 지표 ----------------
  // M1 넣은 칩에 끌려가는 콜(매몰비용, Arkes & Blumer 1985). 셋 모두 제안. 문턱 0.3은 코치·학습과학 안, 통계 안은 0.25(이견, 회의록 §3).
  function mSunk(log, on) {
    const J = log.filter(l => isJ(l) && l.ctx);
    const deep = l => l.ctx.investedBB / Math.max(0.1, l.ctx.investedBB + l.ctx.stackBB) >= 0.3;
    const S = J.filter(deep), O = J.filter(l => !deep(l)), oc = a => a.filter(l => l.judge.type === 'overCall').length;
    const n = Math.min(S.length, O.length), P = n ? pDiff(oc(S), S.length, oc(O), O.length, 0.10) : 0;
    const lv = level(P, n, 6, on);
    return { id: 'sunk', kind: 'warn', rung: 1, lv, P, n, need: 6, have: n, loss: S.filter(l => l.judge.type === 'overCall').reduce((s, l) => s + (l.judge.lossBB || 0), 0),
      text: `이미 칩을 많이 넣은 판에서 비싼 콜이 늘어요 (${frac(oc(S), S.length)}).`,
      next: '이미 넣은 칩은 잊고, 지금 낼 콜값과 팟만 보고 본전 승률을 내 봐요.', art: 'anchor' };
  }
  // M2 아픈 판 다음의 흔들림(Smith, Levere & Kurtzman 2009; Thaler & Johnson 1990). 양방향: 헐거워짐 또는 움츠러듦.
  function mAfterLoss(log, on) {
    const P_ = plays(log); const hurt = ds => ds.some(l => l.res === 0) || ds.reduce((s, l) => s + ((l.judge && l.judge.lossBB) || 0), 0) >= 10 ||
      (ds[ds.length - 1].my.act === 'fold' && (ds[ds.length - 1].ctx || {}).investedBB >= 20);
    const after = new Set(), gap = (a, b) => Date.parse(b[0].t) - Date.parse(a[a.length - 1].t);
    P_.forEach((ds, i) => { if (!hurt(ds)) return; for (let j = i + 1; j <= i + 2 && j < P_.length; j++) if (gap(P_[j - 1], P_[j]) < 10 * 60 * 1000) P_[j].forEach(l => after.add(l)); });
    const J = log.filter(isJ), A = J.filter(l => after.has(l)), O = J.filter(l => !after.has(l));
    const c = (a, t) => a.filter(l => l.judge.type === t).length;
    // Bal = 과다 콜 비율 − 과다 폴드 비율. 차이의 방향으로 두 문장 중 하나를 고른다
    const loose = pDiff(c(A, 'overCall'), A.length, c(O, 'overCall'), O.length, 0.15), tight = pDiff(c(A, 'overFold'), A.length, c(O, 'overFold'), O.length, 0.15);
    const P = Math.max(loose, tight), lv = level(P, Math.min(A.length, O.length >= 12 ? A.length : 0), 8, on);
    const last = P_[P_.length - 1], recent = last && hurt(last) && (Date.now() - Date.parse(last[last.length - 1].t)) < 3 * 60 * 60 * 1000;
    return { id: 'afterLoss', kind: 'state', rung: 0, lv, P, n: A.length, need: 8, have: A.length, recent, loss: 0,
      text: loose >= tight ? `아픈 판 바로 다음에 비싼 콜이 늘었어요 (${frac(c(A, 'overCall'), A.length)}).` : `아픈 판 바로 다음엔 너무 일찍 접었어요 (${frac(c(A, 'overFold'), A.length)}).`,
      next: '다음 판 첫 결정 전에 숨 한 번 쉬고, 지난 결과 말고 이번 가격부터 봐요.', art: 'wave' };
  }
  // M3 서두른 아슬한 결정(속도-정확성, Wickelgren 1977; Frederick 2005). 난이도 통제: |m| ≤ 0.15인 경계 근처 결정만(통계 안 0.10에서 넓힘 — 0.10이면 빗나감 칸이 tol~0.10뿐이라 표본이 안 모인다). ms가 생긴 뒤부터.
  function mRush(log, on) {
    const T = log.filter(l => isJ(l) && l.ms > 0 && Math.abs(l.judge.m) <= 0.15);
    const med = T.length ? T.map(l => l.ms).sort((a, b) => a - b)[T.length >> 1] : 0;
    const U = T.filter(l => l.ms <= Math.max(4 * med, 30000)), F = U.filter(l => l.ms < Math.max(2500, 0.5 * med)), O = U.filter(l => !F.includes(l)), b = a => a.filter(isBad).length;
    const n = Math.min(F.length, O.length), P = n ? pDiff(b(F), F.length, b(O), O.length, 0.15) : 0;
    const good = F.length >= 8 && b(F) / F.length <= 0.15;   // 빠르면서 정확: 강점으로 돌린다(학습과학 안)
    return { id: 'rush', kind: 'warn', rung: 1, lv: level(P, n, 8, on), P, n, need: 8, have: n, good, fastN: F.length, fastOk: F.length - b(F), loss: F.filter(isBad).reduce((s, l) => s + (l.judge.lossBB || 0), 0),
      text: `아슬아슬한 자리에서 빨리 누르면 더 자주 틀렸어요 (${frac(b(F), F.length)}).`,
      next: '버튼을 누르기 전에 가격, 상대 패 순서로 한 번씩 떠올려 봐요.', art: 'hourglass' };
  }
  // M4 읽기 해상도(Murphy 1973 분해의 해상도 쪽; Tetlock & Gardner 2015). 기존 '읽기 방향'(치우침) 타일과 다르게, 장면이 바뀔 때 내 승률이 따라 움직이는지.
  function mRead(log, on) {
    const R = log.filter(l => l.belief && !l.belief.hint && l.judge && l.judge.eRaw != null && l.street !== 'river' && l.belief.q != null).slice(-40);
    const n = R.length, mx = n ? R.reduce((s, l) => s + l.judge.eRaw, 0) / n : 0, my = n ? R.reduce((s, l) => s + l.belief.q, 0) / n : 0;
    const sxx = R.reduce((s, l) => s + (l.judge.eRaw - mx) ** 2, 0), sxy = R.reduce((s, l) => s + (l.judge.eRaw - mx) * (l.belief.q - my), 0);
    const sd = n ? Math.sqrt(sxx / n) : 0, b = sxx > 0 ? sxy / sxx : 1;
    const ok = n >= 15 && sd >= 0.08, lv = !ok ? 'collect' : b < 0.3 && n >= 30 ? 'pattern' : (b < 0.4 || (on && b < 0.5)) ? 'signal' : 'off';
    return { id: 'read', kind: 'warn', rung: 2, lv, P: ok ? Math.min(1, Math.max(0, (0.6 - b) / 0.4)) : 0, n, need: 15, have: n, b, loss: 0,
      text: '상대 패가 달라져도 예상 승률이 비슷비슷해요.',
      next: '승률을 예상하기 전에 “이 상대는 뭘 들고 여기까지 왔지?”부터 떠올려 봐요.', art: 'gauge' };
  }
  // M5 생각 단계: 내가 고른 결정적 단계와 같은 장면 프로의 단계(관찰형으로만, 프로가 정답은 아님). 통계·학습과학 안.
  function mSteps(log, on) {
    const D = log.filter(l => l.thinkStep && l.proStep), M = D.filter(l => l.thinkStep !== l.proStep), cnt = {};
    M.forEach(l => { const k = l.proStep + '>' + l.thinkStep; cnt[k] = (cnt[k] || 0) + 1; });
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    const STEPS = (root.PokerQuiz && root.PokerQuiz.STEPS) || [], nm = id => ((STEPS.find(s => s.id === id) || {}).ko || id).split(' — ')[0];
    const hit = top && D.length >= 10 && top[1] >= 4 && top[1] / M.length >= 0.4;
    const [pro, me] = top ? top[0].split('>') : ['', ''];
    return { id: 'steps', kind: 'warn', rung: 2, lv: D.length < 10 ? 'collect' : hit ? (D.length >= 30 ? 'pattern' : 'signal') : 'off', P: hit ? 0.85 : 0, n: D.length, need: 10, have: D.length, loss: 0,
      text: hit ? `같은 장면에서 프로가 가장 중요하게 본 기준은 ‘${nm(pro)}’, 내가 본 기준은 ‘${nm(me)}’였어요 (${frac(top[1], D.length)}).` : '',
      next: hit ? `다음 판에는 ‘${nm(pro)}’부터 떠올려 봐요. 정답은 아니고, 다르게 보는 연습이에요.` : '', art: 'ladder' };
  }
  // M6 공격성 기울기. 연구 근거는 없고 기준선 비교 — 셋 다 '경향'으로만 말하자고 함.
  //   같은 자리에서 프로와 내가 엇갈린 결정만 본다(맥니마 검정처럼): a = 프로 벳·레이즈 & 나 체크·콜, b = 프로 체크·콜 & 나 벳·레이즈.
  //   a/(a+b)가 0.6을 넘을 사후확률 ≥ 0.8이면 수동 쪽, b 쪽이면 공격 쪽. 학습과학 안의 0.7 문턱을 사후확률로 바꾼 것(회의록 §3)
  function mPassive(log, on) {
    const W = log.filter(l => l.pro && l.my && !l.branchedBefore);
    const a = W.filter(l => aggr(l.pro.act) && passive(l.my.act)).length, b = W.filter(l => passive(l.pro.act) && aggr(l.my.act)).length, n = a + b;
    const P1 = n ? pOver(a, n, 0.6, 0.5) : 0, P2 = n ? pOver(b, n, 0.6, 0.5) : 0;
    const over = P2 > P1, P = Math.max(P1, P2), lv = level(P, n, 10, on);
    return { id: 'passive', kind: 'warn', rung: 4, lv, P, n, need: 10, have: n, loss: 0,
      text: over ? `프로와 엇갈린 자리에서 나만 벳·레이즈한 쪽이 많아요 (${frac(b, n)}).` : `프로와 엇갈린 자리에서 프로는 벳, 나는 체크·콜인 쪽이 많아요 (${frac(a, n)}).`,
      next: over ? '벳 전에 “더 약한 패가 콜해 줄까, 더 좋은 패가 접어 줄까?”를 물어봐요.' : '패가 강하면 “더 약한 패가 콜해 줄까?”를 물어보고, 그렇다면 벳해 봐요.', art: over ? 'brake' : 'push' };
  }
  // M7 읽고도 한 콜: 내 읽기(액션 전에 잠근 승률)는 폴드를 말했는데 콜했고, 계산으로도 비쌌던 결정(포커 코치 안)
  function mHope(log, on) {
    const F = log.filter(l => l.belief && !l.belief.hint && l.belief.implied === 'fold' && l.judge && l.judge.m != null);
    const x = F.filter(l => callLike(l) && l.judge.m < -l.judge.tol).length, P = F.length ? pOver(x, F.length, 0.3) : 0;
    return { id: 'hope', kind: 'warn', rung: 1, lv: level(P, F.length, 8, on), P, n: F.length, need: 8, have: F.length, loss: F.filter(l => callLike(l) && l.judge.type === 'overCall').reduce((s, l) => s + (l.judge.lossBB || 0), 0),
      text: `내가 예상한 승률대로라면 폴드인데 콜한 적이 있어요 (${frac(x, F.length)}).`,
      next: '예상한 승률이 본전보다 낮으면 접어 봐요. 콜하고 싶다면 승률부터 다시 생각해 봐요.', art: 'note' };
  }

  // ---------------- 강점(늘 한 장) ----------------
  function strengths(log, rush) {
    const out = [];
    const P = log.filter(l => l.belief && l.belief.price).slice(-10), pr = P.filter(l => l.belief.price.ok).length;
    if (P.length >= 8 && pr / P.length >= 0.8) out.push({ id: 'good-price', kind: 'good', rung: 1, lv: 'tip', text: `본전 계산을 잘하고 있어요 (최근 ${frac(pr, P.length)} 맞힘).`, next: '이제 상대가 들 만한 패에 내가 얼마나 이길지 생각해 봐요.', art: 'sprout' });
    const J = log.filter(isJ), a = J.slice(-10), b = J.slice(-20, -10);
    if (b.length === 10 && a.length === 10) { const ra = a.filter(isBad).length, rb = b.filter(isBad).length;
      if (rb - ra >= 2) out.push({ id: 'good-trend', kind: 'good', rung: 0, lv: 'tip', text: `아쉬운 결정이 줄었어요 (그 전 10번 중 ${rb}번 → 최근 10번 중 ${ra}번).`, next: '지금처럼, 결정할 때마다 이유를 한 줄로 말해 봐요.', art: 'sprout' }); }
    const C = log.filter(l => l.belief && l.belief.coherent != null && !l.belief.hint).slice(-15), co = C.filter(l => l.belief.coherent).length;
    if (C.length >= 10 && co / C.length >= 0.8) out.push({ id: 'good-coh', kind: 'good', rung: 2, lv: 'tip', text: `예상한 승률과 실제 행동이 잘 맞아요 (${frac(co, C.length)}).`, next: '다음은 그 승률을 더 정확하게. 상대가 들 만한 패부터 좁혀 봐요.', art: 'sprout' });
    if (rush.good) out.push({ id: 'good-fast', kind: 'good', rung: 1, lv: 'tip', text: `빨리 골라도 아슬아슬한 자리를 잘 맞혔어요 (${frac(rush.fastOk, rush.fastN)}).`, next: '다만 팟이 클 때는 한 번 더 생각해 봐요.', art: 'sprout' });
    return out;
  }

  // 최근 내 결정 하나(회의 #21, 3/3 합의): 습관 지표는 결정이 여러 개 모여야 말할 수 있어 첫 판들에서는 비어 있었다. 최근 10판의 채점된 결정 중 가장 최근의 아쉬운 것 하나(없으면 좋은 것 하나)를 사실로만 말한다.
  function lastCase(log) {
    const recent = plays(log).slice(-10).flat().filter(l => l.judge && l.judge.scored && l.judge.need > 0 && l.judge.e != null), P = v => Math.round(v * 100);
    const bad = recent.filter(isBad).pop(), l = bad || recent.filter(x => x.judge.type === 'ok').pop(); if (!l) return null;
    const d = new Date(l.t), ST = { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버' }, act = l.my.act === 'fold' ? '폴드' : l.my.act === 'call' ? '콜' : '올인', j = l.judge, priceBad = l.belief && l.belief.price && l.belief.price.ok === false;
    return { id: 'case', kind: 'case', rung: 0, lv: 'tip', when: `${d.getMonth() + 1}월 ${d.getDate()}일`, art: bad ? 'scale' : 'sprout',
      text: `${ST[l.street] || ''} ${act}: ${P(j.need)}%만 이기면 본전인데, 앱 계산으로는 ${P(j.e)}%쯤 이기는 자리였어요.`,
      next: !bad ? '좋은 결정이었어요. 이겼든 졌든 같은 자리면 같은 선택을 해요.' : priceBad ? '다음 판 생각: 콜값 / (팟 + 콜값)부터 내 봐요.' : l.street === 'preflop' ? '다음 판 생각: 이 상대는 얼마나 넓게 올인하는 사람일까?' : '다음 판 생각: 이 상대는 뭘 들고 여기까지 왔을까?' };
  }

  const DEFAULTS = n => [
    { id: 'd-price', kind: 'tip', rung: 1, lv: 'tip', text: '콜 전에 “손해 보지 않으려면 최소 몇 % 이겨야 하지?”부터.', next: '콜값 / (팟 + 콜값) = 본전 승률. 이것 하나면 1단계예요.', art: 'scale' },
    { id: 'd-result', kind: 'tip', rung: 0, lv: 'tip', text: '결과보다 이유가 공부예요. 잘 콜해도 질 수 있어요.', next: '콜한 판이 끝나면 “🎲 운이었나?” 칸에서 결정의 몫과 결과의 몫을 나눠 보여 드려요.', art: 'coin' },
    { id: 'd-collect', kind: 'tip', rung: 0, lv: 'collect', text: `판이 쌓이면 내 습관을 찾아 알려 드릴게요 (${Math.min(n, 5)}/5판).`, next: '한 판 한 판의 결정이 실시간으로 저장되고 있어요.', art: 'notebook' }];

  function ladderTip(ld) {
    if (!ld || !ld.rung) return null;
    return { id: 'ladder-' + ld.i, kind: 'tip', rung: ld.i + 1, lv: 'tip', text: `지금 연습 중인 단계는 ${ld.i + 1}단계 ‘${ld.rung.name}’${ieyo(ld.rung.name)}.`, next: `다음 판에서 물어볼 것: “${ld.rung.q}”`, art: 'ladder' };
  }

  // 켜짐 기억(히스테리시스). 같은 기기의 localStorage에만 둔다
  function onSet() { try { return new Set(JSON.parse(localStorage.getItem('pkCoachOn') || '[]')); } catch (e) { return new Set(); } }
  function saveOn(s) { try { localStorage.setItem('pkCoachOn', JSON.stringify([...s])); } catch (e) {} }

  /** 분석: 순환할 카드(최대 4장)와 지표 요약(계정 db·Claude 편지용) */
  function analyze(log, opts) {
    opts = opts || {};
    log = (log || []).filter(l => l && l.t && l.my);
    const nPlays = plays(log).length, on = onSet();
    const lc = lastCase(log);
    if (nPlays < 5) return { cards: lc ? [lc].concat(DEFAULTS(nPlays).slice(0, 2)) : DEFAULTS(nPlays), metrics: [], nPlays, nDec: log.length };
    const fns = [mAfterLoss, mRush, mRead, mSteps, mSunk, mPassive, mHope];
    // ① 원칙: 프로의 선택·단계는 ②(프로의 실제 플레이)를 본 핸드에서만 쓴다(다시 칠 때 스포일러 방지)
    const seen = opts.seen2 instanceof Set ? opts.seen2 : null, proLog = seen ? log.filter(l => seen.has(l.handId)) : log;
    const M = fns.map(f => { const prev = on.has(f.name); try { return f(f === mSteps || f === mPassive ? proLog : log, prev); } catch (e) { return null; } }).filter(Boolean);
    const nowOn = new Set(); M.forEach((m, i) => { if (m.lv === 'signal' || m.lv === 'pattern') nowOn.add(fns[i].name); }); saveOn(nowOn);
    const live = m => m.lv === 'signal' || m.lv === 'pattern';
    const score = m => m.P * (1 + (m.loss || 0) / 10);
    const cards = [];
    // 1) 상태 슬롯: 방금 아픈 판이 있었으면 맨 앞(신호가 없어도 부드러운 한 줄)
    const AL = M.find(m => m.id === 'afterLoss');
    if (lc) cards.push(lc);
    if (AL && AL.recent) cards.push(live(AL) ? AL : { id: 'afterLoss-now', kind: 'state', rung: 0, lv: 'tip', text: '방금 아픈 판이 있었어요. 결정은 결정, 결과는 결과예요.', next: AL.next, art: 'wave' });
    else if (AL && live(AL)) cards.push(AL);
    // 2) 과정 슬롯(서두름·읽기·생각 단계) 1장, 3) 행동 슬롯(매몰비용·공격성·읽고도 콜) 1장. 처음 30판은 경고를 1장만(학습과학 안)
    const pick = ids => M.filter(m => ids.includes(m.id) && live(m)).sort((a, b) => score(b) - score(a) || a.rung - b.rung)[0];
    const proc = pick(['rush', 'read', 'steps']), act = pick(['sunk', 'passive', 'hope']);
    const warnMax = nPlays < 30 ? 1 : 2, warns = [proc, act].filter(Boolean).sort((a, b) => score(b) - score(a)).slice(0, warnMax);
    warns.forEach(w => cards.push(w));
    // 4) 강점 한 장(늘). 없으면 가장 가까운 '모으는 중' 지표의 진척
    const S = strengths(log, M.find(m => m.id === 'rush') || {});
    if (S.length) cards.push(S[(nPlays + log.length) % S.length]);
    else { const c = M.filter(m => m.lv === 'collect' && m.need && m.have > 0).sort((a, b) => b.have / b.need - a.have / a.need)[0];
      if (!lc) cards.push(c ? { id: 'collect-' + c.id, kind: 'tip', rung: c.rung, lv: 'collect', text: `습관을 하나 더 살펴보고 있어요 (${c.have}/${c.need}).`, next: '판이 쌓일수록 조언이 정확해져요. 몇 판으로는 연습 신호일 뿐이에요.', art: 'notebook' }
        : { id: 'good-steady', kind: 'good', rung: 0, lv: 'tip', text: '지금 기록에서 눈에 띄게 흔들리는 습관은 없어요.', next: '다음 단계의 질문을 하나 더 떠올려 봐요.', art: 'sprout' }); }
    // 5) 남는 자리는 사다리 칸 팁
    if (cards.length < 4) { const t = ladderTip(opts.ladder); if (t) cards.push(t); }
    if (cards.length < 3) cards.push(DEFAULTS(nPlays)[1]);
    return { cards: cards.slice(0, 4), metrics: M.map(m => ({ id: m.id, lv: m.lv, P: +(m.P || 0).toFixed(2), n: m.n, text: m.text || '' })), nPlays, nDec: log.length };
  }

  // ---------------- 그림 (작은 SVG, CSS로 자동 반복) ----------------
  const ART = {
    scale: '<g class="ca-sway"><line x1="32" y1="14" x2="32" y2="50"/><line x1="12" y1="22" x2="52" y2="22"/><path d="M12 22 6 36h12z"/><path d="M52 22 46 36h12z"/></g><circle cx="12" cy="33" r="3" class="ca-fill"/><line x1="22" y1="52" x2="42" y2="52"/>',
    coin: '<g class="ca-flip"><ellipse cx="32" cy="32" rx="16" ry="16" class="ca-fillsoft"/><text x="32" y="38" text-anchor="middle" class="ca-txt">?</text></g>',
    notebook: '<rect x="14" y="10" width="36" height="44" rx="4"/><line x1="20" y1="22" x2="44" y2="22"/><line x1="20" y1="32" x2="44" y2="32"/><line x1="20" y1="42" x2="36" y2="42"/><circle cx="40" cy="42" r="2.6" class="ca-fill ca-blink"/>',
    anchor: '<g class="ca-bob"><circle cx="32" cy="14" r="4"/><line x1="32" y1="18" x2="32" y2="44"/><path d="M18 36c2 8 8 10 14 10s12-2 14-10"/></g><line x1="32" y1="2" x2="32" y2="10" class="ca-cut"/>',
    wave: '<path class="ca-wavep" d="M4 42c6-6 12-6 18 0s12 6 18 0 12-6 18 0"/><g class="ca-bob"><path d="M22 34h20l-4 6H26z" class="ca-fillsoft"/><line x1="32" y1="18" x2="32" y2="34"/><path d="M32 18l8 8h-8z" class="ca-fill"/></g>',
    hourglass: '<path d="M20 10h24M20 54h24M22 10c0 14 20 14 20 22s-20 8-20 22M42 10c0 14-20 14-20 22s20 8 20 22"/><path d="M26 48h12l-6-6z" class="ca-fill ca-grow"/><circle cx="32" cy="34" r="1.6" class="ca-fill ca-drop"/>',
    gauge: '<path d="M10 44a22 22 0 0 1 44 0"/><line x1="32" y1="44" x2="32" y2="24" class="ca-needle"/><circle cx="32" cy="44" r="3" class="ca-fill"/>',
    ladder: '<line x1="20" y1="8" x2="20" y2="56"/><line x1="44" y1="8" x2="44" y2="56"/><line x1="20" y1="48" x2="44" y2="48"/><line x1="20" y1="36" x2="44" y2="36"/><line x1="20" y1="24" x2="44" y2="24"/><line x1="20" y1="12" x2="44" y2="12"/><circle cx="32" cy="44" r="3.4" class="ca-fill ca-climb"/>',
    push: '<rect x="8" y="26" width="14" height="14" rx="3" class="ca-fillsoft"/><g class="ca-slide"><circle cx="34" cy="33" r="6" class="ca-fill"/><path d="M44 33h12M50 27l6 6-6 6"/></g>',
    brake: '<g class="ca-slide2"><circle cx="20" cy="33" r="6" class="ca-fill"/></g><path d="M36 18v30M36 18h14v14H36"/>',
    note: '<rect x="10" y="12" width="24" height="18" rx="3" class="ca-sway"/><text x="22" y="25" text-anchor="middle" class="ca-txt ca-small">폴드</text><g class="ca-slide"><circle cx="40" cy="44" r="6" class="ca-fill"/></g>',
    sprout: '<path d="M32 54V32"/><path class="ca-grow" d="M32 36c-10 0-14-6-14-12 8 0 14 4 14 12zM32 32c0-8 6-14 16-14 0 8-6 14-16 14z"/><path d="M20 54h24l-3 6H23z" class="ca-fillsoft"/>',
    mail: '<rect x="8" y="16" width="48" height="32" rx="4" class="ca-fillsoft"/><path d="M8 18l24 18 24-18"/><circle cx="50" cy="16" r="5" class="ca-fill ca-blink"/>'
  };
  const art = k => `<svg viewBox="0 0 64 64" class="ca ca-${k}" aria-hidden="true">${ART[k] || ART.notebook}</svg>`;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const LV = { signal: '아직 확실하지 않아요 · 몇 판 더 볼게요', pattern: '여러 판에서 꾸준히 보여요', collect: '모으는 중', tip: '' };
  const KIND = { warn: '습관 하나', state: '지금 상태', good: '잘하고 있는 것', case: '최근 내 결정 하나', tip: '다음 판 생각', mail: 'Claude의 편지' };

  // 편지(Claude가 계정 db에 써 둔 조언)를 카드로
  function mailCard(m) {
    if (!m || !m.text) return null;
    const d = m.at ? new Date(m.at) : null;
    return { id: 'mail', kind: 'mail', lv: 'tip', text: m.text, next: m.next || '', art: 'mail', when: [d && !isNaN(d) ? `${d.getMonth() + 1}월 ${d.getDate()}일` : '', m.basis || ''].filter(Boolean).join(' · ') };
  }

  let timer = null;
  /** el 안에 카드를 그리고 자동으로 돌린다(버튼 없음, 7초 간격, 화면 밖·숨김일 때 멈춤) */
  function mount(el, res, mail) {
    if (!el) return;
    clearInterval(timer);
    const cards = (mail ? [mailCard(mail)] : []).concat(res.cards).filter(Boolean).slice(0, 5);
    el.innerHTML = `<div class="coach" role="region" aria-label="내 행동 조언" aria-live="off">${cards.map((c, i) => `
      <article class="coach-card k-${c.kind} lv-${c.lv}${i ? '' : ' on'}" data-id="${esc(c.id)}">
        <div class="coach-art">${art(c.art)}</div>
        <div class="coach-body"><p class="coach-kind">${KIND[c.kind] || ''}${c.when ? ' · ' + esc(c.when) : ''}</p>
          <p class="coach-text">${esc(c.text)}</p>${c.next ? `<p class="coach-next">→ ${esc(c.next)}</p>` : ''}
          ${LV[c.lv] ? `<p class="coach-lv">${LV[c.lv]}</p>` : ''}</div></article>`).join('')}
      <div class="coach-dots" aria-hidden="true">${cards.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div></div>`;
    try { localStorage.setItem('pkCoachShown', JSON.stringify(cards.map(c => c.id))); } catch (e) {}
    if (cards.length < 2) return;
    let i = 0; const C = el.querySelectorAll('.coach-card'), D = el.querySelectorAll('.coach-dots i');
    timer = setInterval(() => {
      if (!document.body.contains(el)) { clearInterval(timer); return; }
      if (document.hidden || el.offsetParent === null) return;
      C[i].classList.remove('on'); D[i].classList.remove('on'); i = (i + 1) % C.length; C[i].classList.add('on'); D[i].classList.add('on');
    }, 7000);
  }

  root.Coach = { analyze, mount, lastCase, _t: { pDiff, pOver, Phi, plays } };
})(typeof window !== 'undefined' ? window : globalThis);
