#!/usr/bin/env bash
# Baut bookmarklet.txt + install.html aus infinite-craft-bot.user.js
set -e
cd "$(dirname "$0")"
B=/tmp/icbuild; mkdir -p $B
[ -d $B/node_modules/terser ] || (cd $B && npm init -y >/dev/null && npm i terser@5 >/dev/null)
$B/node_modules/.bin/terser infinite-craft-bot.user.js -c -m -o $B/min.js
node -e '
const fs=require("fs");const c="try{"+fs.readFileSync(process.argv[1],"utf8").trim().replace(/;$/,"")+"}catch(e){alert(\"Bot-Fehler: \"+e.message)}";
fs.writeFileSync("bot.js",c);
const loader="javascript:(function(){var s=document.createElement(\"script\");s.src=\"https://genben-sb3.github.io/infinite-craft-bot/bot.js?\"+Date.now();s.onerror=function(){alert(\"Bot konnte nicht geladen werden\")};document.body.appendChild(s)})()";
fs.writeFileSync("loader.txt",loader);
if(c.includes("\n"))throw new Error("Zeilenumbruch im minifizierten Code");
const bm="javascript:"+encodeURIComponent(c);
fs.writeFileSync("bookmarklet.txt",bm);
const esc=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;");
fs.writeFileSync("install.html",`<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Infinite Craft Bot installieren</title>
<style>body{font:16px/1.5 system-ui;margin:16px;max-width:640px;background:#12121c;color:#eee}
button{font-size:18px;padding:12px 18px;border:0;border-radius:10px;background:#4b4bff;color:#fff;width:100%}
textarea{width:100%;height:90px;font-size:11px;background:#222;color:#aaa;border-radius:8px}
li{margin:8px 0} code{background:#333;padding:1px 5px;border-radius:4px} .ok{color:#9fe8a0}</style>
<h2>🤖 Infinite Craft Bot – Handy</h2>
<p><button id="c">📋 Bot-Code kopieren</button></p><p id="m"></p>
<textarea id="t" readonly>${esc(loader)}</textarea>
<p style="font-size:13px;color:#999">Kurzer Lade-Code (${loader.length} Zeichen), er holt den Bot jedes Mal frisch von GitHub. Falls das nicht klappt, gibt es den <a style="color:#8ab4ff" href="bookmarklet.txt">vollständigen Code</a>.</p>
<ol>
<li>Tippe auf <b>⋮ / Menü → ☆ (Lesezeichen hinzufügen)</b>, damit diese Seite ein Lesezeichen wird.</li>
<li>Öffne <b>Lesezeichen</b>, halte das neue Lesezeichen gedrückt und wähle <b>Bearbeiten</b>.</li>
<li>Name: <code>icbot</code>. Lösche die URL komplett und <b>füge den kopierten Code ein</b>. Speichern.</li>
<li>Öffne <b>neal.fun/infinite-craft</b> und warte, bis das Spiel geladen ist.</li>
<li>Tippe oben in die Adressleiste, gib <code>icbot</code> ein und wähle den <b>Lesezeichen-Vorschlag</b> (mit ☆), <u>nicht</u> die Suche.</li>
<li>Unten erscheint das Bot-Panel → <b>Start</b> 🚀</li>
</ol>
<script>c.onclick=async()=>{try{await navigator.clipboard.writeText(t.value)}catch(e){t.select();document.execCommand("copy")}
m.innerHTML="<span class=ok>✅ Kopiert! ("+t.value.length+" Zeichen)</span>"}</script>`);
console.log("bookmarklet:",bm.length,"Zeichen");' $B/min.js
cp install.html index.html
