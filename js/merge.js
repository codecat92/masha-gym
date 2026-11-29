/* Brings NEW things from data/content.json (shipped with a git push) into the content that the admin
   saved in the database, without touching anything the admin already edited.
   - exercises / sessions / phases that exist in the file but are unknown to the saved copy are added
   - `seen` remembers what was already offered, so something deleted in the admin never comes back
   - existing items are never overwritten (videos, texts and notes typed in the admin are safe) */
window.MG_MERGE = (function () {
  const LEGACY = {
    ex: ['warmup-walk', 'leg-press', 'goblet-squat', 'chest-press', 'incline-pushup', 'lat-pulldown', 'seated-row', 'db-row',
      'shoulder-press', 'shoulder-press-machine', 'rdl', 'glute-bridge', 'plank', 'dead-bug', 'stretch'],
    s: ['s1', 's2', 's3', 's4'],
    ph: [],
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function merge(saved, base) {
    if (!saved) return base ? clone(base) : saved;
    if (!base) return saved;
    const out = clone(saved);
    out.seen = out.seen || {};
    const seen = {
      ex: new Set(out.seen.ex || LEGACY.ex),
      s: new Set(out.seen.s || LEGACY.s),
      ph: new Set(out.seen.ph || LEGACY.ph),
    };
    const has = (arr, id) => (arr || []).some((x) => x.id === id);
    out.exercises = out.exercises || [];
    (base.exercises || []).forEach((e) => {
      if (!has(out.exercises, e.id) && !seen.ex.has(e.id)) out.exercises.push(clone(e));
      seen.ex.add(e.id);
    });
    out.program = out.program || { title: base.program.title, sessions: [] };
    out.program.sessions = out.program.sessions || [];
    (base.program.sessions || []).forEach((s) => {
      if (!has(out.program.sessions, s.id) && !seen.s.has(s.id)) out.program.sessions.push(clone(s));
      seen.s.add(s.id);
    });
    const bph = (base.program && base.program.phases) || [];
    out.program.phases = out.program.phases || [];
    bph.forEach((p) => {
      if (!has(out.program.phases, p.id) && !seen.ph.has(p.id)) out.program.phases.push(clone(p));
      seen.ph.add(p.id);
    });
    out.program.phases.sort((a, b) => a.id - b.id);
    // trainer-confirmed history: only fill what is missing
    out.history = out.history || {};
    Object.keys(base.history || {}).forEach((sid) => { if (!out.history[sid]) out.history[sid] = clone(base.history[sid]); });
    // profile keys that did not exist yet (never overwrite a value, even an empty one)
    out.profile = out.profile || {};
    Object.keys(base.profile || {}).forEach((k) => { if (!(k in out.profile)) out.profile[k] = clone(base.profile[k]); });
    out.seen = { ex: [...seen.ex], s: [...seen.s], ph: [...seen.ph] };
    return out;
  }
  return { merge };
})();
