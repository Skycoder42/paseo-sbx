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
| Ort | `sbx-kit/src/paseo-plugin/` mit `paseo-plugin.json` (ID `paseo-sbx-sandbox`, `requirements.paseo` wie `paseoVersion` des Kits), `index.client.ts` (kein JSX nötig) und `client/open-in-vscode.ts`. Im Image unter `/opt/paseo/plugins/paseo-sbx-sandbox`. |
| Aktivieren | Vor `exec paseo daemon run` setzt `paseo daemon config set pluginsEnabled true` den Schalter; fehlt `config.json`, schreibt Paseo dabei seinen eigenen Standard (Review: keine Kopie der Standardwerte im Kit, sonst wäre ohne `relay.enabled` das Relay an). Danach setzt `/opt/paseo/enable-plugin.mjs` (Node aus `/opt/paseo/node`) in `$PASEO_HOME/config.json` (Standard `~/.paseo`) `plugins["paseo-sbx-sandbox"] = { source: "directory", path: "/opt/paseo/plugins/paseo-sbx-sandbox", enabled: true }`; `daemon config set` lehnt einzelne Schlüssel unter `plugins` ab und könnte nur das ganze Objekt ersetzen. Andere Einträge bleiben unverändert; ohne Änderung schreibt das Skript nicht. Kein reines JSON (z. B. Kommentare) → Datei bleibt, Meldung auf stderr, Daemon startet ohne Plugin. |
| Welche Workspaces | Alle Workspaces des Sandbox-Hosts, nicht nur die mit Markierung aus M14: Jeder liegt in der Sandbox, VS Code kann ihn öffnen. Das Plugin beobachtet sie mit `client.paseo.workspaces.list({ subscribe: {} })` und registriert je Workspace einen Button (`id: "open-in-vscode"`). |
| Button | Nur Icon, Titel „Open in VS Code“, Lucide-Icon `SquareCode`. `onPress` gibt das Promise der Aktion zurück; Paseo zeigt damit Warten, verhindert Doppelklicks und meldet Fehler. |
| Brücke | `globalThis[Symbol.for("paseo-sbx/bridge")] = { version: 1, send(action) }`. `send` liefert ein Promise. Fehlt der Empfänger oder hat er eine andere `version`, wirft das Sandbox-Plugin „paseo-sbx is not running on the Mac (or too old)“. Ein Empfänger entfernt nur den Eintrag, den er selbst gesetzt hat. |
| Aktion | `{ type: "open-in-editor", editor: "vscode", workspaceId }`. Das Sandbox-Plugin kennt seine `serverId` nicht ([Ergebnis Task 1](#ergebnis-task-1)); der Mac sucht den Workspace selbst und nimmt Ordner und Sandbox-Namen von Paseo, nicht aus der Aktion. |
| Empfänger (Client) | `paseo-sbx` reicht die Aktion unverändert an `sandboxActionRpc` weiter. Ergebnis `{ ok: true }`, `{ ok: false, url }` oder `{ ok: false, message }`. |
| Empfänger (Server) | Alle Hosts mit `sbx-sandbox`-Markierung, die online sind, parallel nach dem Workspace fragen (`hosts.client(serverId).workspaces.ref(id).refresh()`); der erste in der Liste, der ihn hat, gilt. Keiner → Fehler. Ordner `workspaceDirectory`, sonst `projectRootPath`. Dann `code --remote ssh-remote+<name>.sbx <ordner>` mit `COMMAND_TIMEOUT_MS`. |
| Fallback | Gibt es `code` nicht (`ENOENT`), antwortet der Server mit `{ ok: false, url: "vscode://vscode-remote/ssh-remote+<name>.sbx<directory>" }`. Der Mac-Client öffnet die URL mit `openExternalUrl`, also auf dem Rechner der App. Andere Fehler von `code` (Exit-Code, Timeout) → kein Fallback, Fehler. |
| Rückmeldung | Erfolg: nichts, VS Code öffnet sich. Fehler: Das Promise schlägt fehl, Paseo zeigt die Meldung am Button. Log auf dem Mac: `paseo-sbx: editor <name>: opened with code`, `… opened via URL`, `… failed (<grund>)`. |
| Sandbox gestoppt | Keine Prüfung, VS Code startet sie über `sbx ssh proxy` selbst ([Ergebnis Task 0](#ergebnis-task-0)). |
| Versionen | Das Sandbox-Plugin hat dieselbe Version wie das Kit. Renovate hebt `requirements.paseo` zusammen mit `paseoVersion` an (wie M8). Ein altes Kit ohne Plugin zeigt keinen Button; ein altes Mac-Plugin ohne Brücke ergibt die Fehlermeldung oben. |
| Werkzeuge | Eigenes `package.json` in `sbx-kit/src/paseo-plugin/` nur mit `devDependencies` (SDK-Typen, TypeScript, Vitest, oxlint, oxfmt) wie in `plugin/`, `npm run check`. Das Dockerfile kopiert nur `paseo-plugin.json`, `index.client.ts` und `client/open-in-vscode.ts`; `.dockerignore` hält `node_modules` aus dem Kontext. `plugin.yml` prüft beide Plugins (Matrix), `renovate/sbx` startet auch `plugin.yml`. Die Tests in `plugin/` lassen den Sender des Sandbox-Plugins gegen die Brücke laufen. |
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
  lag noch 0.18.2; der Nutzer hat `npm ci` ausgeführt.

### Task 1: Offene Punkte prüfen

- [x] ~~Nutzer: Installation und `config.json` von Hand prüfen~~ – entfällt nach
  Entscheidung des Nutzers; Abnahme 7 prüft es.
- [x] Agent: Klären, wie das Sandbox-Plugin die `serverId` seines Hosts kennt.
- [x] Agent: Lucide-Icon festlegen.
- [x] Agent: Ergebnis unten festhalten, Festlegungen „Aktivieren“ und „Aktion“
  nachziehen.

#### Ergebnis Task 1

**2026-12-20** (aus Quellen und Typen von Paseo 0.21.3, nicht in einer Sandbox
geprüft):

- **Eintrag in `config.json`:** `plugins.<id> = { source: "directory", path,
  enabled?, required? }`, streng geprüft
  (`paseo:packages/protocol/src/plugin-config.ts`,
  `packages/server/src/server/persisted-config.ts`). Der Daemon liest ihn beim
  Start; von Hand geänderte Einträge lädt er erst beim nächsten Start.
- **Fehlende `config.json`:** Der Daemon schreibt dann
  `DEFAULT_PERSISTED_CONFIG` (`version`, `daemon.listen`, `daemon.cors`,
  `daemon.relay.enabled: false`, `app.baseUrl`). Ohne `relay.enabled` schaltet er
  das Relay ein (`relayOptInDefault` in `config.ts`). `paseo daemon config set`
  liest mit `defaultsIfMissing: true` und schreibt diesen Standard mit; das Kit
  nutzt es dafür (`packages/cli/src/commands/daemon/config.ts`). Einzelne
  Schlüssel unter `plugins` kann der Befehl nicht setzen („Replace its containing
  object with JSON for dynamic keys“).
- **Ohne `node_modules`:** Der Compiler bündelt im Speicher (`write: false`) und
  behandelt `@getpaseo/plugin/*`, React und zod als vom Host bereitgestellt. Das
  Sandbox-Plugin importiert zur Laufzeit gar nichts (nur `import type`). Der
  Ordner im Image darf root gehören und schreibgeschützt sein.
- **`serverId` des eigenen Hosts:** nicht erreichbar. `PaseoWorkspace`
  (`WorkspaceDescriptorPayload`) hat kein Host-Feld, `client.paseo` hat keine
  Abfrage dafür, `host.id` gibt es nur in Props von Komponenten. Deshalb trägt
  die Aktion nur `workspaceId` (Ausweg aus dem Plan); das ist auch sicherer, weil
  der Mac Ordner und Sandbox-Namen nicht von der Sandbox übernimmt.
- **Updates der Workspaces:** `workspaces.list({ subscribe: {} })` liefert
  `subscription.subscribe({ snapshot, update })`; `update` bekommt
  `workspace_update` mit `upsert` (Workspace) oder `remove` (`id`).
- **Icon:** `SquareCode` (Lucide).

### Task 2: Empfänger auf dem Mac

**Dateien:** `plugin/shared/sandbox-actions.ts` (neu, Schema und RPC),
`plugin/client/bridge.ts` (neu), `plugin/server/open-in-editor.ts` (neu),
Tests, `plugin/index.client.tsx`, `plugin/index.server.ts`,
`plugin/vitest.config.mts` (Tests in `client/`)

- [x] `npm ci` in `plugin/` (SDK 0.21.3).
- [x] Zod-Schema der Aktion (`type`, `editor`, `workspaceId`) und
  `sandboxActionRpc`.
- [x] `installBridge(target, send): () => void` legt den Empfänger auf
  `target[Symbol.for("paseo-sbx/bridge")]` ab und gibt das Entfernen zurück
  (nur den eigenen Eintrag). `send` prüft das Schema und ruft `client.rpc`; bei
  `{ ok: false, url }` `openExternalUrl(url)`.
- [x] `openInEditor(action, deps)`: Host suchen, Markierung, Pfad prüfen,
  `code` starten, `ENOENT` → URL, sonst Fehler. Log und Rückgabe nach den
  Festlegungen.
- [x] Tests: Brücke setzen, entfernen, fremden Eintrag behalten, Version;
  unbekannter Host, Host ohne Markierung, Pfad relativ oder mit `..`, falscher
  `type`; Argumente exakt; Start gelingt, `ENOENT` → URL, Exit-Code, Timeout.
- [x] `npm run check`

### Task 3: Sandbox-Plugin

**Dateien:** `sbx-kit/src/paseo-plugin/` (neu): `paseo-plugin.json`,
`index.client.ts`, `client/open-in-vscode.ts`, `package.json`, `tsconfig.json`,
Tests, `.dockerignore` im Kit-Kontext; `plugin.yml`, `pr.yml`

- [x] Manifest und Werkzeuge nach der Festlegung „Werkzeuge“.
- [x] `index.client.ts`: Workspaces des eigenen Hosts beobachten, je Workspace
  einen Header-Button; welche Buttons dazukommen oder wegfallen, entscheidet
  eine reine Funktion `diffButtons(current, wanted)`.
- [x] `onPress`: Brücke suchen, Version prüfen, `send` aufrufen, Promise
  zurückgeben.
- [x] Beim Stoppen: Beobachtung beenden, alle Buttons entfernen.
- [x] Tests: `diffButtons`; fehlende Brücke, falsche Version, Fehler aus `send`;
  Aufräumen.
- [x] CI: `npm run check` auch für `sbx-kit/src/paseo-plugin/`.
- [x] `npm run check`

### Task 4: Kit

**Dateien:** `sbx-kit/src/paseo.dockerfile`, `sbx-kit/src/paseo.yaml`,
`sbx-kit/src/files/enable-plugin.mjs`, `sbx-kit/test/unit/enable-plugin.bats`
(neu), `descriptor.bats`, `image.bats`, `integration/daemon.bats`,
`sbx-kit/src/README.md`, `renovate.json`

- [x] Dockerfile: Plugin nach `/opt/paseo/plugins/paseo-sbx-sandbox` kopieren.
- [x] Skript (Node, ohne Abhängigkeiten): `config.json` anlegen oder ergänzen
  nach Task 1. Startup-Befehl ruft es vor `exec paseo daemon run` auf; scheitert
  es, startet der Daemon trotzdem (Meldung auf stderr).
- [x] Renovate: `requirements.paseo` im Sandbox-Plugin mit `paseoVersion`.
- [x] bats: Plugin liegt im Layer; Skript auf leere, vorhandene und schon
  ergänzte `config.json` (unverändert beim zweiten Mal); Integration: Daemon
  meldet das Plugin als laufend.
- [x] README des Kits: Plugin und Abschalten (`paseo plugin disable` wirkt bis
  zum nächsten Start).
- [x] Nutzer: Kit lokal bauen, Test-Repo darauf zeigen lassen.

### Task 5: Doku

- [x] `plugin/README.md`: Abschnitt „Open in VS Code“ mit Ablauf, Voraussetzung
  (VS Code mit Remote-SSH, `sbx setup ssh`, Kit mit Plugin) und den
  Fallstricken aus K2.
- [x] MILESTONES M19: Inkrement auf zwei Plugins umstellen.
- [x] FEASIBILITY K2: Ergebnis Task 0.
- [x] FEASIBILITY K2: Abnahme 3; K3: Abnahme 4 (nicht getestet).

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
   laufend, auch nach einem Neustart der Sandbox; `~/.paseo/config.json` in der
   Sandbox hat `daemon.relay.enabled: false` (ersetzt die Prüfungen aus Task 1).
8. `npm run check` in beiden Plugins und die bats-Tests sind grün.

### Ergebnis Abnahme

**2026-12-20** (Nutzer, Kit lokal gebaut):

1. Funktioniert. Beim ersten Öffnen eines Workspaces der Sandbox fragt die App
   „Allow plugin in this app?“ für `paseo-sbx-sandbox` auf dem Host der Sandbox.
   Grund: Die App fragt einmal je `(serverId, pluginId)` und speichert die
   Antwort in der App (`paseo:packages/app/src/plugins/execution-approval/store.ts`,
   v0.21.3). Jede neue Sandbox ist ein neuer Host, also eine Frage je Sandbox.
   Kein Plugin kann die Freigabe vorab erteilen; global abschalten lässt sie sich
   nur über **Settings → General → Run plugins without asking** (gilt für alle
   Hosts). In `plugin/README.md` dokumentiert.
2. Korrekt.
3. Alle getesteten Extensions laufen in der Sandbox.
4. Nicht getestet (Entscheidung des Nutzers, nicht relevant). K3 bleibt bei der
   Vermutung.
5. Funktioniert: Mit einem vorübergehend nicht vorhandenen Befehl statt `code`
   öffnet der Klick VS Code über die `vscode://`-URL. Testcode wieder entfernt.
6. Funktioniert.
7. Funktioniert: `paseo plugin ls` in der Sandbox zeigt `paseo-sbx-sandbox`
   `running`/`enabled`; `config.json` hat Paseos Standard (`relay.enabled:
   false`), `pluginsEnabled: true` und den Plugin-Eintrag. Nach einem Neustart
   der Sandbox läuft das Plugin wieder.
8. `npm run check` in beiden Plugins (585 und 21 Tests) und die bats-Unit-Tests
   ohne Docker (`descriptor.bats`, `enable-plugin.bats`) lokal grün. Image- und
   Integrationstests laufen in CI.

Nach der Abnahme: Ergebnis in MILESTONES.md bei M19 eintragen, Test-Sandboxes
mit `sbx rm --force` und Test-Hosts mit `paseo host rm` entfernen.
