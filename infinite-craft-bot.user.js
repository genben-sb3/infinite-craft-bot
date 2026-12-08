// ==UserScript==
// @name         Infinite Craft Auto-Bot (Live)
// @namespace    ben.fun.icbot
// @version      1.0
// @description  Kombiniert automatisch Elemente in Infinite Craft und zeigt alles live in einem Panel an.
// @match        https://neal.fun/infinite-craft/*
// @match        https://neal.fun/infinite-craft
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  if (window.__icbot) return;            // nicht doppelt laden
  window.__icbot = true;

  // ---------- Einstellungen ----------
  const CFG = {
    workers: 2,          // wie viele Anfragen gleichzeitig unterwegs sein dürfen
    delayMs: 300,        // Mindestabstand zwischen zwei Anfragen (Tempo-Obergrenze)
    newestBias: 0.75,    // (Modus "Breit") Anteil der Versuche mit frisch entdeckten Elementen
    recentWindow: 40,    // "frisch" = die letzten N Entdeckungen
    mode: 'firsts',      // 'firsts' = gezielt Erstentdeckungen jagen, 'wide' = breit sammeln
    feedMax: 200,        // max. Zeilen im Live-Feed
  };
  const BASE = [
    { text: 'Water', emoji: '💧' },
    { text: 'Fire', emoji: '🔥' },
    { text: 'Wind', emoji: '🌬️' },
    { text: 'Earth', emoji: '🌍' },
  ];
  const STORE = 'icbot-state-v1';

  // ---------- Anfrageformat vom Spiel mitschneiden ----------
  // Falls neal.fun das API-Format ändert: einmal selbst etwas kombinieren,
  // dann übernimmt der Bot das Format der echten Anfrage.
  const realFetch = window.fetch.bind(window);
  let captured = null; // { url: URL, init }
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : input.url;
      if (url && url.includes('/api/infinite-craft/pair') && !(init && init.__icbot)) {
        captured = { url: new URL(url, location.href), init: init || {} };
        log(`ℹ️ Spiel-Anfrage mitgeschnitten: ${captured.url.pathname}${captured.url.search}`, 'info');
      }
    } catch (_) {}
    const pr = realFetch(input, init);
    try {
      const url = typeof input === 'string' ? input : input.url;
      if (url && url.includes('/api/infinite-craft/pair') && !(init && init.__icbot))
        pr.then(r => r.clone().json()).then(d => {
          if (hint && d && d.result && d.result.toLowerCase() === hint.target.toLowerCase()) {
            localStorage.removeItem(HINT); hint = null;
            celebrate(d.result, d.emoji, true);
          }
        }).catch(() => {});
    } catch (_) {}
    return pr;
  };

  function buildRequest(a, b) {
    let u, init = { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (captured && [...captured.url.searchParams.keys()].length >= 2) {
      u = new URL(captured.url.href);
      const keys = [...u.searchParams.keys()];
      const k1 = keys.includes('first') ? 'first' : keys[0], k2 = keys.includes('second') ? 'second' : keys[1];
      u.searchParams.set(k1, a);
      u.searchParams.set(k2, b);
      init = { ...captured.init, ...init, headers: { ...(captured.init.headers || {}), ...init.headers } };
    } else {
      u = new URL('/api/infinite-craft/pair', location.origin);
      u.searchParams.set('first', a);
      u.searchParams.set('second', b);
    }
    // Sitzungs-Token des Spiels mitschicken (wie das Spiel selbst es tut)
    const tok = typeof window.craftSessionToken === 'string' ? window.craftSessionToken : '';
    if (tok || u.searchParams.has('token')) u.searchParams.set('token', tok);
    return [u.href, { ...init, __icbot: true }];
  }

  // ---------- Zustand ----------
  let state = load() || {
    items: Object.fromEntries(BASE.map(i => [i.text, { emoji: i.emoji, from: null, firstDiscovery: false, n: 0 }])),
    order: BASE.map(i => i.text),
    tried: {},
    stats: { requests: 0, newItems: 0, firsts: 0, nothing: 0 },
  };
  function load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch (_) { return null; } }
  CFG.mode = localStorage.getItem('icbot-mode') || CFG.mode;

  // ---------- Seltenheit / Tiefe ----------
  // Erstentdeckungen entstehen fast nur aus seltenen Elementen. Darum bekommt jedes Element:
  //  depth  = wie viele Kombinationsschritte es von den 4 Grundelementen entfernt ist
  //  rare   = 1 für eigene Erstentdeckungen, vererbt sich (abgeschwächt) an alle Nachkommen
  //  uses / firstsFrom = wie oft probiert und wie oft dabei eine Erstentdeckung herauskam (Lernen)
  function enrich(name) {
    const it = state.items[name];
    const ps = (it.from || []).map(p => state.items[p]).filter(Boolean);
    it.depth = ps.length ? Math.max(...ps.map(p => p.depth || 0)) + 1 : 0;
    const inherited = ps.length ? Math.max(...ps.map(p => p.rare || 0)) * 0.7 : 0;
    it.rare = it.firstDiscovery ? 1 : inherited;
    it.uses = it.uses || 0;
    it.firstsFrom = it.firstsFrom || 0;
  }
  state.order.forEach(enrich); // alte Spielstände nachrüsten

  // ---------- Datenbank (Infinibrowser) ----------
  // db[name] = Anzahl in der Datenbank bekannter Kombinationen mit diesem Element (-1 = Element unbekannt).
  // Wenige bekannte Kombinationen = selten = fast jeder Versuch ist Neuland → ideale Zutat für Erstentdeckungen.
  const IB = 'https://infinibrowser.wiki/api/', DBK = 'icbot-db-v1', USESK = 'icbot-dbuses-v1';
  let db = {}, usesDone = new Set();
  try { db = JSON.parse(localStorage.getItem(DBK)) || {}; usesDone = new Set(JSON.parse(localStorage.getItem(USESK)) || []); } catch (_) {}
  let dbTimer = null;
  const saveDb = () => { clearTimeout(dbTimer); dbTimer = setTimeout(() => {
    try { localStorage.setItem(DBK, JSON.stringify(db)); localStorage.setItem(USESK, JSON.stringify([...usesDone])); } catch (_) {}
  }, 2000); };
  const sure = []; // sichere Rezepte aus der Datenbank: {a, b, r}
  function dbFactor(name) {
    const u = db[name];
    if (u === undefined) return 1;
    if (u < 0) return 4;       // kennt die Datenbank nicht
    if (u <= 20) return 3;
    if (u <= 200) return 1.8;
    if (u <= 2000) return 1;
    if (u <= 20000) return 0.3;
    return 0.1;                // zehntausende bekannte Kombinationen – da ist alles schon entdeckt
  }

  // Wie „speziell“ ist ein Name? Lange, zusammengesetzte, mehrteilige Namen sind fast immer selten.
  function special(name) {
    const words = name.trim().split(/\s+/).length;
    let x = Math.min(name.length, 30) / 30;                  // Länge
    if (words >= 2) x += 0.6;                                 // „Cthulhucake Prime“
    if (words >= 3) x += 0.6;                                 // „Fire Breathing Penguinosaurus Rex“
    if (/[a-z][A-Z]|zilla|saurus|nado|zombie|ception/i.test(name)) x += 0.5; // Mischwörter
    if (/^(the |a )?(water|fire|wind|earth|steam|stone|dust|lava|mud|plant|smoke|sand|rain|cloud|sea|lake|ocean|tree|life|human)$/i.test(name)) x -= 1; // Allerweltswörter
    return Math.max(0, x);
  }

  function weight(name) {
    const it = state.items[name];
    const depth = Math.min(it.depth || 0, 40);
    const learned = (it.firstsFrom + 0.3) / (it.uses + 1);    // Elemente, die schon Erstentdeckungen geliefert haben
    const fresh = Math.max(0, 1 - (it.uses || 0) / 20);       // noch wenig ausprobierte Elemente bevorzugen
    const tired = it.uses > 25 && !it.firstsFrom ? 0.3 : 1;   // oft probiert, nie etwas Neues → abwerten
    return dbFactor(name) * tired * (0.02 + 6 * it.rare + 0.15 * depth + 4 * learned + 1.2 * fresh + 2 * special(name));
  }
  let saveTimer = null;
  // Bot-Fortschritt liegt in einer eigenen IndexedDB ("icbot"), weil localStorage nur ~5 MB fasst
  // und die Liste der probierten Kombinationen schnell größer wird.
  const kvOpen = () => new Promise((res, rej) => {
    const r = indexedDB.open('icbot', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  async function kvGet(k) {
    const d = await kvOpen();
    return new Promise(res => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { d.close(); res(q.result); }; q.onerror = () => { d.close(); res(undefined); }; });
  }
  async function kvSet(k, v) {
    const d = await kvOpen();
    return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { d.close(); res(); }; t.onerror = () => { d.close(); rej(t.error); }; });
  }
  let saveErr = false;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      kvSet('state', state)
        .then(() => { saveErr = false; if (localStorage.getItem(STORE) !== null) localStorage.removeItem(STORE); })
        .catch(e => { if (!saveErr) log(`❌ Speichern fehlgeschlagen: ${e && e.message}`, 'err'); saveErr = true; });
    }, 3000);
  }

  // ---------- Ziel-Modus ----------
  // goal = { target, steps: [{a,b,r}] | null, selfLast, prevMode }
  const GOAL = 'icbot-goal-v1', HINT = 'icbot-hint-v1';
  let goal = null, hint = null, finishing = false;
  try { goal = JSON.parse(localStorage.getItem(GOAL)); hint = JSON.parse(localStorage.getItem(HINT)); } catch (_) {}
  if (goal) CFG.mode = 'target';
  const saveGoal = () => (goal ? localStorage.setItem(GOAL, JSON.stringify(goal)) : localStorage.removeItem(GOAL));
  const same = (x, y) => x.toLowerCase() === y.toLowerCase();
  const titleCase = t => t.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
  // grobe Wort-Ähnlichkeit (für Ziele ohne bekanntes Rezept)
  function sim(a, b) {
    a = a.toLowerCase(); b = b.toLowerCase();
    if (a === b) return 1;
    const tg = x => { const t = new Set(), p = `  ${x} `; for (let i = 0; i < p.length - 2; i++) t.add(p.slice(i, i + 3)); return t; };
    const A = tg(a), B = tg(b); let inter = 0; for (const x of A) if (B.has(x)) inter++;
    const wb = b.split(/\W+/).filter(w => w.length > 2);
    const words = a.split(/\W+/).filter(w => w.length > 2 && wb.some(y => y.includes(w) || w.includes(y))).length;
    return Math.min(1, inter / (A.size + B.size - inter) + 0.3 * words);
  }
  function goalSteps() { return goal && goal.steps ? (goal.selfLast ? goal.steps.slice(0, -1) : goal.steps) : null; }

  const pairKey = (a, b) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
  const rnd = arr => arr[Math.floor(Math.random() * arr.length)];
  const inFlight = new Set();

  function pickPair() {
    const all = state.order;
    const recent = all.slice(-CFG.recentWindow);
    let pickA = () => (Math.random() < CFG.newestBias ? rnd(recent) : rnd(all)), pickB = () => rnd(all);
    const steps = CFG.mode === 'target' ? goalSteps() : null;
    if (steps) {
      // Rezept Schritt für Schritt abarbeiten
      for (const st of steps) {
        if (state.items[st.r]) continue;
        if (!state.items[st.a] || !state.items[st.b]) continue; // Zutat fehlt noch
        const k = pairKey(st.a, st.b);
        if (inFlight.has(k)) continue;
        if (state.tried[k] && state.tried[k] !== st.r) continue; // kam etwas anderes heraus
        return [st.a, st.b, k];
      }
      if (!steps.some(st => !state.items[st.r])) return 'goal-ready';
      return inFlight.size ? 'wait' : 'goal-stuck';
    }
    if (CFG.mode === 'collect' && Math.random() < 0.6) {
      while (sure.length) {
        const x = sure[0], k = pairKey(x.a, x.b);
        if (state.items[x.r] || state.tried[k] || inFlight.has(k)) { sure.shift(); continue; }
        sure.shift(); return [x.a, x.b, k];
      }
    }
    if (CFG.mode === 'firsts' || CFG.mode === 'target' || CFG.mode === 'collect') {
      // gewichtete Zufallsauswahl: seltene/tiefe Elemente (bzw. zum Ziel ähnliche) werden viel häufiger gewählt
      const wf = CFG.mode === 'target'
        ? n => 0.05 + 12 * sim(n, goal.target) + 0.1 * Math.min(state.items[n].depth || 0, 10)
        : weight;
      const cum = []; let sum = 0;
      for (const n of all) { sum += wf(n); cum.push(sum); }
      const wpick = () => {
        const x = Math.random() * sum; let lo = 0, hi = cum.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; }
        return all[lo];
      };
      pickA = wpick; pickB = () => (Math.random() < 0.8 ? wpick() : rnd(all));
    }
    for (let i = 0; i < 300; i++) {
      const a = pickA();
      const b = pickB();
      const k = pairKey(a, b);
      if (!state.tried[k] && !inFlight.has(k)) return [a, b, k];
    }
    // Fallback: systematisch suchen
    for (let i = all.length - 1; i >= 0; i--)
      for (let j = 0; j <= i; j++) {
        const k = pairKey(all[i], all[j]);
        if (!state.tried[k] && !inFlight.has(k)) return [all[i], all[j], k];
      }
    return null;
  }

  // ---------- Bot-Schleife ----------
  let running = false;
  let gen = 0;            // jede Start-Runde bekommt eine Nummer, alte Worker beenden sich
  let backoffUntil = 0;
  const times = [];
  // Gemeinsamer Taktgeber für alle Worker: passt das Tempo automatisch an.
  // Bei 429 deutlich langsamer, bei Erfolg langsam wieder schneller (bis zur Obergrenze CFG.delayMs).
  // Sperre und Tempo überleben ein Neuladen, damit der Bot nach Reload nicht sofort wieder anklopft.
  const PACE = 'icbot-pace-v1';
  let interval = 1200, nextSlot = 0, hits429 = 0;
  try { const p = JSON.parse(localStorage.getItem(PACE)); if (p) { backoffUntil = p.until || 0; interval = p.interval || interval; } } catch (_) {}
  const savePace = () => localStorage.setItem(PACE, JSON.stringify({ until: backoffUntil, interval }));
  const fmt = ms => { const t = Math.ceil(ms / 1000); return t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min` : `${t}s`; };
  async function waitTurn() {
    const now = Date.now();
    const at = Math.max(now, nextSlot, backoffUntil);
    nextSlot = at + interval;
    if (at > now) await sleep(at - now);
  }

  async function worker(id, myGen = gen) {
    while (running && myGen === gen) {
      await waitTurn();
      if (!running || myGen !== gen) break;
      const p = pickPair();
      if (!p) { log('🏁 Alle Kombinationen ausprobiert!', 'info'); running = false; break; }
      if (p === 'wait') { await sleep(300); continue; }
      if (p === 'goal-ready') { finishGoal(); break; }
      if (p === 'goal-stuck') {
        log('⚠️ Das Rezept aus der Datenbank klappt hier nicht ganz – suche jetzt über ähnliche Wörter weiter.', 'warn');
        goal.steps = null; saveGoal(); continue;
      }
      const [a, b, k] = p;
      inFlight.add(k);
      try {
        const [url, init] = buildRequest(a, b);
        const res = await realFetch(url, init);
        state.stats.requests++;
        if (res.status === 429) {
          hits429++;
          const ra = parseFloat(res.headers.get('Retry-After'));
          const pause = ra > 0 ? ra * 1000 : Math.min(3000 * hits429, 30000);
          interval = Math.min(Math.round(interval * 1.6 + 200), 8000);
          backoffUntil = Math.max(backoffUntil, Date.now() + pause);
          savePace();
          if (pause > 60000) log(`⛔ neal.fun hat dich vorübergehend gesperrt. Der Bot wartet ${fmt(pause)} und macht dann langsamer weiter. Nicht neu laden/starten – das verlängert die Sperre!`, 'err');
          else log(`🐢 Zu schnell – Server bremst. Pause ${fmt(pause)}, neues Tempo: alle ${(interval / 1000).toFixed(1)}s`, 'warn');
          continue; // Paar nicht als probiert markieren, kommt später nochmal
        }
        if (res.status === 403 || res.status >= 500) {
          backoffUntil = Date.now() + 5000;
          log(`⏳ Server-Problem (HTTP ${res.status}) – kurze Pause…`, 'warn');
          continue;
        }
        if (!res.ok) {
          log(`❌ HTTP ${res.status}. Tipp: kombiniere einmal selbst zwei Elemente im Spiel, dann übernimmt der Bot das Format.`, 'err');
          backoffUntil = Date.now() + 4000;
          continue;
        }
        const data = await res.json();
        times.push(Date.now());
        hits429 = 0;
        interval = Math.max(CFG.delayMs, Math.round(interval * 0.98));
        if (state.stats.requests % 10 === 0) savePace();
        state.tried[k] = data.result || 'Nothing';
        handleResult(a, b, data);
        save();
      } catch (e) {
        log(`❌ Fehler: ${e.message}`, 'err');
        backoffUntil = Date.now() + 3000;
      } finally {
        inFlight.delete(k);
      }
    }
  }

  function handleResult(a, b, data) {
    const r = data.result;
    const ea = state.items[a]?.emoji || '', eb = state.items[b]?.emoji || '';
    for (const x of new Set([a, b])) if (state.items[x]) {
      state.items[x].uses = (state.items[x].uses || 0) + 1;
      if (data.isNew) state.items[x].firstsFrom = (state.items[x].firstsFrom || 0) + 1;
    }
    if (!r || r === 'Nothing') {
      state.stats.nothing++;
      log(`${ea} ${a} + ${eb} ${b} = ∅`, 'dim');
      return;
    }
    const known = !!state.items[r];
    if (!known) {
      state.items[r] = { emoji: data.emoji || '❔', from: [a, b], firstDiscovery: !!data.isNew, n: state.order.length };
      state.order.push(r);
      enrich(r);
      state.stats.newItems++;
      if (data.isNew) state.stats.firsts++;
    }
    const tag = data.isNew ? 'first' : known ? 'dim' : 'new';
    const prefix = data.isNew ? '🏆 ERSTENTDECKUNG! ' : known ? '' : '✨ ';
    log(`${prefix}${ea} ${a} + ${eb} ${b} = ${data.emoji || ''} ${r}`, tag);
    if (!known) pop(`${data.emoji || ''} ${r}`, data.isNew);
    if (goal && same(r, goal.target)) {
      const t = goal.target;
      CFG.mode = goal.prevMode || 'firsts'; goal = null; saveGoal();
      stop();
      celebrate(r, data.emoji, false);
      log(`Tipp: Mit 📥 übernimmst du „${t}“ in dein Spiel.`, 'info');
    }
  }

  // Alle Zutaten bereit → Spieler macht den letzten Schritt selbst im Spiel (zählt für die Daily Challenge)
  function finishGoal() {
    if (finishing) return; finishing = true;
    stop();
    const last = goal.steps[goal.steps.length - 1];
    hint = { target: goal.target, a: last.a, b: last.b };
    localStorage.setItem(HINT, JSON.stringify(hint));
    CFG.mode = goal.prevMode || 'firsts'; goal = null; saveGoal();
    const ea = state.items[last.a]?.emoji || '', eb = state.items[last.b]?.emoji || '';
    log(`🎯 Alles bereit! Kombiniere jetzt im Spiel: ${ea} ${last.a} + ${eb} ${last.b}`, 'first');
    alert(`🎯 Fast geschafft!\n\nAlle Zutaten für „${hint.target}“ sind gefunden.\n\nJetzt werden sie in dein Spiel übernommen. Danach ziehst du im Spiel\n\n${ea} ${last.a}  auf  ${eb} ${last.b}\n\nund bekommst „${hint.target}“ – live! 🎉`);
    finishing = false;
    syncToGame();
  }

  function celebrate(name, emoji, byGame) {
    const p = document.createElement('div'); p.className = 'icbot-pop first';
    p.style.animation = 'icpop 3s forwards'; p.textContent = `🎉 ${emoji || ''} ${name} 🎉`;
    document.body.appendChild(p); setTimeout(() => p.remove(), 3000);
    log(`🎉🎯 ZIEL ERREICHT: ${emoji || ''} ${name}${byGame ? ' – im Spiel hergestellt!' : ''}`, 'first');
    render();
  }

  async function setGoal() {
    const t = (prompt('Welches Element soll der Bot finden?\n(z. B. die Daily Challenge)', 'Time Traveler') || '').trim();
    if (!t) return;
    const have = state.order.find(n => same(n, t));
    if (have) { alert(`Du hast „${have}“ schon! ✅ Mit 📥 kommt es in dein Spiel.`); return; }
    log(`🔎 Suche ein Rezept für „${t}“ in der Infinibrowser-Datenbank…`, 'info');
    let steps = null, name = t;
    for (const cand of [...new Set([t, titleCase(t)])]) {
      try {
        const r = await realFetch(`https://infinibrowser.wiki/api/recipe?id=${encodeURIComponent(cand)}`);
        if (!r.ok) continue;
        const d = await r.json();
        if (d && Array.isArray(d.steps) && d.steps.length) {
          steps = d.steps.map(x => ({ a: x.a.id, b: x.b.id, r: x.result.id }));
          name = steps[steps.length - 1].r;
          break;
        }
      } catch (_) {}
    }
    let selfLast = false;
    if (steps) {
      log(`📖 Rezept gefunden (${steps.length} Schritte):`, 'info');
      steps.forEach((x, i) => log(`   ${i + 1}. ${x.a} + ${x.b} = ${x.r}`, 'dim'));
      selfLast = confirm(`Rezept für „${name}“ gefunden: ${steps.length} Schritte.\n\nOK = Bot sammelt alle Zutaten, den LETZTEN Schritt machst du selbst im Spiel (nötig, damit die Daily Challenge zählt)\n\nAbbrechen = Bot macht alles allein`);
    } else {
      log(`🤔 Kein Rezept in der Datenbank. Ich suche über ähnliche Wörter – das kann dauern und klappt nicht immer. Tipp: Schreibweise prüfen.`, 'warn');
    }
    goal = { target: name, steps, selfLast, prevMode: CFG.mode === 'target' ? 'firsts' : CFG.mode };
    CFG.mode = 'target'; saveGoal();
    if (running) { stop(); }
    start();
  }

  // Im Hintergrund: Datenbank-Infos nachschlagen (höflich: ca. 1 Anfrage/Sekunde, alles wird gespeichert)
  let scouting = false, scoutN = 0;
  async function ibGet(q) {
    const r = await realFetch(IB + q);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function scout() {
    if (scouting) return; scouting = true;
    try {
      while (running) {
        const all = state.order;
        scoutN++;
        // a) Sammel-Modus: sichere Rezepte seltener Elemente laden
        if (CFG.mode === 'collect' && scoutN % 2 === 0 && sure.length < 200) {
          let best = null, bw = -1;
          for (let i = 0; i < 300; i++) {
            const n = all[Math.floor(Math.random() * all.length)];
            const u = db[n];
            if (usesDone.has(n) || !(u >= 1 && u <= 150)) continue;
            const w = weight(n); if (w > bw) { bw = w; best = n; }
          }
          if (best) {
            let found = 0;
            try {
              for (let off = 0; off < Math.min(db[best], 100); off += 20) {
                const j = await ibGet(`uses?id=${encodeURIComponent(best)}&offset=${off}`);
                for (const x of (j && j.uses) || []) {
                  const b = x.pair && x.pair.id, r = x.result && x.result.id;
                  if (b && r && state.items[b] && !state.items[r] && !state.tried[pairKey(best, b)]) { sure.push({ a: best, b, r }); found++; }
                }
                await sleep(1000);
              }
              usesDone.add(best); saveDb();
              if (found) log(`📚 ${found} sichere Rezepte mit „${best}“ aus der Datenbank`, 'info');
            } catch (_) { await sleep(10000); }
            continue;
          }
        }
        // b) Seltenheit unbekannter Elemente nachschlagen (die vielversprechendsten zuerst)
        let best = null, bw = -1;
        for (let i = 0; i < 300; i++) {
          const n = all[Math.floor(Math.random() * all.length)];
          if (db[n] !== undefined) continue;
          const w = weight(n); if (w > bw) { bw = w; best = n; }
        }
        if (!best) { await sleep(5000); continue; }
        try {
          const j = await ibGet('item?id=' + encodeURIComponent(best));
          db[best] = j ? (+j.use_count || 0) : -1;
          if (db[best] < 0) log(`💎 „${best}“ kennt nicht mal die Datenbank – Top-Zutat!`, 'new');
          else if (db[best] <= 5) log(`💎 „${best}“ hat erst ${db[best]} bekannte Kombinationen – Top-Zutat!`, 'new');
          saveDb();
        } catch (_) { await sleep(10000); }
        await sleep(1000);
      }
    } finally { scouting = false; }
  }

  let pcPulled = false;
  function start() {
    if (running) return;
    if (!pcPulled && CFG.mode === 'firsts') { pcPulled = true; pullPC(true); } // ausgefallene PC-Funde als Zutaten
    running = true;
    gen++;
    log(`▶️ Bot gestartet mit ${CFG.workers} Workern`, 'info');
    for (let i = 0; i < CFG.workers; i++) worker(i);
    scout();
    render();
  }
  function stop() { running = false; log('⏸️ Pausiert', 'info'); render(); }
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---------- Live-Panel ----------
  let ui = {};
  function buildUI() {
    const css = `
      #icbot{position:fixed;top:12px;right:12px;width:380px;max-height:85vh;z-index:999999;
        background:rgba(18,18,28,.94);color:#eee;font:13px/1.35 system-ui,sans-serif;border-radius:12px;
        box-shadow:0 8px 30px rgba(0,0,0,.4);display:flex;flex-direction:column;overflow:hidden}
      #icbot header{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#2a2a40;cursor:move}
      #icbot header b{flex:1}
      #icbot button{background:#4b4bff;color:#fff;border:0;border-radius:6px;padding:5px 10px;cursor:pointer;font-weight:600}
      #icbot button.sec{background:#444}
      #icbot .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:8px 12px;text-align:center}
      #icbot .stats div{background:#24243a;border-radius:6px;padding:4px}
      #icbot .stats span{display:block;font-size:18px;font-weight:700}
      #icbot .ctl{padding:0 12px 8px;display:flex;gap:10px;align-items:center;font-size:12px}
      #icbot .ctl input{width:90px}
      #icbot .feed{overflow:auto;padding:4px 12px 12px;flex:1;min-height:120px}
      #icbot .feed div{padding:2px 0;border-bottom:1px solid #ffffff0d;animation:icin .25s}
      #icbot .new{color:#9fe8a0} #icbot .first{color:#ffd54a;font-weight:700}
      #icbot .dim{color:#888} #icbot .warn{color:#ffb74d} #icbot .err{color:#ff6b6b} #icbot .info{color:#8ab4ff}
      @keyframes icin{from{opacity:0;transform:translateX(10px)}to{opacity:1}}
      .icbot-pop{position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);z-index:999998;
        font:700 28px system-ui;color:#222;background:#fff;padding:10px 20px;border-radius:14px;
        box-shadow:0 6px 24px rgba(0,0,0,.25);pointer-events:none;animation:icpop 1s forwards}
      .icbot-pop.first{background:#ffd54a}
      #icbot.min .stats,#icbot.min .ctl,#icbot.min .feed{display:none}
      #icbot button{touch-action:manipulation}
      @media (max-width:640px){
        #icbot{left:6px!important;right:6px!important;top:auto!important;bottom:6px;width:auto;max-height:42vh;font-size:12px}
        #icbot header{cursor:default;padding:8px}
        #icbot button{padding:8px 12px;font-size:14px}
        #icbot .stats span{font-size:15px}
        #icbot .ctl{flex-wrap:wrap}
        #icbot .ctl input{width:110px}
        #icbot .feed{min-height:60px}
        .icbot-pop{font-size:22px;top:25%}
      }
      @keyframes icpop{0%{opacity:0;transform:translate(-50%,-30%) scale(.6)}20%{opacity:1;transform:translate(-50%,-50%) scale(1.05)}
        100%{opacity:0;transform:translate(-50%,-120%) scale(1)}}`;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const el = document.createElement('div'); el.id = 'icbot';
    el.innerHTML = `
      <header><b>🤖 Infinite Craft Bot</b>
        <button id="icb-toggle">Start</button>
        <button id="icb-min" class="sec" title="Ein-/Ausklappen">▁</button>
        <button id="icb-export" class="sec" title="Alle Rezepte als JSON speichern">⬇</button>
        <button id="icb-reset" class="sec" title="Fortschritt des Bots löschen">⟲</button>
        <button id="icb-diag" class="sec" title="Spielspeicher untersuchen">🔍</button></header>
      <div class="ctl"><button id="icb-sync" style="flex:1">📥 Alle Entdeckungen ins Spiel übernehmen</button>
        <button id="icb-mode" class="sec"></button>
        <button id="icb-pc" class="sec" title="Funde vom PC-Bot holen">☁️</button>
        <button id="icb-goal" class="sec" title="Bestimmtes Element finden (z. B. Daily Challenge)">🎯</button></div>
      <div id="icb-goalbar" style="display:none;padding:0 12px 8px;color:#ffd54a;font-weight:700"></div>
      <div class="stats">
        <div><span id="icb-items">0</span>Elemente</div>
        <div id="icb-firsts-tile" style="cursor:pointer"><span id="icb-firsts">0</span>Erstentd. 📜</div>
        <div><span id="icb-req">0</span>Versuche</div>
        <div><span id="icb-rate">0</span>/min</div>
      </div>
      <div class="ctl">
        <label>Parallel <input id="icb-workers" type="range" min="1" max="4" value="${CFG.workers}"> <span id="icb-wv">${CFG.workers}</span></label>
        <label>Min. Abstand <input id="icb-delay" type="range" min="100" max="3000" step="100" value="${CFG.delayMs}"> <span id="icb-dv">${CFG.delayMs}</span>ms</label>
        <span id="icb-pace"></span>
      </div>
      <div class="feed" id="icb-feed"></div>`;
    document.body.appendChild(el);
    ui = { el, feed: el.querySelector('#icb-feed'), toggle: el.querySelector('#icb-toggle') };
    ui.toggle.onclick = () => (running ? stop() : start());
    el.querySelector('#icb-min').onclick = () => el.classList.toggle('min');
    el.querySelector('#icb-export').onclick = exportJSON;
    el.querySelector('#icb-diag').onclick = diagnose;
    el.querySelector('#icb-sync').onclick = syncToGame;
    el.querySelector('#icb-goal').onclick = setGoal;
    el.querySelector('#icb-pc').onclick = () => pullPC(false);
    el.querySelector('#icb-mode').onclick = () => {
      if (goal) {
        if (!confirm(`Ziel „${goal.target}“ abbrechen?`)) return;
        CFG.mode = goal.prevMode || 'firsts'; goal = null; saveGoal(); render(); return;
      }
      CFG.mode = { firsts: 'collect', collect: 'wide', wide: 'firsts' }[CFG.mode] || 'firsts';
      localStorage.setItem('icbot-mode', CFG.mode);
      log({ firsts: '🏆 Modus: Erstentdeckungen jagen', collect: '📚 Modus: seltene Zutaten aus der Datenbank sammeln', wide: '🌍 Modus: breit sammeln' }[CFG.mode], 'info');
      render();
    };
    el.querySelector('#icb-firsts-tile').onclick = () => {
      const f = state.order.filter(n => state.items[n].firstDiscovery);
      alert(f.length ? '🏆 Deine Erstentdeckungen:\n\n' + f.map(n => `${state.items[n].emoji} ${n}   (${state.items[n].from.join(' + ')})`).join('\n') : 'Noch keine Erstentdeckungen – weiter so!');
    };
    el.querySelector('#icb-reset').onclick = () => {
      if (!confirm('Bot-Fortschritt wirklich löschen? (Dein normaler Spielstand bleibt.)')) return;
      localStorage.removeItem(STORE); kvSet('state', null).finally(() => location.reload());
    };
    const w = el.querySelector('#icb-workers'), d = el.querySelector('#icb-delay');
    w.oninput = () => {
      const old = CFG.workers; CFG.workers = +w.value; el.querySelector('#icb-wv').textContent = w.value;
      if (running && CFG.workers > old) for (let i = old; i < CFG.workers; i++) worker(i);
      if (running && CFG.workers < old) { gen++; for (let i = 0; i < CFG.workers; i++) worker(i); }
    };
    d.oninput = () => { CFG.delayMs = +d.value; el.querySelector('#icb-dv').textContent = d.value; };
    dragable(el, el.querySelector('header'));
    pending.forEach(([m, c]) => log(m, c)); pending = [];
    log(`Bereit. ${state.order.length} Elemente bekannt. Drück Start!`, 'info');
    if (hint) log(`🎯 Letzter Schritt für „${hint.target}“: Ziehe im Spiel ${hint.a} auf ${hint.b}!`, 'first');
    if (backoffUntil > Date.now()) log(`⛔ Noch gesperrt: ${fmt(backoffUntil - Date.now())}. Du kannst trotzdem Start drücken – der Bot wartet von selbst.`, 'warn');
    setInterval(render, 500);
    render();
  }

  let pending = [];
  function log(msg, cls = '') {
    if (!ui.feed) { pending.push([msg, cls]); return; }
    const d = document.createElement('div'); d.className = cls; d.textContent = msg;
    ui.feed.prepend(d);
    while (ui.feed.childElementCount > CFG.feedMax) ui.feed.lastChild.remove();
  }
  function pop(text, first) {
    const p = document.createElement('div'); p.className = 'icbot-pop' + (first ? ' first' : '');
    p.textContent = text; document.body.appendChild(p); setTimeout(() => p.remove(), 1000);
  }
  function render() {
    if (!ui.el) return;
    const now = Date.now();
    while (times.length && now - times[0] > 60000) times.shift();
    ui.el.querySelector('#icb-items').textContent = state.order.length;
    ui.el.querySelector('#icb-firsts').textContent = state.stats.firsts;
    ui.el.querySelector('#icb-req').textContent = state.stats.requests;
    ui.el.querySelector('#icb-rate').textContent = times.length;
    ui.toggle.textContent = running ? 'Pause' : 'Start';
    ui.el.querySelector('#icb-mode').textContent = goal ? '🎯 ✖' : { firsts: '🏆 Jagen', collect: '📚 Sammeln', wide: '🌍 Breit' }[CFG.mode] || CFG.mode;
    const gb = ui.el.querySelector('#icb-goalbar');
    let gt = '';
    if (goal) {
      const st = goalSteps();
      gt = st ? `🎯 ${goal.target}: Schritt ${st.filter(x => state.items[x.r]).length}/${st.length}${goal.selfLast ? ' (+1 machst du)' : ''}`
              : `🎯 Suche „${goal.target}“ über ähnliche Wörter…`;
    } else if (hint) gt = `👉 Jetzt im Spiel kombinieren: ${state.items[hint.a]?.emoji || ''} ${hint.a} + ${state.items[hint.b]?.emoji || ''} ${hint.b} → ${hint.target}`;
    gb.textContent = gt; gb.style.display = gt ? 'block' : 'none';
    const wait = backoffUntil - now;
    ui.el.querySelector('#icb-pace').textContent = wait > 0 ? `🐢 Pause ${fmt(wait)}` : `⚡ alle ${(interval / 1000).toFixed(1)}s`;
  }
  // ---------- Entdeckungen in den echten Spielstand schreiben ----------
  // Spiel-DB: "infinite-craft", Store "items" mit Schlüssel [saveId, id] und Werten {id, saveId, text, emoji}.
  // Es werden nur neue Einträge hinzugefügt, nichts überschrieben. Danach lädt die Seite neu,
  // damit das Spiel die Elemente einliest (und nicht mit seinem alten Stand überschreibt).
  const idbReq = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  // ---------- Funde vom PC-Bot holen ----------
  const PC_URL = 'https://raw.githubusercontent.com/genben-sb3/infinite-craft-bot/data/pc.json';
  async function pullPC(quiet) {
    try {
      const r = await realFetch(PC_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      let added = 0, marked = 0;
      for (const [n, it] of Object.entries(d.items || {})) { // Reihenfolge = Entdeckungsreihenfolge
        if (typeof it.u === 'number' && db[n] === undefined) db[n] = it.u;
        const mine = state.items[n];
        if (mine) { if (it.d && !mine.firstDiscovery) { mine.firstDiscovery = true; enrich(n); marked++; } continue; }
        state.items[n] = { emoji: it.e || '❔', from: it.f || null, firstDiscovery: !!it.d, n: state.order.length };
        state.order.push(n); enrich(n); added++;
      }
      state.stats.firsts = state.order.filter(n => state.items[n].firstDiscovery).length;
      save(); saveDb(); render();
      const ago = d.updated ? Math.round((Date.now() - d.updated) / 60000) : '?';
      log(`☁️ PC-Funde geholt (Stand vor ${ago} min): ${added} neue Elemente${marked ? `, ${marked} neu als 🏆 markiert` : ''}`, added ? 'new' : 'info');
      return added + marked;
    } catch (e) {
      if (!quiet) log(`☁️ PC-Funde nicht erreichbar: ${e.message}`, 'warn');
      return 0;
    }
  }

  async function syncToGame() {
    const wasRunning = running;
    if (running) stop();
    await pullPC(true); // PC-Funde gleich mit übernehmen
    try {
      try { await (window.IC && IC.flushSync && IC.flushSync()); } catch (_) {} // offene Spiel-Speicherungen zuerst abschließen
      const db = await idbReq(indexedDB.open('infinite-craft'));
      if (![...db.objectStoreNames].includes('items') || ![...db.objectStoreNames].includes('saves'))
        throw new Error('Spielspeicher nicht gefunden – einmal im Spiel etwas kombinieren und nochmal versuchen');
      const saves = await idbReq(db.transaction('saves').objectStore('saves').getAll());
      if (!saves.length) throw new Error('Kein Spielstand gefunden');
      const save = saves.reduce((a, b) => ((b.updated || 0) > (a.updated || 0) ? b : a));
      const all = await idbReq(db.transaction('items').objectStore('items').getAll());
      const mine = all.filter(i => i.saveId === save.id);
      const byText = new Map(mine.map(i => [i.text, i]));
      let nextId = mine.reduce((m, i) => Math.max(m, i.id), -1) + 1;
      // Spielformat: {id, saveId, text, emoji, discovery?: true, recipes?: [[idA, idB], ...]}
      const toAdd = [], toMark = [];
      const ids = new Map(mine.map(i => [i.text, i.id]));
      for (const t of state.order) { // Reihenfolge = Entdeckungsreihenfolge, Eltern kommen zuerst
        const it = state.items[t], ex = byText.get(t);
        if (ex) { if (it.firstDiscovery && !ex.discovery) toMark.push({ ...ex, discovery: true }); continue; }
        const rec = { id: nextId++, saveId: save.id, text: t, emoji: it.emoji || '❔' };
        if (it.firstDiscovery) rec.discovery = true;
        const pa = it.from && it.from.map(x => ids.get(x));
        if (pa && pa.every(x => x !== undefined)) rec.recipes = [pa];
        ids.set(t, rec.id);
        toAdd.push(rec);
      }
      if (!toAdd.length && !toMark.length) { db.close(); alert(`Alles schon im Spielstand „${save.name}“ ✅`); if (wasRunning) start(); return; }
      const nFirst = toAdd.filter(r => r.discovery).length + toMark.length;
      if (!confirm(`In deinen Spielstand „${save.name}“ übernehmen?\n\n• ${toAdd.length} neue Elemente\n• ${nFirst} Elemente als 🏆 Erstentdeckung markieren\n\nDanach lädt die Seite neu (Lesezeichen danach erneut antippen, um den Bot weiterlaufen zu lassen).`)) {
        db.close(); if (wasRunning) start(); return;
      }
      const tx = db.transaction('items', 'readwrite'), st = tx.objectStore('items');
      for (const r of toAdd) st.add(r);
      for (const r of toMark) st.put(r);
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
      db.close();
      location.reload();
    } catch (e) {
      log(`❌ Übernehmen fehlgeschlagen: ${e.message}`, 'err');
      alert('Übernehmen fehlgeschlagen: ' + e.message);
      if (wasRunning) start();
    }
  }

  // Untersucht, wie das Spiel seine Elemente speichert (nur lesen, ändert nichts)
  async function diagnose() {
    const out = [`url: ${location.href}`, `ua: ${navigator.userAgent}`, `fetch-capture: ${captured ? captured.url.pathname + captured.url.search : 'none'}`];
    const cut = (v, n = 400) => { let t; try { t = JSON.stringify(v); } catch (_) { t = String(v); } return t && t.length > n ? t.slice(0, n) + '…' : t; };
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i), v = localStorage.getItem(k) || '';
        out.push(`LS ${k} (${v.length}): ${v.slice(0, 300)}`);
      }
    } catch (e) { out.push('LS error ' + e.message); }
    try {
      const dbs = indexedDB.databases ? await indexedDB.databases() : [];
      out.push(`IDB count: ${dbs.length}`);
      for (const info of dbs) {
        const db = await new Promise((res, rej) => { const r = indexedDB.open(info.name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        out.push(`IDB ${info.name} v${db.version} stores=[${[...db.objectStoreNames].join(', ')}]`);
        for (const sn of db.objectStoreNames) {
          const tx = db.transaction(sn, 'readonly'), st = tx.objectStore(sn);
          const count = await new Promise(r => { const q = st.count(); q.onsuccess = () => r(q.result); q.onerror = () => r('?'); });
          const first = await new Promise(r => { const q = st.openCursor(); q.onsuccess = () => { const c = q.result; r(c ? { key: c.key, value: c.value } : null); }; q.onerror = () => r(null); });
          out.push(`  store ${sn}: keyPath=${cut(st.keyPath)} autoInc=${st.autoIncrement} indexes=[${[...st.indexNames].join(',')}] count=${count}`);
          out.push(`  first: ${cut(first, 600)}`);
        }
        db.close();
      }
    } catch (e) { out.push('IDB error ' + e.message); }
    // Welche Felder haben Elemente im Spielspeicher? (z. B. eine Erstentdeckungs-Markierung)
    try {
      const db = await idbReq(indexedDB.open('infinite-craft'));
      const all = await idbReq(db.transaction('items').objectStore('items').getAll());
      db.close();
      const shapes = {};
      for (const r of all) { const k = Object.keys(r).sort().join(','); shapes[k] = (shapes[k] || 0) + 1; }
      out.push(`ITEM-FELDER: ${cut(shapes, 600)}`);
      const extra = all.filter(r => Object.keys(r).some(k => !['id', 'saveId', 'text', 'emoji'].includes(k))).slice(0, 5);
      out.push(`ITEMS MIT EXTRA-FELDERN: ${cut(extra, 800)}`);
    } catch (e) { out.push('item-scan error ' + e.message); }
    // Im Spielcode nach "discover" suchen, um den Feldnamen zu finden
    try {
      const srcs = [...document.scripts].map(x => x.src).filter(u => u && u.startsWith(location.origin));
      const hits = new Set();
      for (const u of srcs) {
        const t = await (await realFetch(u)).text();
        for (const m of t.matchAll(/.{0,90}(discover|isNew).{0,90}/g)) { hits.add(m[0]); if (hits.size >= 25) break; }
        if (hits.size >= 25) break;
      }
      out.push(`CODE (${srcs.length} Dateien):\n` + [...hits].join('\n---\n'));
    } catch (e) { out.push('code-scan error ' + e.message); }
    out.push(`token: ${typeof window.craftSessionToken} len=${(window.craftSessionToken || '').length}`);
    try { out.push(`IC.craft: ${String(window.IC && IC.craft).slice(0, 500)}`); out.push(`verifyCraftSession: ${String(window.verifyCraftSession).slice(0, 500)}`); } catch (_) {}
    try { if (window.IC) out.push(`IC: ${Object.keys(window.IC).map(k => k + ':' + typeof window.IC[k]).join(', ')}`); } catch (e) { out.push('IC error ' + e.message); }
    const g = Object.keys(window).filter(k => /nuxt|vue|craft|ic|game|store/i.test(k)).slice(0, 40);
    out.push(`globals: ${g.join(', ')}`);
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:8px;z-index:1000000;background:#111;color:#eee;padding:10px;border-radius:10px;display:flex;flex-direction:column;gap:8px;font:13px system-ui';
    box.innerHTML = '<b>🔍 Speicher-Info – kopieren und an Claude schicken</b><textarea style="flex:1;font:11px monospace;background:#222;color:#ddd"></textarea><div style="display:flex;gap:8px"><button style="flex:1;padding:10px">📋 Kopieren</button><button style="flex:1;padding:10px">Schließen</button></div>';
    const ta = box.querySelector('textarea'); ta.value = out.join('\n');
    const [cp, cl] = box.querySelectorAll('button');
    cp.onclick = async () => { try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand('copy'); } cp.textContent = '✅ Kopiert'; };
    cl.onclick = () => box.remove();
    document.body.appendChild(box);
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(state.items, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `infinite-craft-bot-${state.order.length}-items.json`; a.click();
  }
  function dragable(el, handle) {
    let sx, sy, ox, oy;
    handle.addEventListener('mousedown', e => {
      if (e.target.tagName === 'BUTTON' || innerWidth <= 640) return;
      sx = e.clientX; sy = e.clientY; const r = el.getBoundingClientRect(); ox = r.left; oy = r.top;
      const mv = ev => { el.style.left = ox + ev.clientX - sx + 'px'; el.style.top = oy + ev.clientY - sy + 'px'; el.style.right = 'auto'; };
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    });
  }

  // Konsole-Zugriff für Neugierige
  // Gespeicherten Fortschritt aus IndexedDB laden, bevor es losgeht
  const ready = (async () => {
    try {
      const s2 = await kvGet('state');
      if (s2 && s2.order && s2.items && (!state.stats || (s2.stats && s2.stats.requests >= state.stats.requests))) {
        state = s2; state.order.forEach(enrich);
      } else if (localStorage.getItem(STORE) !== null) save(); // alten localStorage-Stand umziehen
    } catch (_) {}
  })();
  window.icbot = { start, stop, state: () => state, cfg: CFG, setGoal, goal: () => goal, db: () => db, sure: () => sure.length, ready, pullPC };

  ready.then(() => {
    if (document.body) buildUI();
    else document.addEventListener('DOMContentLoaded', buildUI);
  });
})();
