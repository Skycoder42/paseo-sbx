# In VS Code öffnen: Umsetzungsplan

> **For agentic workers:** Setze den Plan Task für Task um. Schritte nutzen
> Checkboxen (`- [ ]`) zum Abhaken.

> Grundlage: [MILESTONES.md, M19](../MILESTONES.md#m19--in-vs-code-öffnen),
> [K2](../FEASIBILITY.md#k2--vs-code-in-der-sandbox-öffnen) und
> [K3](../FEASIBILITY.md#k3--andere-editoren), Design E1/E2.
> Kit aus M1–M3 (`sbx-kit/src`), Workspace-Markierung aus M14, Host-Markierung
> `sbx-sandbox` aus M13.
> Warum ein zweites Plugin nötig ist: [Ergebnis Task 0](#ergebnis-task-0) und die
> [Funktionsgrafik](2026-12-19-in-vscode-oeffnen-flaechen.svg).

**Goal:** In jedem Workspace auf einem Sandbox-Host zeigt der Workspace-Header
neben dem eingebauten Editor-Button einen Button „Open in VS Code“. Ein Klick
öffnet VS Code per Remote-SSH auf `<name>.sbx` im Ordner des Workspaces. Bei
lokalen Workspaces gibt es den Button nicht.

**Architecture:**

```text
 App auf dem Mac (ein JS-Kontext für alle Plugin-Clients)
 ┌──────────────────────────────────────────────────────────────────────┐
 │ Client paseo-sbx-sandbox            Client paseo-sbx                 │
 │ (geladen vom Sandbox-Host)          (geladen vom Mac-Host)           │
 │  Header-Button je Workspace  ──►  Brücke auf globalThis  ──► rpc ────┼──┐
 │                              ◄──  { ok } / Fehler / URL              │  │
 └──────────────────────────────────────────────────────────────────────┘  │
 Sandbox: paseo daemon + Plugin aus dem Kit        Mac: paseo daemon + paseo-sbx
          (nur Client, kein Server)                     Server: code --remote … ◄┘
```

- **Sandbox-Plugin** (`sbx-kit/src/paseo-plugin/`, neu, ID
  `paseo-sbx-sandbox`): nur ein Client-Teil. Es registriert für jeden Workspace
  seines Hosts einen Header-Button und schickt beim Klick eine **Aktion** über die
  Brücke. Keine eigene Logik zum Öffnen, kein Server-Teil, keine
  Abhängigkeiten zur Laufzeit außer dem, was Paseo bereitstellt.
- **Brücke** (Absprache zwischen beiden Plugins): Die App wertet die
  Client-Bundles aller Plugins im selben JS-Kontext aus (`Function`-Konstruktor
  bzw. `globalThis.eval`, [Task 0](#ergebnis-task-0)). Das Mac-Plugin legt beim
  Start einen Empfänger unter `globalThis[Symbol.for("paseo-sbx/bridge")]` ab und
  entfernt ihn beim Stoppen. Der Empfänger nimmt versionierte Aktionen an.
- **Empfänger auf dem Mac** (`plugin/`): Der Client-Teil von `paseo-sbx` reicht
  jede Aktion per RPC an seinen Server weiter. Der Server prüft sie und führt sie
  aus, hier: VS Code öffnen. Weitere Aktionen kommen später über denselben Weg.
- **Kit**: Das Kit kopiert das Sandbox-Plugin ins Image und trägt es vor jedem
  Start des Paseo-Daemons in dessen `config.json` ein, mit `pluginsEnabled: true`
  und dem Plugin aktiviert.

**Tech Stack:** TypeScript, React, Paseo Plugin-SDK 0.21.3 (`addHeaderButton`,
`client.paseo.workspaces.list({ subscribe })`, `rpc`, `openExternalUrl`,
`execCommand`), Vitest, oxlint/oxfmt, Docker-Kit (`paseo.dockerfile`,
`paseo.yaml`), bats.

## Global Constraints

- Code-, Log- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte macht der Nutzer.
- Kein Umweg über die `paseo`-CLI oder Dateien im Paseo-Home, wo das SDK reicht.
  Ausnahme: Das Kit schreibt `config.json` vor dem Start des Daemons, weil es
  dann noch kein SDK gibt.
- `sbx`, `paseo`, `ssh`, `code`, `docker`, `dev:reload` und `dev:logs` führt der
  Nutzer aus, nicht der Agent.
- **Sandbox-Plugin minimal:** nur Client, keine Laufzeit-Abhängigkeiten, keine
  Entscheidung außer „welche Workspaces bekommen einen Button“. Alles Prüfen und
  Ausführen passiert auf dem Mac.
- **Der Mac vertraut der Aktion nicht:** Der Server prüft, dass der Host als
  Sandbox markiert ist (`sbx-sandbox`), leitet den Sandbox-Namen selbst daraus
  ab und prüft den Pfad (absolut, ohne `..`). Er startet `code` ohne Shell.
- Ein Ausfall der Brücke oder des Plugins in der Sandbox darf den Paseo-Daemon in
  der Sandbox nicht stoppen: Das Plugin ist **nicht** `required`.
- `npm run check` ist in `plugin/` und `sbx-kit/src/paseo-plugin/` grün, die
  bats-Tests des Kits auch.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Ort | `sbx-kit/src/paseo-plugin/` mit `paseo-plugin.json` (ID `paseo-sbx-sandbox`, `requirements.paseo` wie `paseoVersion` des Kits) und `index.client.tsx`. Im Image unter `/opt/paseo/plugins/paseo-sbx-sandbox`. |
| Aktivieren | Ein Startup-Schritt vor `exec paseo daemon run` führt mit dem Node aus `/opt/paseo/node` ein kleines Skript aus. Es setzt in `$PASEO_HOME/config.json` (Standard `~/.paseo`) `pluginsEnabled: true` und den Eintrag für das Plugin mit `enabled: true`. Andere Einträge bleiben unverändert. Das genaue Format klärt Task 1. |
| Welche Workspaces | Alle Workspaces des Sandbox-Hosts, nicht nur die mit Markierung aus M14: Jeder liegt in der Sandbox, VS Code kann ihn öffnen. Das Plugin beobachtet sie mit `client.paseo.workspaces.list({ subscribe: {} })` und registriert je Workspace einen Button (`id: "open-in-vscode"`). |
| Button | Nur Icon, Titel „Open in VS Code“, Lucide-Icon nach Task 1 (z. B. `SquareCode`). `onPress` gibt das Promise der Aktion zurück; Paseo zeigt damit Warten, verhindert Doppelklicks und meldet Fehler. |
| Brücke | `globalThis[Symbol.for("paseo-sbx/bridge")] = { version: 1, send(action) }`. `send` liefert ein Promise. Fehlt der Empfänger oder hat er eine andere `version`, wirft das Sandbox-Plugin „paseo-sbx is not running on the Mac (or too old)“. Ein Empfänger entfernt nur den Eintrag, den er selbst gesetzt hat. |
| Aktion | `{ type: "open-in-editor", editor: "vscode", hostId, directory }`. `hostId` ist die `serverId` des Sandbox-Hosts, `directory` der Ordner des Workspaces. Woher das Sandbox-Plugin `hostId` kennt, klärt Task 1. |
| Empfänger (Client) | `paseo-sbx` reicht die Aktion unverändert an `sandboxActionRpc` weiter. Ergebnis `{ ok: true }`, `{ ok: false, url }` oder `{ ok: false, message }`. |
| Empfänger (Server) | Host über `context.paseo.hosts.list()` suchen; ohne `sbx-sandbox`-Markierung → Fehler. Dann `code --remote ssh-remote+<name>.sbx <directory>` mit `COMMAND_TIMEOUT_MS`. |
| Fallback | Gibt es `code` nicht (`ENOENT`), antwortet der Server mit `{ ok: false, url: "vscode://vscode-remote/ssh-remote+<name>.sbx<directory>" }`. Der Mac-Client öffnet die URL mit `openExternalUrl`, also auf dem Rechner der App. Andere Fehler von `code` (Exit-Code, Timeout) → kein Fallback, Fehler. |
| Rückmeldung | Erfolg: nichts, VS Code öffnet sich. Fehler: Das Promise schlägt fehl, Paseo zeigt die Meldung am Button. Log auf dem Mac: `paseo-sbx: editor <name>: opened with code`, `… opened via URL`, `… failed (<grund>)`. |
| Sandbox gestoppt | Keine Prüfung, VS Code startet sie über `sbx ssh proxy` selbst ([Ergebnis Task 0](#ergebnis-task-0)). |
| Versionen | Das Sandbox-Plugin hat dieselbe Version wie das Kit. Renovate hebt `requirements.paseo` zusammen mit `paseoVersion` an (wie M8). Ein altes Kit ohne Plugin zeigt keinen Button; ein altes Mac-Plugin ohne Brücke ergibt die Fehlermeldung oben. |
| Werkzeuge | Eigenes `package.json` in `sbx-kit/src/paseo-plugin/` nur mit `devDependencies` (SDK-Typen, TypeScript, Vitest, oxlint, oxfmt) wie in `plugin/`, `npm run check`. Das Image enthält nur `paseo-plugin.json` und `index.client.tsx` (`.dockerignore`). CI prüft beide Plugins. |
| Weitere Editoren | Nicht umgesetzt. `editor` ist schon Teil der Aktion; Abnahme 4 hält fest, welche Editoren gehen (E2). |

## Review Focus

1. **Minimales Sandbox-Plugin:** Nur Client, keine Logik zum Öffnen, keine
   Laufzeit-Abhängigkeiten. Getestet in Task 3.
2. **Mac prüft alles selbst:** Unbekannter oder nicht markierter Host, relativer
   Pfad, `..`, falscher `type` oder `editor` → nichts wird gestartet. Getestet in
   Task 2.
3. **Brücke sauber auf- und abgebaut:** Kein Empfänger nach dem Stoppen, ein
   fremder Eintrag wird nicht entfernt, Versionsprüfung. Getestet in Task 2 und 3.
4. **Buttons folgen den Workspaces:** neuer Workspace → Button, archiviert →
   weg, kein Button doppelt, alle weg beim Stoppen. Getestet in Task 3.
5. **Kit ändert `config.json` nur gezielt:** bestehende Einstellungen bleiben,
   zweimal ausgeführt ergibt dasselbe. Getestet in Task 4.

---

## Umsetzung

### Task 0: Aufruf und Ort prüfen (erledigt)

- [x] Nutzer: `code --remote ssh-remote+<name>.sbx <pfad>` und
  `open "vscode://vscode-remote/ssh-remote+<name>.sbx<pfad>"` von Hand, `code` im
  `PATH` des Daemons, gestoppte Sandbox.
- [x] Agent: Flächen der App für Plugins geprüft.

#### Ergebnis Task 0

**2026-12-20:**

- **Aufruf:** `code --remote …` und die `vscode://`-URL öffnen VS Code im Ordner
  des Workspaces in der Sandbox. Welcher Weg geht, hängt vom Rechner ab; daher
  erst `code`, dann die URL (Entscheidung des Nutzers). Eine gestoppte Sandbox
  startet VS Code beim Verbinden selbst.
- **Header-Buttons nur vom Host des Workspaces:** `buttonMatches` verlangt
  `entry.installation.serverId === serverId` des Workspaces
  (`paseo:packages/app/src/plugins/buttons/model.ts`, v0.18.2, v0.21.3 und
  `main`). Dasselbe gilt für Command Center, Badges, Panels und Composer. Ein
  Header-Button braucht also ein Plugin auf dem Sandbox-Host. Übersicht:
  [Funktionsgrafik](2026-12-19-in-vscode-oeffnen-flaechen.svg).
- **Gemeinsamer JS-Kontext:** Die App wertet jedes Client-Bundle mit dem
  `Function`-Konstruktor (v0.21.3, `uncaught-errors.ts` `evaluatePluginSource`)
  bzw. `globalThis.eval` (v0.18.2, `evaluate.ts`) aus. Alle Plugin-Clients teilen
  sich `globalThis`. Das ist nicht dokumentiert; ändert Paseo es, fällt nur der
  Button aus (Meldung „not running on the Mac“).
- **Kein Plugin-RPC über Hosts:** `getPaseoClient(serverId)` liefert eine
  `PaseoApi` ohne Plugin-RPC (`invokePluginRpc` gibt es nur am `DaemonClient`).
  Deshalb die Brücke im Client.
- **Hinweis:** `plugin/package.json` verlangt SDK 0.21.3, in `node_modules`
  liegt noch 0.18.2. Vor Task 2 `npm ci` in `plugin/`.

### Task 1: Offene Punkte prüfen

- [ ] Nutzer: In einer Sandbox mit Kit `paseo plugin install <ordner>` für ein
  Plugin nur mit `paseo-plugin.json` und `index.client.tsx` (vom Agenten
  vorbereitet, ohne `node_modules`) → läuft es (`paseo plugin ls`)? Danach
  `cat ~/.paseo/config.json` an den Agenten.
- [ ] Nutzer: `paseo plugin remove`, den Eintrag von Hand in `config.json`
  schreiben, Daemon neu starten (`sbx stop`/Start) → lädt der Daemon das Plugin
  beim Start ohne CLI?
- [ ] Agent: Klären, wie das Sandbox-Plugin die `serverId` seines Hosts kennt:
  aus dem Kontext, aus `PaseoWorkspace` oder über `PluginButtonIconProps.host`.
  Falls keins davon geht: Die Aktion trägt `workspaceId`, und der Mac-Server
  sucht den Workspace auf den Sandbox-Hosts (`hosts.client(serverId)`).
- [ ] Agent: Lucide-Icon festlegen.
- [ ] Agent: Ergebnis unten festhalten, Festlegungen „Aktivieren“ und „Aktion“
  nachziehen.

#### Ergebnis Task 1

*Noch offen.*

### Task 2: Empfänger auf dem Mac

**Dateien:** `plugin/shared/sandbox-actions.ts` (neu, Schema und RPC),
`plugin/client/bridge.ts` (neu), `plugin/server/open-in-editor.ts` (neu),
Tests, `plugin/index.client.tsx`, `plugin/index.server.ts`

- [ ] `npm ci` in `plugin/` (SDK 0.21.3).
- [ ] Zod-Schema der Aktion (`type`, `editor`, `hostId`, `directory`) und
  `sandboxActionRpc`.
- [ ] `installBridge(target, send): () => void` legt den Empfänger auf
  `target[Symbol.for("paseo-sbx/bridge")]` ab und gibt das Entfernen zurück
  (nur den eigenen Eintrag). `send` prüft das Schema und ruft `client.rpc`; bei
  `{ ok: false, url }` `openExternalUrl(url)`.
- [ ] `openInEditor(action, deps)`: Host suchen, Markierung, Pfad prüfen,
  `code` starten, `ENOENT` → URL, sonst Fehler. Log und Rückgabe nach den
  Festlegungen.
- [ ] Tests: Brücke setzen, entfernen, fremden Eintrag behalten, Version;
  unbekannter Host, Host ohne Markierung, Pfad relativ oder mit `..`, falscher
  `type`; Argumente exakt; Start gelingt, `ENOENT` → URL, Exit-Code, Timeout.
- [ ] `npm run check`

### Task 3: Sandbox-Plugin

**Dateien:** `sbx-kit/src/paseo-plugin/` (neu): `paseo-plugin.json`,
`index.client.tsx`, `package.json`, `tsconfig.json`, Tests, `.dockerignore` im
Kit-Kontext; CI-Workflow für Plugins

- [ ] Manifest und Werkzeuge nach der Festlegung „Werkzeuge“.
- [ ] `index.client.tsx`: Workspaces des eigenen Hosts beobachten, je Workspace
  einen Header-Button; welche Buttons dazukommen oder wegfallen, entscheidet
  eine reine Funktion `diffButtons(current, wanted)`.
- [ ] `onPress`: Brücke suchen, Version prüfen, `send` aufrufen, Promise
  zurückgeben.
- [ ] Beim Stoppen: Beobachtung beenden, alle Buttons entfernen.
- [ ] Tests: `diffButtons`; fehlende Brücke, falsche Version, Fehler aus `send`;
  Aufräumen.
- [ ] CI: `npm run check` auch für `sbx-kit/src/paseo-plugin/`.
- [ ] `npm run check`

### Task 4: Kit

**Dateien:** `sbx-kit/src/paseo.dockerfile`, `sbx-kit/src/paseo.yaml`,
`sbx-kit/src/files/` (Skript für `config.json`), `sbx-kit/test/`,
`sbx-kit/src/README.md`, Renovate-Konfiguration

- [ ] Dockerfile: Plugin nach `/opt/paseo/plugins/paseo-sbx-sandbox` kopieren.
- [ ] Skript (Node, ohne Abhängigkeiten): `config.json` anlegen oder ergänzen
  nach Task 1. Startup-Befehl ruft es vor `exec paseo daemon run` auf; scheitert
  es, startet der Daemon trotzdem (Meldung auf stderr).
- [ ] Renovate: `requirements.paseo` im Sandbox-Plugin mit `paseoVersion`.
- [ ] bats: Plugin liegt im Layer; Skript auf leere, vorhandene und schon
  ergänzte `config.json` (unverändert beim zweiten Mal); Integration: Daemon
  meldet das Plugin als laufend.
- [ ] README des Kits: Plugin und Abschalten (`paseo plugin disable` wirkt bis
  zum nächsten Start).
- [ ] Nutzer: Kit lokal bauen, Test-Repo darauf zeigen lassen.

### Task 5: Doku

- [ ] `plugin/README.md`: Abschnitt „Open in VS Code“ mit Ablauf, Voraussetzung
  (VS Code mit Remote-SSH, `sbx setup ssh`, Kit mit Plugin) und den
  Fallstricken aus K2.
- [ ] MILESTONES M19: Inkrement auf zwei Plugins umstellen.
- [ ] FEASIBILITY K2: Ergebnis Task 0 und Abnahme 3; K3: Abnahme 4.

## Abnahme

Entspricht der Abnahme von M19. Kit lokal gebaut, ein SBX-Workspace A über das
Plugin angelegt, dazu ein lokaler Workspace L im selben Projekt.

1. In A zeigt der Header neben dem eingebauten Editor-Button „Open in VS Code“.
   Ein Klick öffnet VS Code im Ordner von A in der Sandbox; das integrierte
   Terminal läuft in der Sandbox (`hostname`). *(M19, 1)*
2. In L gibt es den Button nicht. Nach dem Archivieren von A ist sein Button
   weg. *(M19, 2)*
3. Festgehalten in K2: welche Extensions in der Sandbox laufen und welche
   blockiert sind (mindestens ESLint, Prettier, GitLens und eine
   Sprach-Extension für das Test-Repo). *(M19, 3)*
4. Festgehalten in K3: ob Cursor (`cursor --remote ssh-remote+<name>.sbx <pfad>`)
   und Zed (`zed ssh://<name>.sbx/<pfad>`) auf demselben Weg gehen. *(M19, 4)*
5. Ohne `code` im `PATH` öffnet der Klick VS Code über die URL; das Log nennt
   „opened via URL“.
6. Mac-Plugin deaktiviert (`paseo plugin disable paseo-sbx`) → Klick zeigt
   „paseo-sbx is not running on the Mac“, der Daemon in der Sandbox läuft weiter.
7. `paseo --host … plugin ls` in der Sandbox zeigt `paseo-sbx-sandbox` als
   laufend, auch nach einem Neustart der Sandbox.
8. `npm run check` in beiden Plugins und die bats-Tests sind grün.

Nach der Abnahme: Ergebnis in MILESTONES.md bei M19 eintragen, Test-Sandboxes
mit `sbx rm --force` und Test-Hosts mit `paseo host rm` entfernen.
