/* 플레이 기록을 계정에 저장한다 (2026-12-07, '플레이 이력 남기기').
 * 왜: localStorage는 그 기기·그 브라우저에만 남아서 회사 PC에서 친 기록이 폰에서는 0으로 보였다.
 *     아티팩트의 db에 사용자별로 저장하면 같은 계정으로 연 PC·폰이 같은 기록을 본다. localStorage는 오프라인·로딩 전 보조로 남긴다.
 * 구조 (Claude가 db_query로 읽고 복기·질문에 쓸 수 있게 필드를 펼쳐 둔다):
 *   plays/<uid>                    설정·진도 한 문서 { prefs: {pkCount, pkRung, pkLadder, pkReview, pkSeen2, pkLevel, pkStory}, updatedAt }
 *   plays/<uid>/hands/<playId>     한 판(① 내 플레이 한 번) = 한 문서
 *     { v, playId, at, handId, side, player, street(마지막), n, scored, good, close, bad, matchPro, lossBB, steps[], proSteps[], decisions[TRAINER_LOG 항목], updatedAt }
 * 규칙: plays/{self}는 본인만 쓰고 읽는다. plays 전체는 소유자(admin 이상)가 읽을 수 있어 Claude가 소유자로 기록을 분석할 수 있다. */
(function () {
  const LS_KEYS = ['pkCount', 'pkRung', 'pkLadder', 'pkReview', 'pkSeen2', 'pkLevel', 'pkStory'];
  const ST = { mode: 'local', uid: null, db: null, sent: new Map(), prefSent: '', timer: null, busy: false, again: false, listeners: [], err: '',
    savedAt: 0, base: false, syncing: null, onMerged: null, pending: false, tries: 0, behavior: null, mail: null, mailFns: [] };
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} };
  const safeId = s => String(s).replace(/[^A-Za-z0-9_.~:@+-]/g, '_').slice(0, 180);
  const key = l => (l.play || '') + '|' + l.t + '|' + l.street;
  const emit = () => ST.listeners.forEach(f => { try { f(ST.mode); } catch (e) {} });
  const emitMail = () => ST.mailFns.forEach(f => { try { f(ST.mail); } catch (e) {} });

  // 예전 기록에는 판 구분(play)이 없다: 같은 핸드·같은 쪽이 이어진 결정들을 한 판으로 묶는다.
  function tagPlays(log) {
    let prev = null;
    log.forEach(l => {
      if (!l.play) {
        const same = prev && prev.handId === l.handId && prev.side === l.side && (Date.parse(l.t) - Date.parse(prev.t)) < 30 * 60 * 1000 && prev.street !== 'river';
        l.play = same && prev.play ? prev.play : safeId(l.handId + '~' + Date.parse(l.t).toString(36));
      }
      prev = l;
    });
    return log;
  }
  const newPlayId = handId => safeId(handId + '~' + Date.now().toString(36));

  function summarize(ds) {
    const J = ds.filter(d => d.judge && d.judge.scored), c = t => J.filter(d => t.includes(d.judge.type)).length;
    const P = ds.filter(d => d.pro), first = ds[0], last = ds[ds.length - 1];
    return { v: 1, playId: first.play, at: first.t, handId: first.handId, side: first.side, player: first.player || '', street: last.street,
      n: ds.length, scored: J.length, good: c(['ok']), close: c(['close']), bad: c(['overFold', 'overCall']),
      matchPro: P.length ? P.filter(d => d.match).length / P.length : null, lossBB: +ds.reduce((n, d) => n + ((d.judge && d.judge.lossBB) || 0), 0).toFixed(1),
      steps: ds.map(d => d.thinkStep || null), proSteps: ds.map(d => d.proStep || null), decisions: ds, updatedAt: last.t };
  }
  function groups(log) { const m = new Map(); log.forEach(l => { if (!l.play) return; if (!m.has(l.play)) m.set(l.play, []); m.get(l.play).push(l); }); return m; }
  const prefsNow = () => { const p = {}; LS_KEYS.forEach(k => { const v = lsGet(k); if (v != null) p[k] = v; }); return p; };

  // 두 기기의 설정·진도 합치기: 횟수·칸은 큰 쪽, 본 핸드는 합집합, 나머지는 최근에 바뀐 쪽
  function mergePrefs(remote, remoteAt) {
    const localAt = +(lsGet('pkPrefsAt') || 0), newer = (remoteAt || 0) > localAt, out = {};
    LS_KEYS.forEach(k => {
      const a = lsGet(k), b = remote[k];
      if (b == null) return;
      if (a == null) { out[k] = b; return; }
      if (k === 'pkCount' || k === 'pkRung' || k === 'pkStory') out[k] = String(Math.max(+a || 0, +b || 0));
      else if (k === 'pkSeen2') { try { out[k] = JSON.stringify([...new Set(JSON.parse(a).concat(JSON.parse(b)))]); } catch (e) { out[k] = b; } }
      else if (newer) out[k] = b;
    });
    Object.keys(out).forEach(k => lsSet(k, out[k]));
    lsSet('pkPrefsSig', JSON.stringify(prefsNow())); if (newer) lsSet('pkPrefsAt', String(remoteAt));
  }

  async function pullAll() {
    const col = ST.db.collection('plays/' + ST.uid + '/hands'), got = [];
    let after = '';
    for (let page = 0; page < 30; page++) {     // 1000개씩, 시각 순으로
      let q = col.orderBy('at').limit(1000); if (after) q = col.where('at', '>', after).orderBy('at').limit(1000);
      const s = await q.get(); s.docs.forEach(d => { const x = d.data(); if (x && Array.isArray(x.decisions)) got.push(x); });
      if (s.size < 1000) break; after = s.docs[s.docs.length - 1].data().at;
    }
    return got;
  }
  // 로컬 기록과 계정 기록 합치기: 같은 결정(판·시각·스트리트)은 정보가 더 많은 쪽(공개 뒤 붙는 결과·적중 등)을 남긴다
  function mergeLog(remoteDocs) {
    const by = new Map(); tagPlays(window.TRAINER_LOG).forEach(l => by.set(key(l), l));
    remoteDocs.forEach(doc => doc.decisions.forEach(r => { const k = key(r), l = by.get(k); if (!l || JSON.stringify(r).length > JSON.stringify(l).length) by.set(k, Object.assign(l || {}, r)); }));
    const merged = [...by.values()].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
    window.TRAINER_LOG.length = 0; merged.forEach(l => window.TRAINER_LOG.push(l));
    remoteDocs.forEach(doc => ST.sent.set(doc.playId, JSON.stringify(doc.decisions)));
  }

  async function flush() {
    if (!ST.db || !ST.uid) return;
    if (!ST.base) return sync();   // 계정을 한 번 읽어 합치기 전에는 아무것도 쓰지 않는다
    if (ST.busy) { ST.again = true; return; }
    ST.busy = true;
    try {
      const G = groups(tagPlays(window.TRAINER_LOG));
      for (const [pid, ds] of G) {
        const js = JSON.stringify(ds); if (ST.sent.get(pid) === js) continue;
        await ST.db.doc('plays/' + ST.uid + '/hands/' + safeId(pid)).set(JSON.parse(JSON.stringify(summarize(ds)))); ST.sent.set(pid, js);
      }
      for (const pid of [...ST.sent.keys()]) if (!G.has(pid)) { await ST.db.doc('plays/' + ST.uid + '/hands/' + safeId(pid)).delete(); ST.sent.delete(pid); }   // 되돌리기로 판의 결정이 모두 지워진 경우
      // 설정·진도 문서에 '지금까지의 행동 정리'(coach.js 지표 요약)도 같이 둔다: Claude가 문서 하나로 최근 상태를 읽는다
      const p = prefsNow(), pj = JSON.stringify([p, ST.behavior]);
      if (pj !== ST.prefSent) { await ST.db.doc('plays/' + ST.uid).set(JSON.parse(JSON.stringify({ prefs: p, prefsAt: +(lsGet('pkPrefsAt') || 0), behavior: ST.behavior || null, updatedAt: new Date().toISOString() }))); ST.prefSent = pj; }
      ST.savedAt = Date.now(); ST.pending = false; ST.tries = 0; ST.err = '';
      ST.mode = 'synced'; emit();
    } catch (e) {
      ST.err = (e && e.code) || 'unavailable';
      if (ST.err === 'quota_exceeded') { ST.mode = 'full'; emit(); }
      else if (ST.err === 'revoked' || ST.err === 'not_granted' || ST.err === 'invalid_argument') { ST.mode = 'local'; ST.db = null; emit(); }
      // 네트워크가 잠깐 끊긴 경우: 2초, 4초, 8초… 최대 30초 간격으로 다시 올린다(로컬에는 이미 저장돼 있다)
      else { ST.tries++; ST.mode = 'retry'; emit(); ST.again = false; clearTimeout(ST.timer); ST.timer = setTimeout(flush, Math.min(30000, 1000 * 2 ** ST.tries)); }
    } finally {
      ST.busy = false;
      if (ST.again) { ST.again = false; schedule(); }
    }
  }
  // 실시간 저장(2026-12-10 사용자 "실시간 내 행동이 저장돼야 해"): 결정 하나마다 0.3초 안에 계정에 올린다(전에는 1.5초 묶음)
  function schedule(ms) { clearTimeout(ST.timer); if (ST.db && ST.mode !== 'local') { ST.pending = true; if (ST.mode === 'synced') emit(); } ST.timer = setTimeout(flush, ms == null ? 300 : ms); }

  function sync(onMerged) {
    if (onMerged) ST.onMerged = onMerged;
    if (!ST.db || !ST.uid) return Promise.resolve();
    return ST.syncing || (ST.syncing = syncOnce().finally(() => { ST.syncing = null; }));
  }
  async function syncOnce() {
    try {
      if (ST.base) await flush();   // 두 번째부터는 이 기기의 새 판과 되돌린 판(삭제)을 먼저 올린다
      const [docs, me] = await Promise.all([pullAll(), ST.db.doc('plays/' + ST.uid).get()]);
      if (me.exists) { const d = me.data() || {}; mergePrefs(d.prefs || {}, +d.prefsAt || Date.parse(d.updatedAt || '') || 0); }
      const before = window.TRAINER_LOG.length; mergeLog(docs);
      ST.base = true; ST.tries = 0; ST.err = ''; readMail();
      ST.mode = 'synced'; emit();
      if (ST.onMerged) ST.onMerged(window.TRAINER_LOG.length !== before);
      schedule();
    } catch (e) {
      ST.err = (e && e.code) || 'unavailable';
      if (ST.err === 'revoked' || ST.err === 'not_granted' || ST.err === 'invalid_argument') { ST.mode = 'local'; ST.db = null; emit(); return; }
      ST.tries++; ST.mode = 'retry'; emit(); clearTimeout(ST.timer); ST.timer = setTimeout(flush, Math.min(30000, 1000 * 2 ** ST.tries));
    }
  }

  // Claude의 편지함: plays/<uid>/mail/latest = { at, text, next, basis, plays } — Claude(소유자)가 기록을 분석해 써 둔 조언.
  //   홈의 조언 카드 맨 앞에 나온다. 되도록 실시간 구독(onSnapshot), 안 되면 동기화 때마다 읽는다.
  async function readMail() {
    if (!ST.db || !ST.uid) return;
    try { const d = await ST.db.doc('plays/' + ST.uid + '/mail/latest').get(); setMail(d && d.exists ? d.data() : null); } catch (e) {}
  }
  function setMail(m) { const js = JSON.stringify(m || null); if (js === JSON.stringify(ST.mail || null)) return; ST.mail = m || null; emitMail(); }
  function watchMail() {
    try { const ref = ST.db.doc('plays/' + ST.uid + '/mail/latest'); if (typeof ref.onSnapshot === 'function') ref.onSnapshot(d => setMail(d && d.exists ? d.data() : null), () => {}); } catch (e) {}
  }

  async function init(onMerged) {
    tagPlays(window.TRAINER_LOG);
    // 공유판(build-artifact.py --guest): 로그인 없이 누구나 열도록 계정 저장(db·user)을 아예 부르지 않고 이 브라우저에만 저장한다.
    if (window.TRAINER_GUEST) { ST.mode = 'local'; emit(); return; }
    // 아티팩트 안에서만 window.claude가 있다. 늦게 붙는 경우를 위해 3초까지 기다린다. 파일로 열면 이 기기에만 저장한다.
    for (let i = 0; i < 15 && !(window.claude && typeof window.claude.use === 'function'); i++) await new Promise(r => setTimeout(r, 200));
    if (!window.claude || typeof window.claude.use !== 'function') { ST.mode = 'local'; emit(); return; }
    ST.mode = 'connecting'; emit();
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const uid = db && user ? await user.id() : null;
      if (!db || !uid) { ST.mode = 'local'; emit(); return; }
      ST.db = db; ST.uid = safeId(uid);
      await sync(onMerged); watchMail();
      // 다른 기기에서 친 뒤 이 탭으로 돌아오면 다시 합친다
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(onMerged); else flush(); });
      window.addEventListener('pagehide', () => flush());
      window.addEventListener('online', () => schedule(0));
    } catch (e) { ST.mode = 'local'; emit(); }
  }
  function touchPrefs() {   // 값이 실제로 바뀐 때만 시각을 찍는다(페이지를 여는 것만으로 '최근'이 되지 않게)
    const sig = JSON.stringify(prefsNow()), old = lsGet('pkPrefsSig');
    if (sig !== (old == null ? '{}' : old)) { lsSet('pkPrefsSig', sig); if (old != null || !lsGet('pkPrefsAt')) lsSet('pkPrefsAt', String(Date.now())); }
    schedule();
  }

  function setBehavior(b) { ST.behavior = b; }
  window.PlayStore = { init, dirty: () => schedule(), touchPrefs, newPlayId, tagPlays, groups, summarize, mode: () => ST.mode, onMode: f => ST.listeners.push(f),
    savedAt: () => ST.savedAt, pending: () => ST.pending, setBehavior, mail: () => ST.mail, onMail: f => ST.mailFns.push(f) };
})();
