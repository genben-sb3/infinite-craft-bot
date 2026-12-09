// Password Game Bot (neal.fun/password-game) – löst alle 35 Regeln und tippt dabei live sichtbar.
// Start: als Lesezeichen laden (siehe README) und im Panel auf „Start“ tippen.
(async function () {
  'use strict';
  if (window.__pwbot) return;
  window.__pwbot = true;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const G = s => [...seg.segment(s)].map(x => x.segment);

  // ---------- Panel ----------
  const css = `
  #pwbot{position:fixed;right:10px;bottom:10px;width:340px;max-height:46vh;z-index:99999;background:rgba(18,18,28,.95);
    color:#eee;font:13px/1.35 system-ui,sans-serif;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.4);display:flex;flex-direction:column;overflow:hidden}
  #pwbot header{display:flex;gap:8px;align-items:center;padding:8px 10px;background:#2a2a40}
  #pwbot header b{flex:1}
  #pwbot button{background:#4b4bff;color:#fff;border:0;border-radius:6px;padding:6px 10px;font-weight:600;cursor:pointer}
  #pwbot button.sec{background:#444}
  #pwbot .st{display:flex;justify-content:space-between;padding:6px 10px;font-size:15px;font-weight:700}
  #pwbot .log{overflow:auto;padding:4px 10px 10px;flex:1}
  #pwbot .log div{padding:2px 0;border-bottom:1px solid #ffffff0d}
  #pwbot .ok{color:#9fe8a0} #pwbot .warn{color:#ffb74d} #pwbot .err{color:#ff6b6b} #pwbot .info{color:#8ab4ff}
  @media (max-width:640px){#pwbot{left:6px;right:6px;width:auto;max-height:38vh}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const ui = document.createElement('div'); ui.id = 'pwbot';
  ui.innerHTML = `<header><b>🔐 Password Bot</b><button id="pwb-mode" class="sec">👀 Zuschauen</button><button id="pwb-go">Start</button></header>
    <div class="st"><span id="pwb-rule">Regel 0/36</span><span id="pwb-time">0.0 s</span></div><div class="log" id="pwb-log"></div>`;
  document.body.appendChild(ui);
  const $ = s => ui.querySelector(s);
  const log = (m, c = '') => { const d = document.createElement('div'); d.className = c; d.textContent = m; $('#pwb-log').prepend(d); };
  let turbo = localStorage.getItem('pwbot-turbo') === '1';
  const showMode = () => { $('#pwb-mode').textContent = turbo ? '⚡ Turbo' : '👀 Zuschauen'; };
  showMode();
  $('#pwb-mode').onclick = () => { turbo = !turbo; localStorage.setItem('pwbot-turbo', turbo ? '1' : '0'); showMode(); };

  // ---------- Spiel finden ----------
  function findVm() {
    for (const el of document.querySelectorAll('div')) {
      const v = el.__vue__;
      if (v && v.$data && Array.isArray(v.$data.rules) && v.editor && v.editor.commands) return v;
    }
    return null;
  }
  let vm = null;
  for (let i = 0; i < 100 && !(vm = findVm()); i++) await sleep(200);
  if (!vm) { log('❌ Spiel nicht gefunden – bist du auf neal.fun/password-game?', 'err'); return; }
  const ed = vm.editor;
  const ruleIdx = id => vm.rules.findIndex(r => r.id === id);
  const reached = id => ruleIdx(id) > -1 && ruleIdx(id) < vm.ruleReached;
  const test = (id, text) => { try { const r = vm.rules[ruleIdx(id)].test(text, {}); return !!(r && r.isValid); } catch (_) { return false; } };

  // ---------- Daten laden ----------
  log('Lade Schachlösungen und YouTube-Liste…', 'info');
  async function loadChess() {
    const urls = new Set([...document.scripts].map(s => s.src).filter(Boolean));
    performance.getEntriesByType('resource').forEach(e => /\.js(\?|$)/.test(e.name) && urls.add(e.name));
    for (const u of urls) {
      if (!u.startsWith(location.origin)) continue;
      try {
        const t = await (await fetch(u)).text();
        if (!t.includes('currChessPuzzle')) continue;
        const m = t.match(/\[\{sol:"[^"]*",black:![01],fen:"[^"]*"\}(?:,\{sol:"[^"]*",black:![01],fen:"[^"]*"\})*\]/);
        if (m) return [...m[0].matchAll(/sol:"([^"]*)"/g)].map(x => x[1]);
      } catch (_) {}
    }
    return null;
  }
  // Videos jeder Länge (3:00–36:20) aus dem Community-Projekt pog5/nealpasswordgame (Mabi19s TAS)
  async function loadYoutube() {
    try {
      const t = await (await fetch('https://raw.githubusercontent.com/pog5/nealpasswordgame/main/password-game-tas.user.js')).text();
      const i = t.indexOf('{"3:00"'), j = t.indexOf('}', i);
      const obj = JSON.parse(t.slice(i, j + 1)), map = {};
      for (const [k, v] of Object.entries(obj)) { const [m, s] = k.split(':').map(Number); map[m * 60 + s] = v.slice(0, 11); }
      return map;
    } catch (_) { return null; }
  }
  const [chessSols, ytMap] = await Promise.all([loadChess(), loadYoutube()]);
  log(chessSols ? `♟️ ${chessSols.length} Schachlösungen gefunden` : '⚠️ Schachlösungen nicht gefunden', chessSols ? 'ok' : 'warn');
  log(ytMap ? `▶️ ${Object.keys(ytMap).length} YouTube-Videos bereit` : '⚠️ YouTube-Liste nicht ladbar', ytMap ? 'ok' : 'warn');

  // ---------- Hilfsrechnungen (genau wie das Spiel) ----------
  const SYM = 'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
  const EL = SYM.map((s, i) => ({ s, n: i + 1 }));
  const EL2 = EL.filter(e => e.s.length === 2), EL1 = EL.filter(e => e.s.length === 1);
  function atomicSum(text) {
    let t = 0;
    for (const list of [EL2, EL1]) for (const e of list) text = text.replaceAll(e.s, () => { t += e.n; return ''; });
    return t;
  }
  const P = /M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})/g;
  function romanVal(e) {
    const t = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1e3 }; let r = 0;
    if (e.includes('CM')) r -= 200; if (e.includes('CD')) r -= 200; if (e.includes('XC')) r -= 20;
    if (e.includes('XL')) r -= 20; if (e.includes('IX')) r -= 2; if (e.includes('IV')) r -= 2;
    for (const c of e) r += t[c]; return r;
  }
  const romanProduct = text => (text.match(P) || []).filter(x => x).reduce((a, x) => a * romanVal(x), 1);
  const digitSum = text => (text.match(/\d/g) || []).reduce((a, d) => a + +d, 0);
  const isPrime = n => { if (n < 2) return false; for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
  const timeStr = () => new Date().toLocaleString('en-US', { hour: 'numeric', minute: 'numeric', hour12: true }).split(' ')[0];
  const fmtDur = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  // ---------- Zustand des Bots ----------
  const S = { sacr: [], yt: null, ytBad: new Set(), moon: null };
  const MOONS = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  const ROMAN_START = new Set(['I', 'V', 'X', 'L', 'C', 'D', 'M']);

  // Passwort zusammenbauen. Liefert {text, extra} oder {err}
  // Erst kompakt (ohne Trenner, damit die Länge ≤ 101 bleibt) versuchen, sonst mit „!“-Trennern
  function compose(all, noTime) {
    const a = composeWith(all, noTime, '');
    if (!a.err) return a;
    const b = composeWith(all, noTime, '!');
    return b.err ? (a.err.startsWith('Uhrzeit') ? a : b) : b;
  }
  function composeWith(all, noTime, J) {
    const on = id => all || reached(id);
    const egg = vm.paulHatched ? '🐔' : (on('egg') ? '🥚' : '');
    const bugs = vm.paulHatched ? '🐛🐛🐛' : '';
    const strong = on('strength') ? '🏋️‍♂️🏋️‍♂️🏋️‍♂️' : '';
    const parts = ['may', 'pepsi'];
    if (on('uppercase')) parts.push('XXXV');
    if (on('captcha')) parts.push(vm.currCaptcha);
    if (on('wordle')) parts.push(vm.wordleAnswer || '');
    if (on('moon-phase')) parts.push(S.moon || (S.moon = MOONS.find(m => test('moon-phase', m)) || '🌕'));
    if (on('geo')) parts.push(vm.currPlace.title.toLowerCase().replace(/\s/g, ''));
    if (on('leap-year')) parts.push('0');
    if (on('chess') && chessSols) parts.push(chessSols[vm.currChessPuzzle]);
    if (on('affirmation')) parts.push('iamloved');
    if (reached('youtube') && S.yt) parts.push('youtu.be/' + S.yt);
    if (on('hex')) parts.push(vm.randomColor.toLowerCase());
    if (reached('time') && !noTime) parts.push(timeStr());
    let base = egg + bugs + strong + '!' + parts.filter(Boolean).join(J) + J;
    // Elemente auf 200 auffüllen
    let adds = '';
    if (on('periodic-table')) {
      const ban = new Set(S.sacr.map(c => c.toLowerCase()));
      const okSym = EL.filter(e => !ROMAN_START.has(e.s[0]) && ![...e.s.toLowerCase()].some(c => ban.has(c)) && !/[A-Z]/.test(e.s.slice(1)))
        .sort((a, b) => b.n - a.n);
      let need = 200 - atomicSum(base);
      if (need < 0) return { err: `Ordnungszahlen schon über 200 (${200 - need})` };
      const two = okSym.filter(e => e.s.length === 2), one = okSym.filter(e => e.s.length === 1);
      if (need >= 2 && !EL2.some(e => base.includes(e.s))) { const f = two.find(e => e.n <= need); if (f) { adds += f.s; need -= f.n; } }
      for (const e of two) while (need >= e.n) { adds += e.s; need -= e.n; }
      while (need > 0) {
        const e = one.find(x => x.n <= need); if (!e) return { err: 'Ordnungszahlen gehen nicht auf' };
        adds += e.s; need -= e.n;
      }
      adds += '!';
      if (atomicSum(base + adds) !== 200) { // Sicherheitsnetz: jedes Element einzeln trennen
        adds = adds.replace(/!/g, '').replace(/([A-Z][a-z]?)/g, '$1!');
      }
      if (atomicSum(base + adds) !== 200) return { err: 'Ordnungszahlen-Summe stimmt nicht' };
    }
    let text = base + adds;
    // Ziffern = 25, Länge = Primzahl und im Passwort
    if (on('number')) {
      const d0 = digitSum(text);
      const filler = r => '9'.repeat(Math.floor(r / 9)) + (r % 9 ? String(r % 9) : '');
      if (!on('include-length')) {
        const r = 25 - d0; if (r < 0) return { err: `Ziffernsumme schon ${d0} > 25` };
        text += (r ? filler(r) + J : '');
      } else {
        let done = null;
        for (let L = G(text).length + 1; L < 400 && !done; L++) {
          if (!isPrime(L)) continue;
          const r = 25 - d0 - digitSum(String(L)); if (r < 0) continue;
          const t2 = text + (r ? filler(r) + '!' : '') + L + J;
          const pad = L - G(t2).length; if (pad < 0) continue;
          done = t2 + '!'.repeat(pad);
        }
        if (!done) {
          // Wann passt die Uhrzeit wieder? (Ziffern ohne Uhrzeit + mind. 2 für die Länge)
          const other = d0 - (reached('time') && !noTime ? digitSum(timeStr()) : 0), budget = 25 - other - 2;
          let next = '';
          for (let m = 1; m <= 120 && !next; m++) {
            const d = new Date(Date.now() + m * 60000);
            const ts = d.toLocaleString('en-US', { hour: 'numeric', minute: 'numeric', hour12: true }).split(' ')[0];
            if (digitSum(ts) <= budget) next = `${ts} (in ${m} min)`;
          }
          return { err: `Uhrzeit ${timeStr()} hat zu viele Ziffern (Summe ${d0} > 25) – weiter um ${next || 'später'}` };
        }
        text = done;
      }
    }
    const up = text.toUpperCase();
    if (S.sacr.some(c => up.includes(c))) return { err: 'Geopferter Buchstabe im Passwort' };
    if (romanProduct(text) !== 35 && on('roman-multiply')) return { err: 'Römische Zahlen ergeben nicht 35' };
    if (on('leap-year') && !test('leap-year', text)) return { err: 'Kein Schaltjahr erkennbar' };
    if (on('periodic-table') && !test('periodic-table', text)) return { err: 'Kein Element-Symbol' };
    if (on('number') && digitSum(text) !== 25) return { err: 'Ziffernsumme stimmt nicht' };
    if (on('atomic-number') && atomicSum(text) !== 200) return { err: 'Ordnungszahlen stimmen nicht' };
    return { text };
  }

  // Formatierung je Zeichen (nur für Regeln, die schon da sind – oder alle im Turbo)
  const LETTER_SIZES = ['28px', '32px', '36px', '42px', '49px', '64px', '81px', '25px', '16px', '12px', '9px', '4px', '1px', '0px'];
  function toDoc(text) {
    const F = { b: reached('bold-vowels'), i: reached('twice-italic'), w: reached('wingdings'), tnr: reached('times-new-roman'),
      ds: reached('digit-font-size'), ls: reached('letter-font-size') };
    const romanAt = new Set();
    for (const m of text.matchAll(P)) if (m[0]) for (let k = 0; k < m[0].length; k++) romanAt.add(m.index + k);
    const seen = {}, content = [];
    let off = 0;
    for (const ch of G(text)) {
      let fam = 'Monospace', size = '28px';
      if (F.w) fam = 'Wingdings';
      if (F.tnr && romanAt.has(off)) fam = 'Times New Roman';
      if (/^[0-9]$/.test(ch) && F.ds) size = (+ch * +ch) + 'px';
      if (/^[a-z]$/i.test(ch) && F.ls) { const k = ch.toLowerCase(); seen[k] = (seen[k] || 0); size = LETTER_SIZES[seen[k]++ % LETTER_SIZES.length]; }
      const marks = [];
      if (F.b && /^[aeiouy]$/i.test(ch)) marks.push({ type: 'bold' });
      if (F.i) marks.push({ type: 'italic' });
      marks.push({ type: 'textStyle', attrs: { fontFamily: fam, fontSize: size } });
      content.push({ type: 'text', text: ch, marks });
      off += ch.length;
    }
    return { type: 'doc', content: [{ type: 'paragraph', content }] };
  }

  // Sichtbar tippen: nur den geänderten Mittelteil neu schreiben, danach exakt formatieren
  async function render(text, animate) {
    const cur = ed.state.doc.textContent;
    if (animate && cur !== text) {
      const a = G(cur), b = G(text);
      let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
      let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
      if (a.slice(p, a.length - s).some(c => c === '🥚' || c === '🐔')) animate = false; // Paul nie anfassen
      if (b.slice(p, b.length - s).join('').includes('youtu') || a.slice(p, a.length - s).join('').includes('youtu')) animate = false; // Link am Stück, sonst lädt YouTube Halbes
      if (animate) {
        const from = 1 + a.slice(0, p).join('').length, to = 1 + a.slice(0, a.length - s).join('').length;
        if (to > from) ed.chain().deleteRange({ from, to }).run();
        let pos = from;
        for (const ch of b.slice(p, b.length - s)) {
          ed.chain().insertContentAt(pos, { type: 'text', text: ch, marks: [{ type: 'textStyle', attrs: { fontFamily: 'Monospace', fontSize: '28px' } }] }).run();
          pos += ch.length;
          await sleep(18);
          if (ed.state.doc.textContent.includes('🔥')) break; // Feuer hat Vorrang
        }
      }
    }
    ed.commands.setContent(toDoc(text), true);
  }

  // Notfall-Fütterung: Paul braucht immer 1–8 Würmer
  function ensureBugs() {
    if (!vm.paulHatched || vm.paulDied) return;
    const t = ed.state.doc.textContent, n = (t.match(/🐛/g) || []).length;
    if (n >= 2) return;
    const at = t.indexOf('🐔'); if (at < 0) return;
    ed.chain().insertContentAt(at + 1 + '🐔'.length, '🐛'.repeat(3 - n)).run();
  }

  // ---------- Hauptschleife ----------
  let running = false, t0 = 0, lastReached = 0, lastErr = '', finished = false;
  async function prepare() {
    // Captcha und Farbe ohne Ziffern wählen, damit die Ziffernsumme Platz hat
    for (let i = 0; i < 300 && /\d/.test(vm.currCaptcha); i++) vm.refreshCaptcha();
    for (let i = 0; i < 5000 && digitSum(vm.randomColor) > 0; i++) vm.refreshColor();
    for (let i = 0; i < 50 && !vm.wordleAnswer; i++) await sleep(100);
  }

  function pickYoutube() {
    const d = vm.randomYoutubeDuration, c = [];
    for (const x of [d, d - 1, d + 1]) if (ytMap && ytMap[x] && !S.ytBad.has(ytMap[x])) c.push(ytMap[x]);
    let uniq = [...new Set(c)].filter(id => romanProduct(id) === 1 && !S.sacr.some(l => id.toUpperCase().includes(l)));
    if (!uniq.length && S.ytBad.size) { S.ytBad.clear(); return pickYoutube(); } // alle durch: nochmal von vorn
    const exact = ytMap && ytMap[d];
    uniq.sort((a, b) => (b === exact) - (a === exact) || digitSum(a) - digitSum(b)); // exakte Länge zuerst, dann wenige Ziffern
    return uniq[0] || null;
  }

  async function doSacrifice(text) {
    const up = text.toUpperCase();
    const order = 'QZJXKWFGVBUPNDCLMORSTAEIY';
    S.sacr = [...order].filter(c => !up.includes(c)).slice(0, 2);
    log(`🗡️ Opfere die Buchstaben ${S.sacr.join(' und ')}`, 'info');
    for (let i = 0; i < 40 && !document.querySelector('.sacrafice-area .letter'); i++) await sleep(100);
    for (const L of S.sacr) {
      const btn = [...document.querySelectorAll('.sacrafice-area .letter')].find(b => b.textContent.trim().toUpperCase() === L);
      if (btn) { btn.click(); await sleep(turbo ? 20 : 300); }
    }
    document.querySelector('.sacrafice-area .sacrafice-btn')?.click();
    await sleep(100);
    if (vm.sacraficedLetters.length !== 2) vm.sacrafice(S.sacr); // Notfall: direkt setzen
  }

  async function finish() {
    const json = ed.getJSON(), text = ed.state.doc.textContent;
    log('🏁 Alle Regeln erfüllt – bestätige das Passwort…', 'ok');
    const yes = document.querySelector('.final-password button');
    if (yes) yes.click(); else vm.setComplete();
    await sleep(300);
    if (!turbo) { // nochmal sichtbar abtippen
      let pos = 1;
      for (const ch of G(text)) {
        ed.chain().insertContentAt(pos, { type: 'text', text: ch }).run(); pos += ch.length; await sleep(10);
      }
    }
    ed.commands.setContent(json, true);
    await sleep(300);
    if (vm.passwordsMatch) {
      finished = true;
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      $('#pwb-time').textContent = sec + ' s 🏆';
      log(`🎉 GESCHAFFT in ${sec} s!`, 'ok');
    } else log('⚠️ Passwort-Bestätigung hat nicht gepasst', 'warn');
  }

  async function loop() {
    await prepare();
    let ytSince = 0;
    while (running && !finished) {
      $('#pwb-time').textContent = ((performance.now() - t0) / 1000).toFixed(1) + ' s';
      $('#pwb-rule').textContent = `Regel ${vm.ruleReached}/${vm.rules.length}`;
      if (vm.paulDied) { log(`💀 ${vm.deathScreenText || 'Paul ist gestorben'} – Seite neu laden und nochmal`, 'err'); break; }
      if (vm.ruleReached !== lastReached) {
        for (let r = lastReached; r < vm.ruleReached; r++) {
          const d = vm.rules[r].desc; log(`📜 Regel ${r + 1}: ${(typeof d === 'function' ? d(vm) : d).replace(/<[^>]+>/g, '').slice(0, 70)}`);
        }
        lastReached = vm.ruleReached;
      }
      const fire = ed.state.doc.textContent.includes('🔥');
      if (fire) log('🧯 Feuer gelöscht!', 'warn');
      // YouTube
      if (reached('youtube') && ytMap) {
        const okYt = Math.abs(vm.randomYoutubeDuration - vm.currYoutubeDuration) <= 1 && vm.currYoutubeId === S.yt;
        const measuredWrong = vm.currYoutubeId === S.yt && vm.currYoutubeDuration > 0 && !okYt; // Länge bekannt, passt nicht → sofort weiter
        if (!S.yt || (!okYt && (measuredWrong || performance.now() - ytSince > 15000))) {
          if (S.yt) { S.ytBad.add(S.yt); log('▶️ Video passt nicht, nächstes…', 'warn'); }
          S.yt = pickYoutube(); ytSince = performance.now();
          if (S.yt) log(`▶️ Video für ${fmtDur(vm.randomYoutubeDuration)}: youtu.be/${S.yt}`, 'info');
          else log('❌ Kein passendes Video gefunden', 'err');
        }
      }
      let c = compose(turbo);
      if (c.err) {
        if (c.err !== lastErr) log('⏳ ' + c.err, 'warn');
        lastErr = c.err;
        const c2 = compose(turbo, true); // ohne Uhrzeit weiter: Paul füttern, Feuer löschen
        if (c2.err) { ensureBugs(); await sleep(200); continue; }
        c = c2;
      } else lastErr = '';
      const want = toDoc(c.text);
      if (JSON.stringify(ed.getJSON()) !== JSON.stringify(want)) await render(c.text, !turbo && !fire);
      // Opfer
      if (reached('sacrafice') && vm.sacraficedLetters.length !== 2) { await doSacrifice(c.text); continue; }
      // Ziel
      if (reached('final') && vm.errorRules.every(i => vm.rules[i].id === 'final')) { await finish(); break; }
      await sleep(turbo ? 15 : 60);
    }
    running = false; $('#pwb-go').textContent = finished ? '✅' : 'Start';
  }

  $('#pwb-go').onclick = () => {
    if (running || finished) return;
    running = true; t0 = performance.now(); $('#pwb-go').textContent = '…';
    log(turbo ? '⚡ Los geht’s (Turbo)!' : '👀 Los geht’s – schau zu!', 'info');
    loop().catch(e => { log('❌ ' + e.message, 'err'); running = false; });
  };
  window.pwbot = { vm, compose, toDoc, start: () => $('#pwb-go').click(), state: S };
  log('Bereit. Drück Start!', 'info');
})();
