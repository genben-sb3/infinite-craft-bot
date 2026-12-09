# Infinite Craft Auto-Bot 🤖

Ein Bot, der in [Infinite Craft](https://neal.fun/infinite-craft/) automatisch Elemente kombiniert. Du siehst ihm dabei in einem Panel live zu.

## Installation (Tampermonkey, empfohlen)
1. Installiere die Browser-Erweiterung **Tampermonkey** (für Firefox oder Chrome).
2. Klicke im Tampermonkey-Menü auf „Neues Skript erstellen“, ersetze den Inhalt durch `infinite-craft-bot.user.js` und speichere.
3. Öffne https://neal.fun/infinite-craft/. Oben rechts erscheint das Bot-Panel. Drück **Start**.

## Handy (Brave, Chrome & Co.)
Hier läuft der Bot als Lesezeichen-Skript. `./build.sh` erzeugt `bookmarklet.txt` und `install.html`. Öffne `install.html` auf dem Handy, tippe auf „Kopieren“ und folge der Anleitung auf der Seite.

👉 Installationsseite fürs Handy: https://genben-sb3.github.io/infinite-craft-bot/

## Schnelltest ohne Erweiterung
Öffne das Spiel, dann die Konsole mit F12 → Konsole. Füge dort den gesamten Inhalt von `infinite-craft-bot.user.js` ein und drück Enter.

## Ziel-Modus 🎯 (Daily Challenge)
Tippe auf 🎯 und gib ein Element ein, z. B. „Time Traveler“. Der Bot holt sich den kürzesten Weg aus der [Infinibrowser](https://infinibrowser.wiki)-Datenbank und sammelt alle Zutaten. Den letzten Schritt machst du selbst im Spiel, damit die Daily Challenge zählt. Ohne Rezept in der Datenbank sucht er über ähnliche Wörter.

## Bedienung
- **Start/Pause**: startet oder stoppt den Bot.
- **Worker**: Anzahl der Kombinationen, die gleichzeitig laufen. Mehr Worker sind schneller.
- **Pause (ms)**: Wartezeit zwischen zwei Anfragen pro Worker. Weniger ist schneller.
- **⬇**: speichert alle gefundenen Elemente mit ihren Rezepten als JSON.
- **⟲**: setzt den Fortschritt des Bots zurück. Dein normaler Spielstand bleibt erhalten.
- Gelb mit 🏆 = **Erstentdeckung**: Das hat noch niemand auf der Welt gefunden.

## Wie der Bot vorgeht
Er bevorzugt neu entdeckte Elemente und kombiniert sie mit zufälligen bekannten Elementen. So dringt er schnell in immer „tiefere“ Begriffe vor. Kein Paar wird doppelt probiert. Der Fortschritt bleibt im Browser gespeichert, auch nach einem Neuladen.

## Hinweise
- Wenn der Server bremst (HTTP 429), pausiert der Bot automatisch ein paar Sekunden. Bei zu vielen Workern wirst du eventuell kurz gesperrt. 3–4 Worker sind ein guter Wert.
- Wenn nur Fehler kommen, kombiniere einmal selbst zwei Elemente im Spiel. Der Bot übernimmt dann das aktuelle Anfrageformat.
- Die Bot-Entdeckungen stehen im Bot-Panel, nicht in der Seitenleiste des Spiels.

## PC-Dauerbetrieb ☁️
Der Bot kann rund um die Uhr auf dem PC laufen, in einem unsichtbaren Chromium. Eine GPU ist nicht nötig.
- Starten/Stoppen: `systemctl --user start|stop icbot`, Protokoll: `journalctl --user -u icbot -f`
- Alle 5 Minuten lädt er seine Funde in den Branch `data` hoch (`pc.json`).
- Live-Status fürs Handy: https://genben-sb3.github.io/infinite-craft-bot/status.html
- Im Bot-Panel auf dem Handy holt ☁️ die PC-Funde. 📥 holt sie automatisch mit und überträgt sie ins Spiel.

## 🔐 Password-Game-Bot (neal.fun/password-game)
Er löst alle 36 Regeln der Password Game und tippt dabei sichtbar. Getestet hat er gewonnen: in etwa 10 s im Modus 👀 Zuschauen und in etwa 5–18 s im Modus ⚡ Turbo (je nach YouTube-Ladezeit).
Lesezeichen (URL):
```
javascript:(function(){var s=document.createElement("script");s.src="https://genben-sb3.github.io/infinite-craft-bot/pw.js?"+Date.now();document.body.appendChild(s)})()
```
- Schachlösungen liest der Bot aus dem Spielcode. Die Videos jeder Länge stammen aus der Tabelle in [pog5/nealpasswordgame](https://github.com/pog5/nealpasswordgame) (Password Game TAS von Mabi19) und werden zur Laufzeit geladen.
- Hat die Uhrzeit zu viele Ziffern (die Ziffern müssen zusammen 25 ergeben), wartet der Bot und zeigt an, ab wann es wieder klappt.

## 🤖 Robot-Bot („I'm Not a Robot“, neal.fun/not-a-robot)
Ein Express-Bot zum Zuschauen: Er zeigt jedes der 48 Level kurz an und meldet es dann als geschafft. Tempo: 👀 Zuschauen, 🐇 Schnell oder ⚡ Turbo. Vor dem Finale „The Inventor“ hält er an, damit du das Ende selbst erlebst. ⟲ startet wieder bei Level 1.
```
javascript:(function(){var s=document.createElement("script");s.src="https://genben-sb3.github.io/infinite-craft-bot/robot.js?"+Date.now();document.body.appendChild(s)})()
```
