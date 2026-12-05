# Sturminsel – Battle Royale

Browserspiel (3D, Fortnite-ähnlich, aber eigener Name und eigene Optik). Alles steckt in `public/index.html`. Sprache im Spiel und mit mir: Deutsch.

## Bisher drin (aus dem Chat "Fortnite-ähnliches Spiel")
- Sturmzone, Bots, Loot, Truhen, Bauen
- Shop (Taste B bzw. Knopf "Shop"), Münzen starten jede Runde bei 0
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

## Ablauf bei Änderungen
- Nur `public/index.html` hier im Ordner ändern, dann committen und pushen (Cloudflare veröffentlicht automatisch).
- Danach das Artifact mit denselben Änderungen aktualisieren, damit beide gleich bleiben.
- Zum Testen: lokaler Server über `.claude/launch.json` (python http.server, Port 8123).

## Regeln
- Keine Original-Grafiken, -Skins oder -Namen von Epic Games nachbauen.
- Am PC und am Handy muss es spielbar bleiben.
