# Sturminsel – Battle Royale

Browserspiel (3D, Fortnite-ähnlich, aber eigener Name und eigene Optik). Alles steckt in `public/index.html`. Sprache im Spiel und mit mir: Deutsch.

## Bisher drin (aus dem Chat "Fortnite-ähnliches Spiel")
- Sturmzone, Bots, Loot, Truhen, Bauen
- Shop (Taste B bzw. Knopf "Shop"). Münzen bleiben dauerhaft (seit 19.12.2026): 50 pro Abschuss, Anzeige klein oben rechts unter der Karte (`#coins`). Gespeichert als `save.coinsGot` und `save.coinsSpent` (Kontostand = verdient minus ausgegeben, beim Abgleich jeweils das Maximum)
- Münz-Skins (`buy: Preis` in SKINS, gekauft in `save.bought`): kaufbar im Hauptmenü über den Knopf „Skin-Shop“ (`#sshop`) und im Shop während der Runde, danach für immer freigeschaltet. 38 Stück von 300 bis 25000 Münzen, darunter „Dauerfeuer-Dora“ (7500, SCAR mit unendlich Munition über `endless:true`) (seit 20.12.2026 die 31 neuen im Block „Noch mehr Münz-Skins“ über die Hilfsfunktion `buy`)
- 29 Waffen inkl. Spitzhacke
- Häuser, Schiffe, Zelte, Klippen, automatischer Gleiter
- Freischaltbare eigene Skins, Fortschritt im Browser gespeichert
- Steuerung für PC und Handy

## Wo das Spiel liegt
- **Live: https://sturminselroyale.de** (seit 05.12.2026)
- GitHub (öffentlich): https://github.com/GET-inc/sturminsel, Zweig `main`
- claude.ai-Artifact (öffentlich): https://claude.ai/artifact/G3qgDa4LEq8jFdPqc69JMs
- Cloudflare Workers (statische Seite): mit dem GitHub-Repo verbunden, Deploy-Befehl `npx wrangler deploy`, Einstellungen in `wrangler.jsonc` (liefert nur den Ordner `public` aus). Live: https://sturminsel.g-etlender.workers.dev
- Domain: sturminselroyale.de, gekauft bei INWX am 05.12.2026; Nameserver bei INWX auf Cloudflare umgestellt (brenna.ns.cloudflare.com, hal.ns.cloudflare.com); sturminselroyale.de und www.sturminselroyale.de sind im Worker `sturminsel` als Custom Domains eingetragen

