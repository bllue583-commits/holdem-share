/* board.js — 플랍을 읽는 생각 순서(회의 #18). window.BoardRead
   출처: 유튜브 '포커학개론' brThTuL2atU(1,755개 플랍 → 13갈래, 30BB 버튼 vs BB 싱글 레이즈 팟). 자막과 화면 수치를 직접 확인해 옮겼다.
   순서: ① 어떤 플랍인가 → ② 누구에게 잘 맞나 → ③ 아주 센 패는 누가 많나 → ④ 그래서 어떻게 치나 → ⑤ 내 패는?
   원칙: 표는 레인지 전체의 평균이라 채점에 쓰지 않는다. 빈도 숫자는 표와 조건이 같은 판(kind 'chart')에서만 보인다.
   검증: tools/audit/25-board-read.js */
(function (root) {
  'use strict';
  const RV = '23456789TJQKA', rk = c => RV.indexOf(c[0]) + 2, nm = r => (r === 10 ? '10' : RV[r - 2]);
  const big = r => r >= 10 && r < 14;                                  // 브로드웨이 K·Q·J·10
  // 체크 / 팟 25% / 팟 62% (%), 오프너 에쿼티(영상에 나온 것만). 트립스 보드는 영상에 수치가 없다
  const CHART = {
    abb: { f: [0, 20, 80], eq: 65.9 }, abx: { f: [0, 43, 57], eq: 65.1 }, axy: { f: [0, 21, 79], eq: 61.9 }, bbb: { f: [18, 10, 72], eq: 62.3 },
    bb2: { f: [14, 74, 12] }, kq: { f: [20, 67, 14] }, jt: { f: [28, 46, 27], eq: 57.1 }, jtc: { f: [29, 42, 30] },
    lowc: { f: [48, 14, 38], eq: 53.9 }, low: { f: [35, 24, 41] }, pair: { f: [22, 76, 2], eq: 60.9 }, mono: { f: [11, 71, 18] }, trips: {}
  };
  /** 플랍 세 장 → { key, name, pair }. 13갈래는 서로 겹치지 않고 모든 플랍을 덮는다 */
  function classify(cards) {
    const f = cards.slice(0, 3); if (f.length < 3) return null;
    const [a, b, c] = f.map(rk).sort((x, y) => y - x), suits = new Set(f.map(x => x[1])).size;
    const R = (key, name, more) => Object.assign({ key, name, hi: a }, more);
    if (suits === 1) return R('mono', '무늬 셋이 같은 모노톤');
    if (a === c) return R('trips', `${nm(a)}만 세 장`, { pair: a });
    if (a === b || b === c) return R('pair', `${nm(b)}${b === 14 || [2, 4, 5, 9].includes(b) ? '가' : '이'} 두 장인 페어 보드`, { pair: b, side: a === b ? c : a });
    if (a === 14) return big(c) ? R('abb', 'A와 브로드웨이 두 장') : big(b) ? R('abx', 'A와 브로드웨이 한 장') : R('axy', 'A와 낮은 카드 두 장');
    if (big(c)) return R('bbb', '브로드웨이 세 장');
    if (big(b)) return R('bb2', '브로드웨이 두 장');
    if (a >= 12) return R('kq', `${nm(a)} 하이에 낮은 카드 두 장`);
    const conn = a - c <= 4;                                           // 두 장만 들어도 스트레이트가 되는 간격
    if (a >= 10) return conn ? R('jtc', `${nm(a)} 하이에 숫자가 이어진 보드`) : R('jt', `${nm(a)} 하이에 낮은 카드 두 장`);
    return conn ? R('lowc', '낮은 숫자가 이어진 보드') : R('low', '낮은 숫자가 이어지지 않는 보드');
  }
  /** 프리플랍이 어떻게 흘렀나 → { kind, raiser }. kind: chart(표와 같은 조건) · srp(레이즈 1번, BB 콜) · other · hu · limp · 3bet */
  function spot(S) {
    const pre = (S.log || []).filter(x => x.street === 'preflop'), ups = pre.filter(x => x.act === 'raise' || x.act === 'bet' || x.act === 'allin');
    if (!ups.length) return { kind: 'limp', raiser: null };
    const raiser = ups[ups.length - 1].p, first = S.postFirst === raiser;     // first: 레이즈한 쪽이 플랍에서 먼저 행동
    if (ups.length > 1) return { kind: '3bet', raiser, first };
    if (S.hu) return { kind: 'hu', raiser, first };
    if (S.pos[1 - raiser] !== 'BB') return { kind: 'other', raiser, first };
    // 유효 스택은 프리플랍 시작 때로 센다: 지금 스택 + 플랍에 낸 칩 + 프리플랍에 맞춘 칩
    const eff = (Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) + (ups[0].to || 0)) / S.bb;
    return { kind: S.pos[raiser] === 'BTN' && !first && eff >= 20 && eff <= 40 ? 'chart' : 'srp', raiser, first };
  }
  // 10번 중 몇 번(합이 10이 되게 큰 나머지부터 올린다). 0번은 '거의 없음'
  function freqKo(f) {
    const n = f.map(v => Math.floor(v / 10)), o = f.map((v, i) => [v % 10, i]).sort((a, b) => b[0] - a[0]);
    for (let i = 0; n[0] + n[1] + n[2] < 10; i++) n[o[i % 3][1]]++;
    return '10번이면 ' + ['체크', '작은 벳(팟의 1/4)', '큰 벳(팟의 2/3쯤)'].map((w, i) => [w, n[i]]).filter(x => x[1]).map(x => `${x[0]} ${x[1]}번`).join(', ') + '쯤';
  }
  const AHI = ['abb', 'abx', 'axy', 'bbb'];
  /** 다섯 단계 문장. side = 나. 상대의 실제 패·모델 승률은 쓰지 않는다 */
  function read(S, side) {
    const t = classify(S.board || []); if (!t) return null;
    const sp = spot(S), k = t.key, me = sp.raiser === side;
    const R = me ? '레이즈한 나' : '레이즈한 상대', C = me ? '콜한 상대' : '콜한 나';
    const known = sp.kind === 'chart' || sp.kind === 'srp', out = { type: t, spot: sp };
    // ② 누구에게 잘 맞나
    if (sp.kind === 'limp') out.who = '프리플랍에 레이즈가 없어서 둘 다 아무 패나 들고 있을 수 있어요. 누구에게 좋은 플랍이라고 말하기 어려워요.';
    else if (sp.kind === 'hu') out.who = '헤즈업은 둘 다 넓은 레인지로 들어와서 플랍만으로는 유불리가 크게 갈리지 않아요. 이 상대가 어떤 패로 들어오는지를 먼저 떠올려요.';
    else if (sp.kind === '3bet') out.who = `마지막에 ${R}에게 AA~JJ·AK 같은 패가 많아요. ${t.hi >= 12 ? '높은 카드가 깔려서 그쪽에 더 반가운 플랍이에요.' : '낮은 카드만 깔려도 오버페어는 그대로 앞서요.'}`;
    else if (sp.kind === 'other') out.who = `${C}도 좋은 패를 골라 콜한 자리라, BB가 콜했을 때보다 차이가 작아요.`;
    else out.who = AHI.includes(k) ? `${R}에게 더 잘 맞아요. 큰 A와 브로드웨이는 레이즈한 쪽에 많고, BB가 그런 패를 들었다면 3벳했을 때가 많아요.`
      : k === 'lowc' ? `${R}의 우위가 가장 작은 플랍이에요. 낮고 이어진 카드는 BB에서 ${C}도 많이 들고 있어요.`
      : k === 'low' || k === 'jt' || k === 'jtc' ? `${R}에게 조금 유리하지만 A·K 하이도 많이 빗나가서, 우위가 평소보다 작아요.`
      : k === 'pair' || k === 'trips' ? `둘 다 거의 못 맞는 플랍이에요. 그래서 처음부터 더 센 패를 든 ${R}에게 조금 유리해요.`
      : k === 'mono' ? `${R}에게 조금 유리하지만, 플러시는 양쪽 다 들고 있을 수 있어요.`
      : `${R}에게 유리한 편이에요. ${C}는 이 플랍을 못 맞힌 패가 많아요.`;
    // ③ 아주 센 패는 누가 많나 (페어 숫자의 쏠림은 레인지 가정 셋에서 부호가 같은 3~7, J~A만 단정)
    if (k === 'pair') out.nuts = !known ? `${nm(t.pair)}${t.pair === 14 || [2, 4, 5, 9].includes(t.pair) ? '가' : '이'} 든 패를 누가 더 많이 들고 왔을지 세어 봐요. 그쪽에 트립스가 많아요.`
      : t.pair >= 3 && t.pair <= 7 ? `트립스는 ${C}에게 더 많아요. ${nm(t.pair)}${[4, 5].includes(t.pair) ? '가' : '이'} 든 패는 싸게 콜할 수 있는 BB가 더 많이 들고 와요.`
      : t.pair >= 11 ? `트립스는 ${R}에게 더 많아요. ${nm(t.pair)}${t.pair === 14 ? '가' : '이'} 든 좋은 패로는 레이즈하고 들어올 때가 많아요.`
      : '트립스는 둘이 비슷해요. 어느 쪽이 많다고 말하기 어려워요.';
    else if (k === 'trips') out.nuts = '포카드는 거의 없어요. 포켓 페어(풀하우스)를 누가 더 들고 있을지 떠올려요.';
    else if (k === 'mono') out.nuts = '이미 플러시가 나올 수 있어요. 이 무늬의 A나 K를 누가 들고 있을지가 중요해요.';
    else if (k === 'lowc' || k === 'jtc') out.nuts = known ? `스트레이트와 투페어는 ${C}에게도 많아요. 그래서 원페어로 팟을 크게 키우기 부담스러워요.` : '이미 스트레이트가 나올 수 있어요. 이어지는 숫자를 누가 더 들고 있을지 떠올려요.';
    else if (known && (AHI.includes(k) || k === 'bb2' || k === 'kq')) out.nuts = `가장 큰 셋과 투페어는 ${R}에게 더 많아요. BB는 큰 포켓 페어를 들면 대개 3벳했을 테니까요.`;
    else if (known) out.nuts = `오버페어는 ${R}에게, 작은 투페어는 ${C}에게 더 많아요.`;
    else out.nuts = '셋과 투페어가 될 만한 패를 누가 더 들고 왔을지 떠올려요.';
    // ④ 그래서 어떻게 치나
    const f = CHART[k].f;
    if (sp.kind === 'chart' && f) {
      const [c, , b] = f, s = f[1];
      out.plan = `${R}는 ` + (c < 5 ? (b >= 70 ? '거의 늘 벳하고, 주로 크게 치는' : '거의 늘 벳하고, 크기는 섞는') : b >= 50 ? '크게 자주 벳하는' : s >= 60 ? '작게 자주 벳하는' : c >= 30 ? '체크를 많이 섞고, 칠 때는 크게 치는' : '작은 벳을 위주로 체크와 큰 벳도 섞는') + ' 편이에요.';
      out.freq = freqKo(f);
      if (k === 'pair' && t.pair >= 3 && t.pair <= 7 && t.side >= 12 && t.side < 14) {
        out.plan = `페어 보드는 보통 작게 자주 벳하지만, 여기는 예외예요. ${C}에게 트립스가 많아서 ${R}는 체크를 더 섞는 편이에요.`; out.freq = 'Q44라면 10번에 체크 5번, 작은 벳 5번쯤'; }
    } else if (sp.kind === 'srp') {
      const who = me ? '나는' : '상대는';
      out.plan = sp.first ? `레이즈했지만 플랍에서 먼저 행동하는 자리라, ${who} 체크를 더 섞는 편이 자연스러워요.`
        : AHI.includes(k) ? `${who} 자주 벳할 만한 플랍이에요.` : k === 'lowc' || k === 'low' ? `${who} 체크를 더 섞을 만한 플랍이에요.` : k === 'pair' || k === 'kq' || k === 'bb2' || k === 'mono' ? `${who} 벳한다면 작게 자주 칠 만한 플랍이에요.` : `${who} 벳과 체크를 섞을 만한 플랍이에요.`;
    } else out.plan = k === 'pair' || k === 'trips' || k === 'kq' ? '서로 못 맞혔을 때가 많은 플랍이에요. 먼저 벳하는 쪽은 작은 크기로도 상대를 접게 할 수 있어요.'
      : k === 'lowc' || k === 'jtc' || k === 'mono' || k === 'bbb' ? '이미 완성된 패가 있을 수 있는 플랍이에요. 원페어라면 팟을 천천히 키우는 편이 편해요.'
      : k === 'abb' || k === 'abx' || k === 'axy' ? 'A가 있는 쪽과 없는 쪽이 갈려요. 상대가 A로 들어왔을 만한지부터 따져 봐요.'
      : '턴에 이길 순서가 바뀌기 쉬운 플랍이에요. 지금 앞서 있다면 벳해서 드로우에게 값을 받아요.';
    return out;
  }
  // ① 액션 전: 모양(누구나 보이는 정보)만 알려 주고 나머지는 질문으로 남긴다
  const askHTML = r => r ? `<p class="small br-ask"><b>플랍 읽기</b> · ${r.type.name}예요. ${r.spot.raiser == null ? '누구에게 더 잘 맞을까요?' : '레이즈한 쪽과 콜한 쪽 중 누구에게 더 잘 맞을까요?'} 아주 센 패는 누가 더 많을까요?</p>`.replace(/(보드|모노톤|두 장|세 장|한 장)예요/, (m, w) => w + (w === '보드' ? '예요' : '이에요')) : '';
  // 폰: 화면 아래 고정 막대 안의 한 줄(위 문장은 접힌 아래쪽에 있어 안 보인다)
  const miniHTML = r => r ? `<span class="br-mini"><b>${r.type.name}</b> · 누구에게 더 잘 맞을까요?</span>` : '';
  // 결정 직후 풀이: 한 줄만
  const lineHTML = r => r ? `<p><b class="ex-k">플랍 모양</b> <b>${r.type.name}</b>. ${r.who}</p>` : '';
  // ② 프로의 플랍 결정 옆: 순서 전체
  function blockHTML(r, mine) {
    if (!r) return '';
    const li = (q, a) => `<li><span>${q}</span><p>${a}</p></li>`;
    return `<section class="br-read"><h4>이 플랍, 이런 순서로 읽어요</h4><ol>
      ${li('어떤 플랍일까', `<b>${r.type.name}</b>`)}${li('누구에게 잘 맞을까', r.who)}${li('아주 센 패는 누가 많을까', r.nuts)}
      ${li('그래서 어떻게 칠까', r.plan + (r.freq ? ` <small class="muted">${r.freq}</small>` : ''))}${mine ? li('그럼 내 패는', `지금 <b>${mine}</b>. 앞의 경향은 들고 있을 만한 패 전체 이야기라, 마지막은 내 패로 정해요.`) : ''}</ol>
      ${r.freq ? '<p class="small muted">숫자는 30BB 버튼 대 BB에서 솔버가 낸 평균이에요. 프로가 다르게 쳤다고 틀린 건 아니에요.</p>' : ''}</section>`;
  }
  root.BoardRead = { classify, spot, read, askHTML, miniHTML, lineHTML, blockHTML, CHART };
})(typeof window !== 'undefined' ? window : globalThis);
