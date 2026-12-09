// Infinite Craft Bot – Dauerbetrieb auf dem PC
// Startet einen unsichtbaren Chromium, lädt das Spiel, injiziert den Bot und lässt ihn laufen.
// Alle paar Minuten werden die Funde nach GitHub (Branch "data") hochgeladen, damit
// die Status-Seite und der Bot auf dem Handy sie sehen.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const BOT = path.join(ROOT, 'infinite-craft-bot.user.js');
const PROFILE = path.join(__dirname, 'profile');
const DATA_REPO = path.join(__dirname, 'data-repo');
const CHROME = process.env.ICBOT_CHROME ||
  path.join(process.env.HOME, '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');
const MODE = process.env.ICBOT_MODE || 'collect';
const PUSH_EVERY_MS = 5 * 60 * 1000;      // Funde hochladen
const RELOAD_EVERY_MS = 6 * 3600 * 1000;  // Seite regelmäßig frisch laden (neue Sitzung)
const STALL_MS = 15 * 60 * 1000;          // keine Anfrage so lange (ohne Sperre) → neu laden

const log = (...a) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function openGame(ctx) {
  for (const p of ctx.pages()) await p.close().catch(() => {});
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => {}));   // alert/confirm nie blockieren lassen
  page.on('pageerror', e => { if (!/Turnstile/.test(e.message)) log('Seitenfehler:', e.message); });
  await page.goto('https://neal.fun/infinite-craft/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(() => !!window.IC).catch(() => false)) break;
    await sleep(1500);
  }
  if (!(await page.evaluate(() => !!window.IC).catch(() => false))) throw new Error('Spiel lädt nicht (Cloudflare?)');
  await page.evaluate(m => localStorage.setItem('icbot-mode', m), MODE);
  await page.evaluate(fs.readFileSync(BOT, 'utf8'));
  await page.evaluate(() => window.icbot.ready);           // gespeicherten Fortschritt laden lassen
  await page.evaluate(() => window.icbot.pullPC(true)).catch(() => {}); // eigene letzte Funde zurückholen (falls etwas verloren ging)
  await page.evaluate(() => window.icbot.start());
  const tok = await page.evaluate(() => (window.craftSessionToken || '').length).catch(() => -1);
  log(`Spiel geladen, Bot gestartet (Modus: ${MODE}), Sitzungs-Token: ${tok > 0 ? 'ja' : 'NEIN'} (${tok})`);
  return page;
}

function snapshot(st, pace, db) {
  const items = {};
  for (const n of st.order) {
    const it = st.items[n];
    items[n] = { e: it.emoji, f: it.from, d: !!it.firstDiscovery };
    if (db && typeof db[n] === 'number') items[n].u = db[n]; // Datenbank-Seltenheit mitliefern
  }
  return {
    updated: Date.now(),
    stats: { ...st.stats, items: st.order.length },
    blockedUntil: pace && pace.until > Date.now() ? pace.until : 0,
    recent: st.order.slice(-40).reverse(),
    items,
  };
}

function ensureDataRepo() {
  if (fs.existsSync(path.join(DATA_REPO, '.git'))) return;
  const remote = execFileSync('git', ['-C', ROOT, 'remote', 'get-url', 'origin']).toString().trim();
  fs.mkdirSync(DATA_REPO, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'data'], { cwd: DATA_REPO });
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: DATA_REPO });
}

function push(snap) {
  ensureDataRepo();
  fs.writeFileSync(path.join(DATA_REPO, 'pc.json'), JSON.stringify(snap));
  // Immer nur EIN Commit auf dem data-Branch (force push) – das Repo wächst nicht.
  const git = (...a) => execFileSync('git', a, { cwd: DATA_REPO, stdio: 'pipe' });
  git('checkout', '-q', '--orphan', 'tmp');
  git('add', 'pc.json');
  git('-c', 'user.name=icbot', '-c', 'user.email=icbot@localhost', 'commit', '-q', '-m', 'PC-Bot Funde');
  git('branch', '-q', '-M', 'data');
  git('push', '-q', '-f', 'origin', 'data');
}

(async () => {
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    executablePath: CHROME,
    headless: true,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
    args: ['--disable-blink-features=AutomationControlled', '--disable-gpu'],
    viewport: { width: 1280, height: 800 },
  });
  const quit = async sig => { log(`${sig} – beende`); await ctx.close().catch(() => {}); process.exit(0); };
  process.on('SIGTERM', () => quit('SIGTERM'));
  process.on('SIGINT', () => quit('SIGINT'));
  ctx.on('close', () => { log('Browser wurde geschlossen – beende (systemd startet neu)'); process.exit(1); });
  let page = null, loadedAt = 0, lastReq = -1, lastReqAt = Date.now(), lastPush = 0;
  for (;;) {
    try {
      if (!page || page.isClosed() || Date.now() - loadedAt > RELOAD_EVERY_MS) {
        page = await openGame(ctx); loadedAt = Date.now(); lastReqAt = Date.now();
      }
      // neal.funs Statistik-Puffer läuft im unsichtbaren Browser voll und sprengt den 5-MB-Speicher – leeren
      await page.evaluate(() => {
        let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + (localStorage.getItem(k) || '').length; }
        if (n > 2e6) localStorage.removeItem('PageOS_Kinesis');
      }).catch(() => {});
      const { st, pace, db, sure } = await page.evaluate(() => ({
        st: window.icbot.state(),
        pace: JSON.parse(localStorage.getItem('icbot-pace-v1') || 'null'),
        db: window.icbot.db(),
        sure: window.icbot.sure(),
      }));
      const blocked = pace && pace.until > Date.now();
      if (st.stats.requests !== lastReq) { lastReq = st.stats.requests; lastReqAt = Date.now(); }
      else if (!blocked && Date.now() - lastReqAt > STALL_MS) { log('Bot hängt – lade neu'); page = null; continue; }
      const dbN = Object.keys(db).length, rare = Object.values(db).filter(u => u <= 20).length;
      log(`Elemente ${st.order.length} | Erstentdeckungen ${st.stats.firsts} | Versuche ${st.stats.requests} | DB geprüft ${dbN}, selten ${rare}, Rezepte in Warteschlange ${sure}` +
          (blocked ? ` | gesperrt noch ${Math.round((pace.until - Date.now()) / 60000)} min` : ''));
      if (Date.now() - lastPush > PUSH_EVERY_MS) {
        try { push(snapshot(st, pace, db)); lastPush = Date.now(); log('Funde hochgeladen'); }
        catch (e) { log('Hochladen fehlgeschlagen:', String(e.stderr || e.message).trim()); lastPush = Date.now() - PUSH_EVERY_MS + 60000; }
      }
    } catch (e) {
      log('Fehler:', e.message, '– neuer Versuch in 60s');
      page = null; await sleep(60000);
    }
    await sleep(60000);
  }
})();
