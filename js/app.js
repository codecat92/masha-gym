/* Masha Fit: single page app (hash routes), no build step. */
(function () {
  const { t, L, setLang, getLang } = window.I18N;
  const $app = document.getElementById('app');
  const $nav = document.getElementById('nav');
  const $rest = document.getElementById('rest');
  const $overlay = document.getElementById('overlay');
  const $langs = document.getElementById('langs');
  const $tg = document.getElementById('tg');

  const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
  const XP_SET = 10, XP_SESSION = 50;
  const LEVELS = [0, 80, 200, 350, 520, 700, 900, 1150, 1450, 1800, 2200, 2700, 3300, 4000, 4800, 5700];

  let content = null;
  let state = { sessions: {}, weighIns: [], startWeight: null, updated: 0 };

  /* ---------- helpers ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const locale = () => (getLang() === 'uk' ? 'uk-UA' : 'en-GB');
  const fmtDate = (iso) => {
    const d = new Date(iso + (iso.length <= 10 ? 'T00:00:00' : ''));
    return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
  };
  const todayISO = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
  const fmtKg = (n) => (Math.round(n * 100) / 100).toString().replace('.', getLang() === 'uk' ? ',' : '.');
  const getEx = (id) => content.exercises.find((e) => e.id === id);
  const sessions = () => content.program.sessions;
  const sess = (id) => (state.sessions[id] = state.sessions[id] || { checks: {}, kg: {}, alt: {} });

  function unitLabel(u) { return u === 'min' ? t('min') : u === 'sec' ? t('sec') : t('reps'); }
  function setsLabel(item) {
    if (+item.sets === 1) return item.reps + ' ' + unitLabel(item.unit);
    return item.sets + ' × ' + item.reps + ' ' + unitLabel(item.unit);
  }
  function estMinutes(s) {
    let m = 0;
    s.items.forEach((it) => {
      const reps = parseFloat(it.reps) || 10;
      if (it.unit === 'min') m += reps * it.sets;
      else if (it.unit === 'sec') m += (it.sets * (reps + (it.rest || 0) + 15)) / 60;
      else m += (it.sets * (50 + (it.rest || 0))) / 60 + 0.5;
    });
    return Math.max(5, Math.round(m / 5) * 5);
  }
  const countChecks = (id) => Object.keys(sess(id).checks).filter((k) => sess(id).checks[k]).length;
  const totalSets = (s) => s.items.reduce((a, it) => a + (+it.sets || 0), 0);

  /* ---------- phases ---------- */
  const phaseOf = (s) => +s.phase || 1;
  const phaseInfo = (n) => ((content.program.phases || []).find((p) => +p.id === +n)) || null;
  const phaseSessions = (n) => sessions().filter((s) => phaseOf(s) === +n);
  const isDone = (s) => !!(state.sessions[s.id] && state.sessions[s.id].done);
  const phaseDone = (n) => { const a = phaseSessions(n); return a.length > 0 && a.every(isDone); };
  const phaseNums = () => [...new Set(sessions().map(phaseOf))].sort((a, b) => a - b);
  function curPhase() {
    const ns = nextSession();
    if (ns) return phaseOf(ns);
    const all = phaseNums();
    return all.length ? all[all.length - 1] : 1;
  }

  /* ---------- weights: history, last time, records ---------- */
  const effEx = (sid, idx) => {
    const sd = sessions().find((x) => x.id === sid);
    const st = state.sessions[sid];
    return (st && st.alt && st.alt[idx]) || (sd && sd.items[idx] && sd.items[idx].ex);
  };
  // chronological list of {sid, n, kg} for one exercise (trainer history first, then what Masha typed)
  function kgLog(exId) {
    const out = [];
    sessions().forEach((sd, n) => {
      const h = content.history && content.history[sd.id];
      let kg = h && h[exId] != null ? num(h[exId]) : null;
      if (kg == null) {
        const st = state.sessions[sd.id];
        if (st && st.kg) {
          sd.items.forEach((it, i) => {
            if (kg == null && st.kg[i] && effEx(sd.id, i) === exId) kg = num(st.kg[i]);
          });
        }
      }
      if (kg != null && kg > 0) out.push({ sid: sd.id, n: n + 1, kg });
    });
    return out;
  }
  const bestOther = (exId, sid) => kgLog(exId).filter((e) => e.sid !== sid).reduce((m, e) => Math.max(m, e.kg), 0);
  function lastBefore(exId, sid) {
    const idx = sessions().findIndex((x) => x.id === sid);
    const prev = kgLog(exId).filter((e) => e.n - 1 < idx);
    return prev.length ? prev[prev.length - 1].kg : null;
  }
  function recordCount() {
    let c = 0;
    const ids = new Set();
    sessions().forEach((sd) => sd.items.forEach((it, i) => { ids.add(effEx(sd.id, i)); ids.add(it.ex); }));
    ids.forEach((id) => {
      let best = 0;
      kgLog(id).forEach((e) => { if (best > 0 && e.kg > best) c++; best = Math.max(best, e.kg); });
    });
    return c;
  }

  // Effective weight used on an item: what Masha typed, else the trainer's history.
  function effKg(sid, i) {
    const exId = effEx(sid, i);
    const h = content.history && content.history[sid];
    let kg = h && h[exId] != null ? num(h[exId]) : null;
    const st = state.sessions[sid];
    if (kg == null && st && st.kg && st.kg[i]) kg = num(st.kg[i]);
    return kg;
  }
  function sessionTonnage(sd) {
    let v = 0;
    sd.items.forEach((it, i) => {
      const kg = effKg(sd.id, i), reps = parseFloat(it.reps);
      if (kg && it.unit === 'reps' && reps) v += kg * reps * (+it.sets || 1);
    });
    return Math.round(v);
  }
  function totalTonnage() {
    let v = 0;
    sessions().forEach((s) => { if (isDone(s)) v += sessionTonnage(s); });
    return v;
  }
  const fmtBig = (n) => {
    if (n >= 1000) return (Math.round(n / 100) / 10).toString().replace('.', getLang() === 'uk' ? ',' : '.') + 'k';
    return String(n);
  };

  function totals() {
    let xp = 0, sets = 0, done = 0, perfect = false;
    sessions().forEach((s) => {
      const st = state.sessions[s.id];
      if (!st) return;
      const c = Object.keys(st.checks).filter((k) => st.checks[k]).length;
      sets += c; xp += c * XP_SET;
      if (st.done) { done++; xp += XP_SESSION; if (c >= totalSets(s)) perfect = true; }
    });
    const phasesDone = phaseNums().filter(phaseDone).length;
    const p2done = sessions().some((x) => phaseOf(x) === 2 && isDone(x));
    const p3done = sessions().some((x) => phaseOf(x) === 3 && isDone(x));
    return { xp, sets, done, perfect, phasesDone, p2done, p3done, all: phasesDone > 0 };
  }
  function levelInfo(xp) {
    let lv = 0;
    LEVELS.forEach((v, i) => { if (xp >= v) lv = i; });
    const next = LEVELS[lv + 1];
    return { lv, next, pct: next ? Math.round(((xp - LEVELS[lv]) / (next - LEVELS[lv])) * 100) : 100 };
  }
  function badgeList() {
    const T = totals();
    return [
      { k: 'first', e: '🌱', on: T.done >= 1 },
      { k: 'week1', e: '🌸', on: T.done >= 2 },
      { k: 'sets', e: '⭐', on: T.sets >= 20 },
      { k: 'perfect', e: '💎', on: T.perfect },
      { k: 'weigh', e: '📈', on: state.weighIns.length > 0 },
      { k: 'pr', e: '🏅', on: recordCount() > 0 },
      { k: 'sets100', e: '💯', on: T.sets >= 100 },
      { k: 'sets200', e: '🌟', on: T.sets >= 200 },
      { k: 'pr5', e: '🎯', on: recordCount() >= 5 },
      { k: 'phase2', e: '🚀', on: T.p2done },
      { k: 'phase3', e: '🔥', on: T.p3done },
      { k: 'all', e: '👑', on: T.all },
    ];
  }
  function nextSession() {
    return sessions().find((s) => !(state.sessions[s.id] && state.sessions[s.id].done)) || null;
  }
  const startWeight = () => (state.startWeight != null ? state.startWeight : content.profile.startWeightKg);
  function allWeights() {
    const arr = [];
    const sw = startWeight();
    if (sw) arr.push({ d: content.profile.startDate || todayISO(), kg: sw, start: true });
    [...state.weighIns].sort((a, b) => a.d.localeCompare(b.d)).forEach((w) => arr.push(w));
    return arr;
  }

  /* ---------- storage + sync ---------- */
  function loadLocal() {
    try {
      const raw = localStorage.getItem('mg_progress');
      if (raw) state = Object.assign(state, JSON.parse(raw));
    } catch (e) {}
  }
  let syncTimer = 0;
  function save() {
    state.updated = Date.now();
    try { localStorage.setItem('mg_progress', JSON.stringify(state)); } catch (e) {}
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      fetch('api/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) }).catch(() => {});
    }, 900);
  }
  function pullRemote() {
    return fetch('api/progress')
      .then((r) => (r.ok ? r.json() : null))
      .then((remote) => {
        if (remote && remote.updated && remote.updated > (state.updated || 0)) {
          state = Object.assign({ sessions: {}, weighIns: [], startWeight: null }, remote);
          try { localStorage.setItem('mg_progress', JSON.stringify(state)); } catch (e) {}
          return true;
        }
        return false;
      })
      .catch(() => false);
  }

  /* ---------- video ---------- */
  function parseVideo(v) {
    v = (v || '').trim();
    if (!v) return null;
    const m = v.match(/src=["']([^"']+)["']/);
    if (m) v = m[1];
    const yt = v.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
    if (yt) return { src: 'https://www.youtube-nocookie.com/embed/' + yt[1] + '?rel=0&autoplay=1', thumb: 'https://i.ytimg.com/vi/' + yt[1] + '/hqdefault.jpg' };
    if (/^https:\/\//.test(v)) return { src: v, thumb: '' };
    return null;
  }

  /* ---------- views ---------- */
  function stampRow() {
    const cp = curPhase();
    return '<div class="stamps">' + phaseSessions(cp).map((s, i) => {
      const d = state.sessions[s.id] && state.sessions[s.id].done;
      return `<a href="#/session/${esc(s.id)}" class="stamp${d ? ' on' : ''}" aria-label="${esc(L(s.title))}">${HEART}<span>${i + 1}</span></a>`;
    }).join('') + '</div>';
  }

  function viewHome() {
    const p = content.profile, T = totals(), lvl = levelInfo(T.xp), ns = nextSession();
    const days = p.startDate ? Math.round((new Date(p.startDate + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000) : 0;
    let chip = '';
    if (days > 0) chip = `<p class="chip chip-hot">${t('starts_on', { date: fmtDate(p.startDate) })} · ${t('days_left', { n: days })}</p>`;
    else if (days === 0 && T.done === 0 && !T.sets) chip = `<p class="chip chip-hot">${t('start_today')}</p>`;
    const cp = curPhase(), cpi = phaseInfo(cp), cps = phaseSessions(cp);
    const cpDone = cps.filter(isDone).length;
    const welcomeTxt = (cpi && cpi.welcome && L(cpi.welcome)) || L(content.welcome);
    const nextCard = ns
      ? (() => {
          const started = countChecks(ns.id) > 0;
          return `<section class="card next">
            <div class="next-top">
              <span class="kicker">${t('next_workout')}</span>
              <span class="next-week">${t('week_n', { n: ns.week })}</span>
            </div>
            <h3>${esc(L(ns.title))}</h3>
            <p class="next-focus">${esc(L(ns.focus))}</p>
            <p class="meta"><span class="chip">${t('approx_time', { n: estMinutes(ns) })}</span><span class="chip">${t('exercises_n', { n: ns.items.length })}</span></p>
            <a class="btn big" href="#/session/${esc(ns.id)}">${started ? t('btn_continue') : t('btn_start')}</a>
          </section>`;
        })()
      : `<section class="card next done"><h2>${t('all_done')}</h2><p class="crown">👑</p></section>`;
    const sw = startWeight(), ws = allWeights(), last = ws[ws.length - 1];
    const badges = badgeList();
    const bOn = badges.filter((b) => b.on).length;
    const tonnage = totalTonnage(), recs = recordCount();
    return `
      <section class="hero">
        <div class="hero-head">
          <div class="hero-txt">
            <span class="kicker">${cpi ? esc(L(cpi.title)) : t('your_plan')}</span>
            <h1>${t('hello', { name: esc(p.name) })}</h1>
            ${chip}
          </div>
          <div class="hero-fig"><div class="fig-box" data-anim="squat"></div></div>
        </div>
        <p class="welcome">${esc(welcomeTxt)}</p>
      </section>

      <section class="stats">
        <div class="stat"><b>${T.done}</b><small>${t('stat_workouts')}</small></div>
        <div class="stat"><b>${fmtBig(tonnage)}<i>${t('kg')}</i></b><small>${t('stat_lifted')}</small></div>
        <div class="stat"><b>${recs}</b><small>${t('stat_records')}</small></div>
        <div class="stat"><b>${lvl.lv + 1}</b><small>${t('stat_level')}</small></div>
      </section>

      ${nextCard}

      <section class="card jour">
        <div class="card-top">
          <h2>${t('journey_h')}</h2>
          <span class="tag-pill">${esc(t('levels')[lvl.lv])}</span>
        </div>
        <div class="lvl-row"><strong>${t('level_n', { n: lvl.lv + 1 })}</strong><span class="xp">${t('xp_n', { n: T.xp })}</span></div>
        <div class="bar"><i style="width:${lvl.pct}%"></i></div>
        <p class="muted small">${lvl.next ? t('xp_to_next', { n: lvl.next - T.xp }) : t('max_level')}</p>
        <div class="phase-mini">
          <div class="phase-mini-top"><span>${t('workouts_done', { done: cpDone, total: cps.length })}</span></div>
          ${stampRow()}
        </div>
      </section>

      <section class="card">
        <div class="card-top">
          <h2>${t('badges')}</h2>
          <span class="tag-pill">${esc(t('badges_earned', { n: bOn, total: badges.length }))}</span>
        </div>
        <div class="badges">${badges.map((b) => `<div class="badge${b.on ? ' on' : ''}"><div class="b-ic">${b.on ? b.e : '🔒'}</div><strong>${t('badge_' + b.k)}</strong><small>${t('badge_' + b.k + '_d')}</small></div>`).join('')}</div>
      </section>

      <section class="card body-mini">
        <div class="card-top">
          <h2>${t('body_t')}</h2>
          <a class="link" href="#/progress">${t('add_w')} ›</a>
        </div>
        <div class="trio">
          <div><small>${t('height')}</small><b>${p.heightCm} ${t('cm')}</b></div>
          <div><small>${t('start_w')}</small><b>${sw ? fmtKg(sw) + ' ' + t('kg') : '—'}</b></div>
          <div><small>${t('now_w')}</small><b>${last ? fmtKg(last.kg) + ' ' + t('kg') : '—'}</b></div>
        </div>
      </section>
      ${p.gymUrl ? `<p class="gym center"><a href="${esc(p.gymUrl)}" target="_blank" rel="noopener">📍 ${esc(p.gymName || t('gym_t'))} · ${t('open_site')}</a></p>` : ''}
    `;
  }

  function viewPlan() {
    const multi = phaseNums().length > 1;
    return `<h1 class="page-t">${esc(multi ? t('nav_plan') : L(content.program.title))}</h1>` + phaseNums().map((pn) => {
      const info = phaseInfo(pn);
      const weeks = {};
      phaseSessions(pn).forEach((s) => (weeks[s.week] = weeks[s.week] || []).push(s));
      const head = multi || info ? `<h2 class="ph${phaseDone(pn) ? ' ph-done' : ''}">${info ? esc(L(info.title)) : t('phase_n', { n: pn })}${phaseDone(pn) ? ' ✓' : ''}</h2>` : '';
      return head + Object.keys(weeks).map((w) => {
        const wkSess = weeks[w];
        const wkDone = wkSess.length > 0 && wkSess.every((s) => state.sessions[s.id] && state.sessions[s.id].done);
        return `<details class="wkbox${wkDone ? ' wk-done' : ''}"${wkDone ? '' : ' open'}>
          <summary class="wk">${t('week_n', { n: w })}${wkDone ? ' ✓' : ''}<span class="wk-n">${wkSess.filter((s) => state.sessions[s.id] && state.sessions[s.id].done).length}/${wkSess.length}</span></summary>
          <div class="wk-list">${wkSess.map((s) => {
            const st = state.sessions[s.id], d = st && st.done, c = countChecks(s.id);
            const idx = sessions().indexOf(s) + 1;
            return `<a class="card row${d ? ' is-done' : ''}" href="#/session/${esc(s.id)}">
              <span class="stamp big${d ? ' on' : ''}">${HEART}<span>${idx}</span></span>
              <span class="row-txt"><strong>${esc(L(s.title))}</strong>
              <small>${t('approx_time', { n: estMinutes(s) })} · ${t('exercises_n', { n: s.items.length })}${!d && c ? ' · ' + t('sets_done', { done: c, total: totalSets(s) }) : ''}</small></span>
              ${d ? `<span class="chip chip-ok">${t('done_badge')}</span>` : '<span class="chev">›</span>'}
            </a>`;
          }).join('')}</div>
        </details>`;
      }).join('');
    }).join('');
  }

  function askLink(ex) {
    const p = (content && content.profile) || {};
    const href = TG.url(p.telegram, t('ask_prefill', { name: L(ex.name) }));
    if (!href) return '';
    const label = L(p.askBtn) || t('ask_btn');
    return `<a class="ask" href="${esc(href)}" target="_blank" rel="noopener"><span class="ask-ic">✈️</span><span>${esc(label)}</span></a>`;
  }

  function exCard(s, item, idx, open) {
    const st = sess(s.id);
    const altId = st.alt[idx];
    const base = getEx(item.ex);
    const ex = (altId && getEx(altId)) || base;
    if (!ex) return '';
    const sets = +item.sets || 1;
    let doneN = 0;
    for (let j = 0; j < sets; j++) if (st.checks[idx + ':' + j]) doneN++;
    const alts = (base.alternatives || []).map(getEx).filter(Boolean);
    const vid = parseVideo(ex.video);
    const steps = L(ex.steps) || [];
    const tips = L(ex.tips) || [];
    const note = L(item.note);
    const kg = st.kg[idx] || '';
    const isWarm = item.unit === 'min';
    const exKey = ex.id;
    const lastKg = isWarm ? null : lastBefore(exKey, s.id);
    const bestKg = isWarm ? 0 : bestOther(exKey, s.id);
    const kgHint = lastKg ? `<p class="kghint"><span class="chip chip-lilac">${t('last_kg', { kg: fmtKg(lastKg) })}</span>${bestKg > lastKg ? `<span class="chip">${t('best_kg', { kg: fmtKg(bestKg) })}</span>` : ''}<small>${t('beat_it')}</small></p>` : '';
    return `<details class="ex card${doneN === sets ? ' complete' : ''}" data-idx="${idx}" data-s="${esc(s.id)}" ${open ? 'open' : ''}>
      <summary>
        <span class="ex-n">${doneN === sets ? HEART : idx + 1}</span>
        <span class="ex-t"><strong>${esc(L(ex.name))}</strong>
          <small>${setsLabel(item)}${altId ? ' · ' + t('instead_note') : ''}</small></span>
        <span class="chev">›</span>
      </summary>
      <div class="ex-body">
        <div class="anim-wrap"><div class="fig-box" data-anim="${esc(ex.anim)}"></div></div>
        <div class="facts">
          <p><span class="chip">${t('muscles')}: ${esc(L(ex.muscles))}</span></p>
          <p><span class="chip chip-lilac">${t('equipment')}: ${esc(L(ex.equipment))}</span></p>
        </div>
        ${altId ? `<p class="swapped">${t('instead_of', { name: esc(L(base.name)) })}</p>` : ''}
        ${note ? `<p class="note">💬 ${esc(note)}</p>` : ''}
        <h4>${t('how_to')}</h4>
        <ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
        <h4>${t('benefits')}</h4>
        <p>${esc(L(ex.benefits))}</p>
        ${tips.length ? `<h4>${t('tips')}</h4><ul class="tips">${tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${vid ? `<h4>${t('watch')}</h4><div class="video"><button class="vbtn" data-action="play-video" data-src="${esc(vid.src)}" style="${vid.thumb ? `background-image:url('${esc(vid.thumb)}')` : ''}" aria-label="${t('play_video')}"><span class="play">▶</span></button></div>` : ''}
        ${askLink(ex)}
        ${alts.length || altId ? `<div class="alt">
          <h4>${t('no_machine')}</h4>
          ${alts.map((a) => `<button class="btn ghost" data-action="alt" data-s="${esc(s.id)}" data-i="${idx}" data-alt="${esc(a.id)}">${t('use_instead', { name: esc(L(a.name)) })}</button>`).join('')}
          ${altId ? `<button class="btn ghost" data-action="alt" data-s="${esc(s.id)}" data-i="${idx}" data-alt="">${t('back_original')}</button>` : ''}
        </div>` : ''}
        <div class="sets">
          ${Array.from({ length: sets }, (_, j) => {
            const on = !!st.checks[idx + ':' + j];
            return `<button class="setbtn${on ? ' on' : ''}" data-action="set" data-s="${esc(s.id)}" data-i="${idx}" data-j="${j}" data-rest="${item.rest || 0}" aria-pressed="${on}">${HEART}<span>${sets === 1 ? setsLabel(item) : t('set_n', { n: j + 1 })}</span></button>`;
          }).join('')}
        </div>
        ${isWarm ? '' : `${kgHint}<label class="kg"><span>${t('weight_ph')}</span><input inputmode="decimal" data-action="kg" data-s="${esc(s.id)}" data-i="${idx}" data-ex="${esc(exKey)}" value="${esc(kg)}" placeholder="${lastKg ? esc(fmtKg(lastKg)) : '—'}"></label>`}
      </div>
    </details>`;
  }

  function viewSession(id) {
    const s = sessions().find((x) => x.id === id);
    if (!s) return `<p class="center">${t('not_found')}</p>`;
    const st = sess(id), c = countChecks(id), tot = totalSets(s);
    const firstOpen = s.items.findIndex((it, i) => {
      for (let j = 0; j < it.sets; j++) if (!st.checks[i + ':' + j]) return true;
      return false;
    });
    return `
      <a href="#/plan" class="back">‹ ${t('nav_plan')}</a>
      <h1 class="page-t">${esc(L(s.title))}</h1>
      <p class="muted">${esc(L(s.focus))}</p>
      <p class="meta"><span class="chip">${t('week_n', { n: s.week })}</span><span class="chip">${t('approx_time', { n: estMinutes(s) })}</span>${phaseInfo(phaseOf(s)) ? `<span class="chip chip-lilac">${t('phase_n', { n: phaseOf(s) })}</span>` : ''}</p>
      <div class="sbar card"><div class="bar"><i id="sbar" style="width:${tot ? (c / tot) * 100 : 0}%"></i></div><small id="stext">${t('sets_done', { done: c, total: tot })} · ${t('finish_hint')}</small></div>
      <div id="exs">${s.items.map((it, i) => exCard(s, it, i, st.done ? false : i === firstOpen)).join('')}</div>
      <p class="safety">🩷 ${t('safety')}</p>
      <button class="btn big" data-action="finish" data-s="${esc(s.id)}">${t('finish')}</button>
      <p class="center small muted">${st.done ? '✓ ' + t('done_badge') : ''}</p>
    `;
  }

  function viewProgress() {
    const p = content.profile, ws = allWeights();
    const first = ws[0], last = ws[ws.length - 1];
    const delta = first && last ? last.kg - first.kg : null;
    const T = totals();
    const hist = sessions().filter((s) => state.sessions[s.id] && state.sessions[s.id].done);
    return `
      <h1 class="page-t">${t('nav_progress')}</h1>
      <section class="card">
        <h2>${t('body_t')}</h2>
        <div class="trio">
          <div><small>${t('height')}</small><b>${p.heightCm} ${t('cm')}</b></div>
          <div><small>${t('start_w')}</small><b>${first ? fmtKg(first.kg) + ' ' + t('kg') : '—'}</b></div>
          <div><small>${t('now_w')}</small><b>${last ? fmtKg(last.kg) + ' ' + t('kg') : '—'}</b></div>
        </div>
        ${delta !== null && ws.length > 1 ? `<p class="center delta">${t('change_w')}: <b>${delta > 0 ? '+' : ''}${fmtKg(delta)} ${t('kg')}</b></p>` : ''}
        ${chart(ws)}
        <form class="wform" data-action="addw">
          <label><span>${t('date')}</span><input type="date" name="d" value="${todayISO()}" required></label>
          <label><span>${t('kg')}</span><input name="kg" inputmode="decimal" placeholder="60" required></label>
          <button class="btn">${t('save')}</button>
        </form>
        <p class="muted small center">${t('body_note')}</p>
        <button class="link" data-action="startw">${t('edit_start')}</button>
      </section>
      <section class="card">
        <div class="lvl-row"><strong>${t('level_n', { n: levelInfo(T.xp).lv + 1 })} · ${esc(t('levels')[levelInfo(T.xp).lv])}</strong><span class="xp">${t('xp_n', { n: T.xp })}</span></div>
        <div class="bar"><i style="width:${levelInfo(T.xp).pct}%"></i></div>
      </section>
      <section class="card">
        <h2>${t('badges')}</h2>
        <div class="badges">${badgeList().map((b) => `<div class="badge${b.on ? ' on' : ''}"><div class="b-ic">${b.on ? b.e : '🔒'}</div><strong>${t('badge_' + b.k)}</strong><small>${t('badge_' + b.k + '_d')}</small></div>`).join('')}</div>
      </section>
      ${journey()}
      <section class="card">
        <h2>${t('history')}</h2>
        ${hist.length ? hist.map((s) => `<p class="hist"><span>${HEART}</span>${esc(L(s.title))}<small>${state.sessions[s.id].doneAt ? fmtDate(state.sessions[s.id].doneAt.slice(0, 10)) : ''}</small></p>`).join('') : `<p class="muted">${t('no_history')}</p>`}
      </section>`;
  }

  function journey() {
    const seen = [];
    sessions().forEach((sd) => sd.items.forEach((it, i) => { [it.ex, effEx(sd.id, i)].forEach((id) => { if (id && !seen.includes(id)) seen.push(id); }); }));
    const rows = seen.map((id) => ({ id, log: kgLog(id) })).filter((r) => r.log.length > 0 && r.id !== 'warmup-walk');
    if (!rows.length) return `<section class="card"><h2>${t('journey_t')}</h2><p class="muted">${t('journey_empty')}</p></section>`;
    return `<section class="card journey"><h2>${t('journey_t')}</h2><p class="muted small">${t('journey_note')}</p>` + rows.map((r) => {
      const ex = getEx(r.id), max = Math.max(...r.log.map((e) => e.kg));
      let best = 0;
      const bars = r.log.map((e, i) => {
        const isPr = best > 0 && e.kg > best; best = Math.max(best, e.kg);
        const last = i === r.log.length - 1;
        return `<div class="jb${last ? ' last' : ''}"><span class="jv">${isPr ? '🏅' : ''}${fmtKg(e.kg)}</span><i style="height:${Math.max(8, Math.round((e.kg / max) * 56))}px"></i><span class="jw">${t('workouts_short', { n: e.n })}</span></div>`;
      }).join('');
      return `<div class="jrow"><strong>${esc(ex ? L(ex.name) : r.id)}</strong><div class="jbars">${bars}</div></div>`;
    }).join('') + '</section>';
  }

  function chart(ws) {
    if (ws.length < 1) return `<p class="muted center">${t('no_weighins')}</p>`;
    const W = 300, H = 110, pad = 18;
    const kgs = ws.map((w) => w.kg);
    let lo = Math.min(...kgs) - 1, hi = Math.max(...kgs) + 1;
    const x = (i) => (ws.length === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (ws.length - 1));
    const y = (v) => H - pad - ((v - lo) / (hi - lo)) * (H - pad * 2);
    const pts = ws.map((w, i) => [x(i), y(w.kg)]);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="weight chart">
      <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" class="ax"/>
      ${pts.length > 1 ? `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" class="ln"/>` : ''}
      ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="5" class="dt${ws[i].start ? ' st' : ''}"/><text x="${p[0]}" y="${p[1] - 9}" text-anchor="middle" class="lb">${fmtKg(ws[i].kg)}</text>`).join('')}
    </svg>`;
  }

  /* ---------- rendering ---------- */
  let routeKey = '';
  function route() {
    if (!content) return;
    const h = location.hash.replace(/^#\/?/, '') || '';
    const [page, arg] = h.split('/');
    let html, tab;
    if (page === 'plan') { html = viewPlan(); tab = 'plan'; }
    else if (page === 'progress') { html = viewProgress(); tab = 'progress'; }
    else if (page === 'session') { html = viewSession(arg); tab = 'plan'; }
    else { html = viewHome(); tab = 'home'; }
    $app.innerHTML = html;
    $nav.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
    mountAnims();
    if (page === 'session') {
      const openDet = $app.querySelector('details.ex[open]');
      if (openDet) setTimeout(() => lastWeightTip(openDet), 450);
    }
    const key = page + '/' + arg;
    if (key !== routeKey) window.scrollTo(0, 0);
    routeKey = key;
  }
  function mountAnims(root) {
    (root || $app).querySelectorAll('.fig-box').forEach((b) => window.Anim.mount(b, b.dataset.anim));
  }
  function renderChrome() {
    $nav.innerHTML = [['home', '#/', t('nav_home'), '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'],
      ['plan', '#/plan', t('nav_plan'), '<path d="M5 4h14a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm3 5h8M8 13h8M8 17h5"/>'],
      ['progress', '#/progress', t('nav_progress'), '<path d="M4 20V10m6 10V4m6 16v-7m4 7H2"/>']]
      .map(([k, href, label, d]) => `<a href="${href}" data-tab="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg><span>${label}</span></a>`).join('');
    $langs.innerHTML = ['uk', 'en'].map((l) => `<button data-lang="${l}" class="${getLang() === l ? 'on' : ''}" aria-pressed="${getLang() === l}">${l === 'uk' ? '🇺🇦 UA' : '🇬🇧 EN'}</button>`).join('');
    const tg = content && content.profile.telegram;
    if (tg) { $tg.hidden = false; $tg.href = TG.url(tg); $tg.textContent = '✈ ' + t('telegram_btn'); }
    else $tg.hidden = true;
  }

  /* ---------- rest timer ---------- */
  let restTimer = 0;
  function startRest(sec) {
    clearInterval(restTimer);
    if (!sec) { $rest.hidden = true; return; }
    let left = sec;
    const paint = () => {
      $rest.hidden = false;
      $rest.innerHTML = left > 0
        ? `<span class="rt-ic">⏱</span><span><small>${t('rest')}</small><b>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b></span><button data-action="skip-rest">${t('skip')}</button>`
        : `<span class="rt-ic">💖</span><b>${t('rest_done')}</b>`;
    };
    paint();
    restTimer = setInterval(() => {
      left--; paint();
      if (left < -2) { clearInterval(restTimer); $rest.hidden = true; }
    }, 1000);
  }

  /* ---------- feedback effects (banners, floating XP, levels, badges, records) ---------- */
  const LS_BADGES = 'mg_badges_seen', LS_LEVEL = 'mg_max_level';
  const NEW_BADGES = ['pr', 'sets100', 'phase2', 'phase3', 'sets200', 'pr5'];
  const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const banners = [];
  let bannerBusy = false;
  function banner(b) { banners.push(b); if (!bannerBusy) nextBanner(); }
  function nextBanner() {
    const b = banners.shift();
    if (!b) { bannerBusy = false; return; }
    bannerBusy = true;
    let el = document.getElementById('banner');
    if (!el) { el = document.createElement('div'); el.id = 'banner'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = 'banner ' + (b.kind || '');
    el.innerHTML = `<span class="bn-ic">${b.icon}</span><span class="bn-tx"><b>${esc(b.title)}</b>${b.msg ? `<small>${esc(b.msg)}</small>` : ''}</span>`;
    void el.offsetWidth;
    el.classList.add('show');
    if (b.burst) window.Confetti.burst({ mini: b.burst === 'mini', big: b.burst === 'big' });
    setTimeout(() => { el.classList.remove('show'); setTimeout(nextBanner, 280); }, b.ms || 2500);
  }
  function floatText(fromEl, text) {
    const r = fromEl.getBoundingClientRect();
    const f = document.createElement('div');
    f.className = 'floatxp'; f.textContent = text;
    f.style.left = r.left + r.width / 2 + 'px'; f.style.top = r.top + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 1100);
  }
  // Level-ups and new badges, detected by comparing with what was already shown on this device.
  function collectEvents() {
    const ev = { lvlUp: null, badges: [] };
    const lv = levelInfo(totals().xp).lv;
    const max = lsGet(LS_LEVEL);
    if (max != null && lv > max) ev.lvlUp = { n: lv + 1, name: t('levels')[lv] };
    if (max == null || lv > max) lsSet(LS_LEVEL, lv);
    const seen = lsGet(LS_BADGES) || [];
    badgeList().forEach((b) => { if (b.on && !seen.includes(b.k)) { ev.badges.push(b); seen.push(b.k); } });
    lsSet(LS_BADGES, seen);
    return ev;
  }
  function showEvents(ev) {
    if (ev.lvlUp) banner({ icon: '⭐', title: t('level_up_t'), msg: t('level_up_m', ev.lvlUp), kind: 'lvl', burst: 'big', ms: 3200 });
    ev.badges.forEach((b) => banner({ icon: b.e, title: t('badge_new'), msg: t('badge_' + b.k), kind: 'badge', burst: 'mini', ms: 2800 }));
  }
  function initFeedback() {
    // first run of this version: do not shout about what Masha already earned, except the new badges
    if (lsGet(LS_LEVEL) == null) lsSet(LS_LEVEL, levelInfo(totals().xp).lv);
    if (lsGet(LS_BADGES) == null) lsSet(LS_BADGES, badgeList().filter((b) => b.on && !NEW_BADGES.includes(b.k)).map((b) => b.k));
    showEvents(collectEvents());
  }
  // Gentle reminder of the weight she used last time on this move, shown when she opens an exercise.
  const tipShown = {};
  function lastWeightTip(det) {
    const sid = det.dataset.s, idx = det.dataset.idx;
    const sd = sessions().find((x) => x.id === sid);
    if (!sd || !sd.items[idx]) return;
    const it = sd.items[idx];
    if (it.unit === 'min') return;
    const key = sid + ':' + idx;
    if (tipShown[key]) return;
    const exId = effEx(sid, +idx);
    const lastKg = lastBefore(exId, sid);
    if (!lastKg) return;
    tipShown[key] = true;
    const ex = getEx(exId);
    banner({
      icon: '💖',
      title: t('last_time_t'),
      msg: t('last_time_m', { kg: fmtKg(lastKg) }) + (ex ? ' (' + L(ex.name) + ')' : ''),
      kind: 'tip', burst: 'mini', ms: 3200,
    });
  }
  function sessionRecords(sd) {
    const st = sess(sd.id), out = [];
    sd.items.forEach((it, i) => {
      const kg = num(st.kg[i] || '');
      if (!kg) return;
      const id = effEx(sd.id, i), old = bestOther(id, sd.id);
      if (old > 0 && kg > old) { const ex = getEx(id); out.push({ name: ex ? L(ex.name) : id, kg, old }); }
    });
    return out;
  }
  function sessionVolume(sd) {
    const st = sess(sd.id);
    let v = 0;
    sd.items.forEach((it, i) => {
      const kg = num(st.kg[i] || ''), reps = parseFloat(it.reps);
      if (kg && it.unit === 'reps' && reps) v += kg * reps * (+it.sets || 1);
    });
    return Math.round(v);
  }

  /* ---------- celebration ---------- */
  function celebrate(s, xpGain, all, x) {
    x = x || {};
    const msgs = t('celebrate_m');
    const msg = Array.isArray(msgs) ? msgs[Math.floor(Math.random() * msgs.length)] : msgs;
    const ns = nextSession();
    const pn = phaseOf(s);
    const stats = [];
    if (x.sets) stats.push(`<span class="chip">${t('sets_done', { done: x.sets[0], total: x.sets[1] })}</span>`);
    if (x.volume) stats.push(`<span class="chip chip-lilac">${t('volume_m', { n: x.volume })}</span>`);
    const recs = (x.records || []).map((r) => `<li>🏅 ${esc(t('new_record_m', { name: r.name, kg: fmtKg(r.kg), old: fmtKg(r.old) }))}</li>`).join('');
    const extra = (x.lvlUp ? `<p class="lvlup">⭐ ${t('level_up_t')} ${esc(t('level_up_m', x.lvlUp))}</p>` : '')
      + (recs ? `<ul class="recs">${recs}</ul>` : '')
      + ((x.badges || []).length ? `<p class="nb">${x.badges.map((b) => `<span title="${esc(t('badge_' + b.k))}">${b.e} ${esc(t('badge_' + b.k))}</span>`).join('')}</p>` : '');
    $overlay.hidden = false;
    $overlay.innerHTML = `<div class="modal ${all ? 'grand' : ''}" role="dialog" aria-modal="true">
      <div class="trophy">${all ? '👑' : '🏆'}</div>
      <h2>${all ? t('phase_done_t', { n: pn }) : t('celebrate_t')}</h2>
      <p>${all ? t('phase_done_m') : esc(msg)}</p>
      ${stats.length ? `<p class="mstats">${stats.join('')}</p>` : ''}
      <p class="xpgain">${t('xp_earned', { n: xpGain })}</p>
      ${extra}
      <div class="m-btns">
        ${ns ? `<a class="btn" href="#/session/${esc(ns.id)}" data-action="close-modal">${t('next_btn')}</a>` : ''}
        <a class="btn ghost" href="#/" data-action="close-modal">${t('home_btn')}</a>
      </div>
    </div>`;
    window.Confetti.burst({ big: all });
    if (all) setTimeout(() => window.Confetti.burst({ big: true }), 1600);
  }

  /* ---------- events ---------- */
  const prShown = {};
  document.addEventListener('click', (e) => {
    const lb = e.target.closest('[data-lang]');
    if (lb) { setLang(lb.dataset.lang); renderChrome(); const open = [...document.querySelectorAll('details[open]')].map((d) => d.dataset.idx); route(); open.forEach((i) => { const d = document.querySelector(`details[data-idx="${i}"]`); if (d) d.open = true; }); return; }
    const a = e.target.closest('[data-action]');
    if (!a) return;
    const act = a.dataset.action;
    if (act === 'set') {
      const s = sess(a.dataset.s), key = a.dataset.i + ':' + a.dataset.j;
      s.checks[key] = !s.checks[key];
      a.classList.toggle('on', !!s.checks[key]);
      a.setAttribute('aria-pressed', !!s.checks[key]);
      save();
      const sd = sessions().find((x) => x.id === a.dataset.s);
      const c = countChecks(sd.id), tot = totalSets(sd);
      if (s.checks[key]) {
        a.classList.remove('pop'); void a.offsetWidth; a.classList.add('pop'); startRest(c >= tot ? 0 : +a.dataset.rest);
        floatText(a, '+' + XP_SET + ' XP');
        const it0 = sd.items[+a.dataset.i];
        let n0 = 0; for (let j = 0; j < it0.sets; j++) if (s.checks[a.dataset.i + ':' + j]) n0++;
        const ev = collectEvents();
        showEvents(ev);
        const left = tot - c;
        if (left === 1) banner({ icon: '🏁', title: t('last_set'), kind: 'mini', ms: 1900 });
        else if (tot >= 6 && c === Math.ceil(tot / 2)) banner({ icon: '🔥', title: t('halfway'), kind: 'mini', ms: 1900 });
        else if (n0 === +it0.sets && !ev.lvlUp && !ev.badges.length) {
          const mm = t('move_done');
          banner({ icon: '💖', title: Array.isArray(mm) ? mm[Math.floor(Math.random() * mm.length)] : mm, kind: 'mini', burst: 'mini', ms: 1700 });
        }
      }
      const sb = document.getElementById('sbar'), stx = document.getElementById('stext');
      if (sb) sb.style.width = (tot ? (c / tot) * 100 : 0) + '%';
      if (stx) stx.textContent = t('sets_done', { done: c, total: tot }) + ' · ' + t('finish_hint');
      const det = a.closest('details'), it = sd.items[+a.dataset.i];
      let n = 0; for (let j = 0; j < it.sets; j++) if (s.checks[a.dataset.i + ':' + j]) n++;
      det.classList.toggle('complete', n === +it.sets);
      det.querySelector('.ex-n').innerHTML = n === +it.sets ? HEART : String(+a.dataset.i + 1);
    } else if (act === 'alt') {
      const s = sess(a.dataset.s), i = a.dataset.i;
      if (a.dataset.alt) s.alt[i] = a.dataset.alt; else delete s.alt[i];
      save();
      const sd = sessions().find((x) => x.id === a.dataset.s);
      const det = a.closest('details');
      const tmp = document.createElement('div');
      tmp.innerHTML = exCard(sd, sd.items[+i], +i, true);
      const fresh = tmp.firstElementChild;
      det.replaceWith(fresh);
      mountAnims(fresh);
    } else if (act === 'finish') {
      const sd = sessions().find((x) => x.id === a.dataset.s), st = sess(sd.id);
      const c = countChecks(sd.id);
      const already = st.done;
      const phaseWasDone = phaseDone(phaseOf(sd));
      st.done = true; st.doneAt = st.doneAt || new Date().toISOString();
      save();
      const gain = already ? 0 : c * XP_SET + XP_SESSION;
      const ev = collectEvents();
      celebrate(sd, already ? c * XP_SET : gain, !already && !phaseWasDone && phaseDone(phaseOf(sd)), {
        sets: [c, totalSets(sd)], volume: sessionVolume(sd), records: sessionRecords(sd), lvlUp: ev.lvlUp, badges: ev.badges,
      });
    } else if (act === 'play-video') {
      const box = a.parentElement;
      box.innerHTML = `<iframe src="${esc(a.dataset.src)}" title="video" allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>`;
    } else if (act === 'skip-rest') {
      clearInterval(restTimer); $rest.hidden = true;
    } else if (act === 'close-modal') {
      $overlay.hidden = true; $overlay.innerHTML = '';
    } else if (act === 'startw') {
      const v = prompt(t('start_w') + ' (' + t('kg') + ')', startWeight() || '');
      const n = v == null ? null : num(v);
      if (n) { state.startWeight = n; save(); route(); }
    }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-action="addw"]');
    if (!f) return;
    e.preventDefault();
    const kg = num(f.kg.value);
    if (!kg || kg < 20 || kg > 300) return;
    state.weighIns = state.weighIns.filter((w) => w.d !== f.d.value);
    state.weighIns.push({ d: f.d.value, kg });
    save(); route();
  });
  document.addEventListener('change', (e) => {
    const a = e.target.closest('[data-action="kg"]');
    if (a) {
      sess(a.dataset.s).kg[a.dataset.i] = a.value; save();
      const v = num(a.value), exId = effEx(a.dataset.s, +a.dataset.i), old = bestOther(exId, a.dataset.s);
      const k = a.dataset.s + ':' + a.dataset.i;
      if (v && old > 0 && v > old && prShown[k] !== v) {
        prShown[k] = v;
        const ex = getEx(exId);
        banner({ icon: '🏅', title: t('new_record_t'), msg: t('new_record_m', { name: ex ? L(ex.name) : exId, kg: fmtKg(v), old: fmtKg(old) }), kind: 'record', burst: 'big', ms: 3400 });
      }
      showEvents(collectEvents());
    }
  });
  $overlay.addEventListener('click', (e) => { if (e.target === $overlay) { $overlay.hidden = true; $overlay.innerHTML = ''; } });
  document.addEventListener('toggle', (e) => {
    const det = e.target;
    if (det && det.classList && det.classList.contains('ex') && det.open && det.dataset.s) lastWeightTip(det);
  }, true);
  window.addEventListener('hashchange', () => { clearInterval(restTimer); $rest.hidden = true; route(); });

  /* ---------- boot ---------- */
  async function fetchJSON(url) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      return j && j.exercises && j.program ? j : null;
    } catch (e) { return null; }
  }
  // What the admin saved (database) + anything new shipped in data/content.json by a git push.
  async function loadContent() {
    const [saved, base] = await Promise.all([fetchJSON('api/content'), fetchJSON('data/content.json')]);
    if (saved && base) return window.MG_MERGE.merge(saved, base);
    return saved || base;
  }
  (async function boot() {
    renderChrome();
    $app.innerHTML = `<p class="center muted load">${t('loading')}</p>`;
    loadLocal();
    content = await loadContent();
    if (!content) { $app.innerHTML = `<p class="center">${t('load_error')}</p>`; return; }
    document.title = content.profile.name + ' Fit 💖';
    renderChrome();
    route();
    pullRemote().then((changed) => { if (changed) route(); initFeedback(); });
  })();
})();
