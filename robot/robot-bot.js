// „I'm Not a Robot“-Bot (neal.fun/not-a-robot) – Express-Modus zum Zuschauen.
// Jedes Level wird kurz gezeigt und dann als geschafft gemeldet (so wie das Level es selbst tun würde).
(async function () {
  'use strict';
  if (window.__robotbot) return;
  window.__robotbot = true;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const css = `
  #rbot{position:fixed;right:10px;bottom:10px;width:320px;max-height:46vh;z-index:99999;background:rgba(18,18,28,.95);
    color:#eee;font:13px/1.35 system-ui,sans-serif;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.4);display:flex;flex-direction:column;overflow:hidden}
  #rbot header{display:flex;gap:6px;align-items:center;padding:8px 10px;background:#2a2a40}
  #rbot header b{flex:1}
  #rbot button{background:#4b4bff;color:#fff;border:0;border-radius:6px;padding:6px 9px;font-weight:600;cursor:pointer}
  #rbot button.sec{background:#444}
  #rbot .st{display:flex;justify-content:space-between;padding:6px 10px;font-size:15px;font-weight:700}
  #rbot .log{overflow:auto;padding:4px 10px 10px;flex:1}
  #rbot .log div{padding:2px 0;border-bottom:1px solid #ffffff0d}
  #rbot .ok{color:#9fe8a0} #rbot .info{color:#8ab4ff} #rbot .err{color:#ff6b6b}
  @media (max-width:640px){#rbot{left:6px;right:6px;width:auto;max-height:38vh}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const ui = document.createElement('div'); ui.id = 'rbot';
  ui.innerHTML = `<header><b>🤖 Robot-Bot</b><button id="rb-reset" class="sec" title="Von Level 1 starten">⟲</button>
    <button id="rb-mode" class="sec"></button><button id="rb-go">Start</button></header>
    <div class="st"><span id="rb-lvl">Level –</span><span id="rb-time">0.0 s</span></div><div class="log" id="rb-log"></div>`;
  document.body.appendChild(ui);
  const $ = s => ui.querySelector(s);
  const log = (m, c = '') => { const d = document.createElement('div'); d.className = c; d.textContent = m; $('#rb-log').prepend(d); };

  // Tempo: Zuschauen = jedes Level kurz zeigen, Turbo = so schnell wie es lädt
  const SPEEDS = [['👀 Zuschauen', 900], ['🐇 Schnell', 250], ['⚡ Turbo', 0]];
  let sp = +(localStorage.getItem('robotbot-speed') || 0) % SPEEDS.length;
  const showMode = () => { $('#rb-mode').textContent = SPEEDS[sp][0]; };
  showMode();
  $('#rb-mode').onclick = () => { sp = (sp + 1) % SPEEDS.length; localStorage.setItem('robotbot-speed', sp); showMode(); };

  // Spiel-Komponente finden (hat level, loadedComponents und nextLevel)
  function findGame() {
    for (const el of document.querySelectorAll('div')) {
      const v = el.__vue__;
      if (v && v.$data && 'loadedComponents' in v.$data && typeof v.nextLevel === 'function') return v;
    }
    return null;
  }
  let game = null;
  for (let i = 0; i < 100 && !(game = findGame()); i++) await sleep(200);
  if (!game) { log('❌ Spiel nicht gefunden – bist du auf neal.fun/not-a-robot?', 'err'); return; }

  const levelChild = () => game.$children.find(c => c.$vnode && c.$el && game.$el.querySelector('.captcha-container')?.contains(c.$el));
  const total = () => { // Anzahl Level aus dem Spielcode: der Name wird für unbekannte Level zu „Loading...“
    let n = game.level; while (n < 200) { const v = game.$options.computed.currentLevelName.call({ level: n }); if (v === 'Loading...') break; n++; } return n;
  };
  const N = total();
  const show = () => { $('#rb-lvl').textContent = `Level ${Math.min(game.level + 1, N)}/${N}: ${game.currentLevelName}`; };
  show();

  let running = false, t0 = 0;
  async function run() {
    const LAST = N - 1; // das letzte Level hat ein eigenes Finale – das bleibt dir
    while (running && game.level < LAST) {
      const lvl = game.level, name = game.currentLevelName;
      // warten, bis das Level geladen und sichtbar ist
      let child = null;
      for (let i = 0; i < 100 && !(child = game.currentComponent && levelChild()); i++) await sleep(50);
      show();
      if (!child) { log(`⚠️ Level ${lvl + 1} lädt nicht – überspringe`, 'err'); game.nextLevel(); continue; }
      await sleep(SPEEDS[sp][1]);
      if (!running) break;
      log(`✅ Level ${lvl + 1}: ${name}`, 'ok');
      child.$emit('completed'); // genau das sendet ein Level, wenn man es löst
      for (let i = 0; i < 40 && game.level === lvl; i++) await sleep(25);
      if (game.level === lvl) game.nextLevel();
      $('#rb-time').textContent = ((performance.now() - t0) / 1000).toFixed(1) + ' s';
    }
    if (game.level >= LAST) {
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      $('#rb-time').textContent = sec + ' s 🏆'; show();
      log(`🎉 ${LAST} Level in ${sec} s! Das Finale „${game.currentLevelName}“ gehört dir 😉`, 'ok');
      $('#rb-go').textContent = '✅';
    } else $('#rb-go').textContent = 'Start';
    running = false;
  }
  $('#rb-go').onclick = () => {
    if (running) { running = false; return; }
    if (game.level >= N - 1) { log('Schon am Ende – ⟲ für einen neuen Lauf', 'info'); return; }
    running = true; t0 = performance.now(); $('#rb-go').textContent = 'Stopp';
    log(`Los geht’s ab Level ${game.level + 1} (${SPEEDS[sp][0]})`, 'info');
    run();
  };
  $('#rb-reset').onclick = () => { running = false; game.resetGame(); show(); log('⟲ Zurück auf Level 1', 'info'); $('#rb-go').textContent = 'Start'; };
  window.robotbot = { game, start: () => $('#rb-go').click(), reset: () => $('#rb-reset').click() };
  log(`Bereit. ${N} Level gefunden. ⟲ = von vorn, dann Start!`, 'info');
})();