## Konten und Spielstand (seit 05.12.2026)
- Server-Funktion: `src/worker.js` (alles unter `/api/*`), Rest kommt aus `public/`.
- Datenbank: Cloudflare D1 `sturminsel` (ID b99edcf9-bcac-49aa-997c-a18166ea8132, Speicherort EU). Tabellen legt der Worker selbst an.
- Anmelden mit Spielername + Passwort (PBKDF2) oder mit Google (nur anonyme Google-Kennung, Scope `openid`).
- Google braucht `GOOGLE_CLIENT_ID` (in `wrangler.jsonc` unter `vars`) und das Secret `GOOGLE_CLIENT_SECRET` bei Cloudflare (beides eingerichtet).
- Google Cloud Projekt `sturminsel`, App „Sturminsel Royale“, Status „In Produktion“. Branding verlinkt Startseite und https://sturminselroyale.de/datenschutz.html (Seite muss existieren!).
- Spielstand: localStorage bleibt, bei Anmeldung wird mit dem Server abgeglichen (Zähler: Maximum, Rekorde: bester Wert).
- Im claude.ai-Artifact und als lokale Datei ist das Konto-Menü ausgeblendet (kein Server).
- Punkte pro Runde: Platz bis 70 + Abschüsse bis 30, mal Schwierigkeit (Easy ×0,5, Leicht ×0,75, Mittel ×1, Schwer ×1,5, Extrem schwer ×2), also höchstens 200. Server-Filter in `src/worker.js` entsprechend 0 bis 200.
- Rangliste: Knopf „Rangliste“ im Menü, Server `GET /api/rangliste?nach=siege|abschuesse|punkte|schnell` (öffentlich, beste 50 + eigener Platz). Werte kommen aus `progress.data`; unplausible Spielstände (mehr Siege als Runden, mehr als 100 Abschüsse pro Runde) werden ausgefiltert. Ohne Server zeigt sie nur die eigenen Werte vom Gerät.
- Gegnerzahl: im Menü „Wie viele Gegner?“ 40, 60, 80, 100 oder Zufall (`save.foes`, 0 = Zufall). Punkte rechnen mit der gewählten Zahl.
- Schwierigkeit: Easy bis Extrem schwer oder Zufall (`save.level`, -1 = Zufall, gezogene Stufe in `roundLevel`, danach richten sich Leben, Schaden und Punkte).
- Spielmodus (seit 21.12.2026): im Menü „Welcher Spielmodus?“ (`save.mode`, `MODES`, Runde in `modeN`; Knopf „Zufall“ = `save.mode` `zufall`, `rollMode` lost beim Start aus): Alle gegen alle (`solo`, wie bisher), Team gegen Team (`team`, Blau gegen Rot, 15 gegen 15, 20 oder 25 oder Zufall – im Menü wählbar, `save.teamPlus` 0/5/10/-1, `pickPlus`, Rot = `foeN-TEAM` –, Sturm an, beim Absprung/Gleiten kein Schießen; beide Teams haben dieselbe Waffenmischung (`gunOrder`); scheidest du aus, geht das Spiel weiter und du schaust einem Mitspieler zu (`spec`, `watch`), Tippen/Klicken wechselt die Figur (`nextSpec`), Steuerknöpfe, Leben und Waffen sind dann ausgeblendet (`body.spect`), bis ein Team keinen mehr hat; Knopf „Raum verlassen“ (`#leave`) unten links führt zurück zum Menü), Bosskampf (`boss`, du + 10 oder 15 Mitspieler, im Menü wählbar (`save.allies`, `pickAllies`; bei 15 hat der Riese 20 % mehr Leben und Schaden, `bossPow`), mit verschiedenen Waffen wie bei Team, über die ganze Insel verteilt gestartet gegen den Sturmkoloss (nur einige Mutige, `brave`, gehen auf ihn los, die anderen laufen herum und schießen nur in Reichweite): 5× groß, Leben mindestens 50× Stufe und so viel, dass deine Skin-Waffe ca. 18 s Dauerfeuer braucht (mit 70 % also ca. 26 s) (`bossLife`), Sturmblaster mit Explosionsschüssen, wechselt unter 14 m zur Riesenaxt, Stampf-Druckwelle, bekommt nur 70 % des Schadens, Lebensbalken zeigt Prozent und blitzt bei deinen Treffern weiß auf, kein Sturm), Fußball (`fussball`, 3 gegen 3 plus je ein Torwart (`keeper`, `keeperAI`, unverwundbar: bleibt im Strafraum, fängt mit der Hand und springt, nur im Strafraum, passt dann zu dem Mitspieler, der am freiesten steht (größter Abstand zu Gegnern, vorne zählt etwas mehr): nah flach, weit im Bogen, `keeperPass`) auf einem Spielfeld 96×60 m (`FX`/`FZ`), dort kein Bauen; wer den Ball berührt, hat ihn am Fuß (`foot.owner`), bis er schießt oder ein Gegner ihn wegschnappt; solange zeigt eine weiße Linie die Flugbahn; auch Bots führen den Ball am Fuß, dribbeln nach vorne und schießen aufs Tor (`botShoot`: ca. 45 % gute Schüsse in die Ecke, Rot schneller als Blau, der Rest schwächer auf den Torwart zu; der Torwart stellt sich in die Schussbahn), man kann ihnen den Ball abnehmen; E bzw. Knopf „Kick“ schießt den Ball, Q bzw. Knopf „Pass“ passt zum Mitspieler, auf den man zielt (`pass`, `passTo`; Bots passen sich nach 0,2–0,7 s am Ball, bei Gegnern unter 6 m noch schneller (Meldung „… passt sich den Ball zu“ und blaue/rote Passlinie für 0,8 s; Nahkampf-Bots jagen niemanden, solange sie den Ball haben) gegenseitig und dir zu, Mitspieler laufen sich dafür schräg vorne frei), Leertaste bzw. „Sprung“ mit Ball = Hochschuss (`lob`), wer zuerst 3 Tore hat oder nach 5 Minuten vorne liegt, gewinnt, Ausgeschaltete kommen nach 3 s wieder). Teams über `team` (0 = dein Team) und `friends()`, kein Eigenbeschuss. Punkte, Rekorde und Siege zählen nur bei Alle gegen alle; in den anderen Modi zählen Abschüsse/Münzen (Fußball höchstens 20 belohnte pro Spiel), Siegprämie 100 Münzen (Boss 200), `save.played` zählt mit.
- Bots bleiben nicht in Häusern stecken: kommen sie 2× 5 s lang keine 5 m voran, laufen sie 3 s lang durch Wände 16 m weit weg (`stuckT`, `ghost`, `ghostT`).
- Landschaft: im Menü „Welche Landschaft?“ Normal, Eis, Wüste, Wald oder Zufall (`save.land`, `LANDS` in `public/index.html`: Farben, Bäume/Kakteen, Büsche, Kartenfarbe).
- Lokal testen mit Server: `.claude/launch.json` → `sturminsel-worker` (wrangler dev, Port 8787).

## Ablauf bei Änderungen
- Nur `public/index.html` hier im Ordner ändern, dann committen und pushen (Cloudflare veröffentlicht automatisch).
- Danach das Artifact mit denselben Änderungen aktualisieren, damit beide gleich bleiben.
- Versionsanzeige im Menü (`#ver` unter der Überschrift) bei jeder Änderung auf Datum und Uhrzeit (deutsche Zeit) setzen, damit man sieht, ob die neue Version geladen ist.
- `public/_headers` sorgt dafür, dass Browser die Seite immer neu prüfen (no-cache).
- Zum Testen: lokaler Server über `.claude/launch.json` (python http.server, Port 8123).

## Regeln
- Keine Original-Grafiken, -Skins oder -Namen von Epic Games nachbauen.
- Am PC und am Handy muss es spielbar bleiben.
