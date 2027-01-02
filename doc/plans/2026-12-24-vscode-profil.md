# VS Code: Profil je Repo und Einstellungen für Sandboxen – Umsetzungsplan

> **For agentic workers:** Setze den Plan Task für Task um. Schritte nutzen
> Checkboxen (`- [ ]`) zum Abhaken.

> Grundlage: [M19.5](../MILESTONES.md#m195--vs-code-profil-je-repo),
> aufbauend auf [M19](../MILESTONES.md#m19--in-vs-code-öffnen) und dem
> [Plan von M19](2026-12-19-in-vscode-oeffnen.md);
> [K2](../FEASIBILITY.md#k2--vs-code-in-der-sandbox-öffnen).

**Goal:** Ein Repo kann in `paseo.json` ein VS-Code-Profil festlegen. „Open in
VS Code“ öffnet SBX-Workspaces dieses Repos dann in diesem Profil. Außerdem ist
festgehalten, welche VS-Code-Einstellungen (`remote.*` und andere) dafür sorgen,
dass Extensions in einer neuen Sandbox ohne Handarbeit da sind, und zwar je nach
Ort der Einstellung und mit und ohne Profil.

**Architecture:** Nur das Mac-Plugin `paseo-sbx` ändert sich. Das
Sandbox-Plugin, die Brücke (`BRIDGE_VERSION`) und das Kit bleiben gleich.

```text
 Klick „Open in VS Code“ (Sandbox-Plugin) ──► Brücke ──► rpc ──► Server paseo-sbx (Mac)
                                                                  │ 1. Workspace suchen (wie M19)
                                                                  │ 2. sbx exec <name> … paseo.json lesen   ◄─ neu
                                                                  │ 3. code [--profile <p>] --remote …      ◄─ neu
                                                                  └ 4. ohne code: URL wie M19, ohne Profil
```

**Tech Stack:** TypeScript, Paseo Plugin-SDK 0.21.3 (`execCommand`,
`server.notifications.send`), Vitest, oxlint/oxfmt.

## Global Constraints

- Code-, Log- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte macht der Nutzer.
- `sbx`, `paseo`, `ssh`, `code`, `dev:reload` und `dev:logs` führt der Nutzer aus,
  nicht der Agent. Alle Schritte in VS Code macht der Nutzer.
- **Der Mac vertraut der Sandbox nicht** (wie M19): `paseo.json` kommt aus der
  Sandbox. Der Profilname wird geprüft und ohne Shell als eigenes Argument an
  `code` übergeben. Der Pfad zu `paseo.json` geht als Argument an `sh -c`, nie in
  den Skripttext.
- Ein Fehler beim Lesen von `paseo.json` verhindert das Öffnen nicht: VS Code
  öffnet dann ohne Profil, und Log sowie Benachrichtigung nennen den Grund.
- `npm run check` in `plugin/` ist grün.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Key | `paseo.json` → `"paseo-sbx": { "vscode": { "profile": "<name>" } }`. Fehlen `paseo-sbx`, `vscode` oder `profile` → kein Profil, kein Hinweis. |
| Warum `paseo.json` | Die Einstellung gilt je Repo (Entscheidung des Nutzers). `sbxenv.yaml` lehnt eigene Keys ab (geprüft mit `sbx env plan`, v0.56.0: `unknown field` auf oberster Ebene und in `kits[]`). Paseos Schema für `paseo.json` ist auf allen Ebenen `.passthrough()` (`@getpaseo/protocol/dist/paseo-config-schema.js`, 0.21.3). |
| Lesen | **Nicht** über `readProjectConfig`: Das gibt es nur am `DaemonClient`, die `PaseoApi` von `hosts.client(serverId)` bietet es nicht an (`@getpaseo/client/dist/index.d.ts`, 0.21.3). Stattdessen `sbx exec <name> sh -c 'test -e "$1" \|\| exit 3; cat -- "$1"' sh <ordner>/paseo.json` mit `COMMAND_TIMEOUT_MS`, wie `probeSandboxDaemon` in `server/host.ts`. Exit 3 → Datei fehlt. `<ordner>` ist derselbe Ordner wie für `code`, also der Worktree des Workspaces. Damit gilt die Fassung, die im Workspace ausgecheckt ist. |
| Gültiger Name | String; nach `trim()` nicht leer; höchstens 100 Zeichen; keine Steuerzeichen; beginnt nicht mit `-`. Sonst wird das Profil ignoriert und ein Hinweis gezeigt. |
| Ungültiges JSON | Paseo selbst liest `paseo.json` als reines JSON (`JSON.parse`); Task 0 bestätigt das. Kein gültiges JSON → Profil ignoriert, Hinweis. |
| Aufruf | Mit Profil `code --profile <name> --remote ssh-remote+<name>.sbx <ordner>`, ohne Profil unverändert wie in M19. |
| URL-Fallback | Außer Scope (Entscheidung des Nutzers). Die `vscode://`-URL hat keinen Profil-Parameter; der Server antwortet wie in M19 mit `status: "url"`, ohne Hinweis in der App. Nur das Log nennt das ungenutzte Profil: `… opened via URL (profile '<p>' not applied)`. Der RPC-Vertrag bleibt gleich. |
| Hinweise | Nur für ein ungültiges Profil bzw. eine unlesbare `paseo.json`. Über `server.notifications.send` mit festem `key` je Sandbox (`vscode-profile:<name>:invalid`), damit sie sich nicht stapeln. Text englisch und kurz. |
| Log | `paseo-sbx: editor <name>: opened with code (profile '<p>')` bzw. `… (no profile)`, `… profile ignored (<grund>)`, sonst wie M19. |
| Unbekanntes Profil | Akzeptiert (Entscheidung des Nutzers): `code --profile` legt ein leeres Profil an. Steht in der README, zusammen mit dem Hinweis, dass das Profil Remote-SSH enthalten muss. Ergebnis V2: Fehlt Remote-SSH, bietet VS Code die Installation mit einem Klick an und verbindet danach; kein Abbruch. |
| Speichern aus der App | Akzeptiert (Entscheidung des Nutzers): Ob die App eigene Keys beim Speichern behält, wird nur in Abnahme 6 beobachtet. |

## Review Focus

1. **Kein Shell-Einschleusen:** Profilname und Pfad gehen als einzelne Argumente
   weiter. Ein Profilname wie `--foo` oder mit Zeilenumbruch wird abgelehnt.
   Getestet in Task 2.
2. **Öffnen scheitert nie am Profil:** fehlende Datei, Exit ≠ 0/3, Timeout,
   kaputtes JSON, falscher Typ → VS Code öffnet trotzdem. Getestet in Task 2.
3. **M19 unverändert ohne Profil:** Die Argumente sind exakt dieselben wie bisher.
   Bestehende Tests bleiben grün.

---

## Umsetzung

### Task 0: VS-Code-Einstellungen testen (Nutzer)

Ziel: Festhalten, welche Einstellung **an welchem Ort** gesetzt **mit und ohne
Profil** was bewirkt. Die Ergebnisse gehen in K2 und `plugin/README.md`
(Task 3). Jeder Test ist klein und einzeln abzuhaken; in die Spalte „Ergebnis“
kommt, was passiert ist.

Die Tests V1–V4 brauchen noch kein neues Plugin; `code --profile …` wird von Hand
aufgerufen.

#### Vorbereitung

- [ ] **Test-Sandbox:** eine Sandbox mit Kit, im Folgenden `<sbx>`, mit
  Workspace-Ordner `<dir>`. VS Code auf dem Mac aktuell; Version notieren:
  `code --version`.
- [ ] **Testprofil:** In VS Code ein Profil `SBX-Test` anlegen (Profile-Editor →
  New Profile → leer), darin nur **Remote - SSH** installieren.
- [ ] **Test-Extensions** (alle Workspace-Extensions, laufen also in der Sandbox):
  - `E1` = `timonwong.shellcheck` (ohne Abhängigkeiten)
  - `E2` = `redhat.vscode-yaml` (ohne Abhängigkeiten)
  - `E3` = `ms-python.python` (bringt Abhängigkeiten mit, z. B. Pylance und
    Python Debugger)

  Vor jedem Test steht, in welchem lokalen Profil welche davon installiert sein
  muss.
- [ ] **Zurücksetzen (R):** vor jedem Test, wenn nicht anders angegeben:
  1. Alle Fenster zu `<sbx>` schließen.
  2. `sbx exec <sbx> rm -rf ~/.vscode-server`. Das entfernt Server, Extensions,
     Remote-Profile und Remote-Einstellungen.
  3. Im Profile-Editor unter **Folders & Workspaces** jede Zuordnung zu
     `ssh-remote+<sbx>.sbx` entfernen.
  4. Die Einstellungen aus dem vorigen Test wieder entfernen.
- [ ] **Beobachten (B):** nach dem Öffnen
  1. Extensions-Ansicht: Was steht unter **SSH: <sbx>.sbx – Installed**?
  2. Welches Profil das Fenster hat (Zahnrad unten links bzw. Titelleiste).
  3. In der Sandbox, wo die Extensions liegen:
     `sbx exec <sbx> sh -c 'ls ~/.vscode-server/extensions; find ~/.vscode-server/data -name extensions.json'`.
     Damit sieht man, ob die Sandbox ein eigenes Profil für `SBX-Test` angelegt hat.
  4. Falls nichts installiert wurde: Output → „Window“ und „Remote Server“ nach
     Meldungen zur Installation durchsuchen.
- [ ] **Marketplace sperren (für V9):** herausfinden, ob und wie die
  sbx-Netzwerk-Policy `marketplace.visualstudio.com` und
  `*.gallerycdn.vsassets.io` für `<sbx>` sperren kann. Falls das nicht geht,
  bleibt V9 bei der Beobachtung über Logs.

Abkürzungen für den Ort einer Einstellung:

| Kürzel | Ort |
|---|---|
| `U-Def` | User-Einstellungen des Standardprofils auf dem Mac |
| `U-Prof` | User-Einstellungen des Profils `SBX-Test` |
| `U-All` | User-Einstellungen des Standardprofils plus `"workbench.settings.applyToAllProfiles": ["<setting>"]` |
| `Rem` | Remote-Einstellungen von `<sbx>.sbx` („Preferences: Open Remote Settings“); erst nach der ersten Verbindung setzbar, gilt also erst beim zweiten Öffnen |
| `W` | `<dir>/.vscode/settings.json` in der Sandbox |

Öffnen ohne Profil heißt `code --remote ssh-remote+<sbx>.sbx <dir>`, mit Profil
`code --profile SBX-Test --remote ssh-remote+<sbx>.sbx <dir>`.

#### V1–V4: Profil beim Öffnen

| # | Schritte | Frage | Ergebnis |
|---|---|---|---|
| V1a | R; öffnen mit Profil | Hat das Fenster das Profil `SBX-Test`? Ist Remote-SSH aktiv? | Ja, ja. |
| V1b | Fenster schließen; öffnen **ohne** `--profile` | Merkt VS Code sich die Zuordnung Ordner → Profil? | Ja. |
| V1c | Nach V1b: Profile-Editor → Folders & Workspaces | Steht `<dir>` auf `<sbx>.sbx` dort? | Ja, als Host `vscode-remote` mit dem Pfad des Workspaces. Der Eintrag steht **zweimal** mit gleichem Host und Pfad da; die Spalte Host zeigt nur das Schema, nicht `<sbx>.sbx`. Ursache offen. |
| V1d | Fenster von V1b ist offen; nochmals öffnen mit Profil | Neues Fenster oder Fokus auf das bestehende? | Fokus auf das bestehende Fenster. |
| V2a | R; `code --profile Gibt-Es-Nicht --remote …` | Was passiert, wenn das Profil fehlt (leeres Profil ohne Remote-SSH)? Verbindet es trotzdem? | VS Code legt das Profil an und öffnet das Fenster darin, aber getrennt („Disconnected from vscode-remote“, Restricted Mode). Hinweis: „Extension 'Remote - SSH' is required to open the remote window. Do you want to install the extension?“ Nach **Install and Reload** verbindet es im neuen Profil. |
| V2b | R; Profil `SBX-Test` vorübergehend ohne Remote-SSH; öffnen mit Profil | Fehlermeldung? Danach Remote-SSH wieder installieren. | Durch V2a geklärt: derselbe Hinweis, ein Klick behebt es. |
| V3a | R; `SBX-Test` → „Use for New Windows“; öffnen ohne Profil | Bekommt das neue Remote-Fenster `SBX-Test`? | Ja. |
| V3b | Wie V3a, aber über `open "vscode://vscode-remote/ssh-remote+<sbx>.sbx<dir>"` | Gilt „Use for New Windows“ auch für die URL? Danach „Use for New Windows“ zurücksetzen. | Entfällt: Die URL ist außer Scope (Entscheidung des Nutzers). |
| V4 | R; `open "vscode://vscode-remote/ssh-remote+<sbx>.sbx<dir>?profile=SBX-Test"` | Kennt die URL doch einen Profil-Parameter? Erwartet: nein. | Entfällt wie V3b. |

#### V5: Extensions in der Sandbox je Profil

| # | Schritte | Frage | Ergebnis |
|---|---|---|---|
| V5a | R; öffnen mit Profil; E1 von Hand in der Sandbox installieren; B | Wo liegt E1 in der Sandbox (B3)? | |
| V5b | Danach öffnen **ohne** Profil, in einem anderen Ordner, z. B. `~` | Ist E1 im Fenster mit dem Standardprofil installiert? | |
| V5c | Danach wieder mit Profil | Ist E1 noch da, ohne neue Installation? | |

#### V6: `remote.defaultExtensionsIfInstalledLocally`

Wert: `["timonwong.shellcheck", "ms-python.python"]`. Lokal installiert sind
E1 und E3 in dem Profil, das das Fenster bekommt, außer wo anders angegeben.

| # | Ort | Öffnen | Lokal installiert | Frage: Was wird beim Verbinden in der Sandbox installiert? | Ergebnis |
|---|---|---|---|---|---|
| V6a | `U-Def` | ohne Profil | E1, E3 im Standardprofil | Erwartet: E1, E3 | |
| V6b | `U-Def` | mit Profil | E1, E3 in `SBX-Test` | Gilt die Einstellung aus dem Standardprofil im Profil? | |
| V6c | `U-Prof` | mit Profil | E1, E3 in `SBX-Test` | | |
| V6d | `U-All` | mit Profil | E1, E3 in `SBX-Test` | | |
| V6e | `U-Def` | ohne Profil | **nur** E1 | Wird E3 ohne lokale Installation übersprungen? | |
| V6f | `W` | ohne Profil | E1, E3 im Standardprofil | Greift die Einstellung aus dem Workspace beim ersten Verbinden? | |
| V6g | `W` | mit Profil | E1, E3 in `SBX-Test` | | |
| V6h | `Rem` | ohne Profil | E1, E3 im Standardprofil | Erst verbinden, `Rem` setzen, Fenster neu laden | |
| V6i | aus V6a | ohne Profil | E1, E3 | Werden die Abhängigkeiten von E3 mitinstalliert? Erwartet: nein (`donotIncludePackAndDependencies`) | |

#### V7: `remote.SSH.defaultExtensions`

Wert: `["redhat.vscode-yaml"]` (E2). E2 ist lokal **nicht** installiert.

| # | Ort | Öffnen | Frage | Ergebnis |
|---|---|---|---|---|
| V7a | `U-Def` | ohne Profil | Wird E2 ohne lokale Installation installiert? | |
| V7b | `U-Def` | mit Profil | | |
| V7c | `U-Prof` | mit Profil | | |
| V7d | `U-All` | mit Profil | | |
| V7e | `W` | ohne Profil | Lässt VS Code die Einstellung im Workspace überhaupt zu (Hinweis im Settings-Editor)? | |
| V7f | `U-Def` | ohne Profil, mit E3 als Wert | Kommen die Abhängigkeiten mit? | |

#### V8: Empfehlungen aus dem Repo

| # | Schritte | Frage | Ergebnis |
|---|---|---|---|
| V8a | R; `<dir>/.vscode/extensions.json` mit `"recommendations": ["redhat.vscode-yaml"]`; öffnen ohne Profil | Kommt der Hinweis „empfohlene Extensions installieren“? Wohin installiert der Klick? | |
| V8b | Wie V8a, mit Profil | Gleiches Verhalten im Profil? | |
| V8c | Wie V8a, zusätzlich `"extensions.ignoreRecommendations": true` in `U-Def` | Bleibt der Hinweis weg? | |

#### V9: `remote.downloadExtensionsLocally`

Nur sinnvoll mit gesperrtem Marketplace in der Sandbox (siehe Vorbereitung).

| # | Ort | Öffnen | Schritte | Frage | Ergebnis |
|---|---|---|---|---|---|
| V9a | – | ohne Profil | R; E1 von Hand in der Sandbox installieren | Scheitert die Installation ohne die Einstellung? (Gegenprobe) | |
| V9b | `U-Def` = `true` | ohne Profil | R; E1 von Hand installieren | Gelingt sie jetzt? | |
| V9c | `U-Def` = `true` | mit Profil | R; E1 von Hand installieren | Gilt die Einstellung im Profil? | |
| V9d | `U-Def` = `true` + V6a | ohne Profil | R | Funktioniert die automatische Installation aus V6 mit gesperrtem Marketplace? | |
| V9e | `W` = `true` | ohne Profil | R; E1 von Hand installieren | Greift sie aus dem Workspace? | |

#### V10: Server-Download und Rangfolge

| # | Schritte | Frage | Ergebnis |
|---|---|---|---|
| V10a | Im Settings-Editor `remote.SSH.localServerDownload` suchen | Welche Werte gibt es? Standardwert? | |
| V10b | R; Wert „immer lokal“ in `U-Def`; öffnen ohne Profil; Output „Remote - SSH“ | Lädt der Mac den Server und überträgt ihn? | |
| V10c | `editor.tabSize`: `U-Def` = 2, `U-Prof` = 3, `Rem` = 5, `W` = 4; mit und ohne Profil öffnen | Welcher Wert gilt? Erwartet: `W` vor `Rem` vor User | |

- [ ] V1–V10 durchgeführt, Tabellen ausgefüllt.
- [ ] Agent: Festlegungen anpassen, falls V1 oder V2 dagegen sprechen. Beispiel:
  Falls `--profile` mit `--remote` nicht greift, endet der Plan hier und es geht
  zurück an den Nutzer.

### Task 1: `paseo.json` lesen und prüfen

**Dateien:** `plugin/server/vscode-profile.ts` (neu),
`plugin/server/__tests__/vscode-profile.test.ts` (neu)

- [ ] Reine Funktion `parseVscodeProfile(text: string):
  { kind: "none" } | { kind: "profile"; name: string } | { kind: "invalid"; reason: string }`
  nach den Festlegungen „Key“, „Gültiger Name“ und „Ungültiges JSON“.
- [ ] `readVscodeProfile(sandboxName, directory, run)`: `sbx exec` nach der
  Festlegung „Lesen“. Exit 3 → `none`; anderer Fehler oder Timeout → `invalid`
  mit `describeFailure("sbx", …).message`; sonst `parseVscodeProfile(stdout)`.
  Der Pfad wird mit `posix.join(directory, "paseo.json")` gebildet.
- [ ] Tests: kein Key, Teil-Pfad fehlt, `profile` kein String, leer bzw. nur
  Leerzeichen, 101 Zeichen, Steuerzeichen, beginnt mit `-`, gültig mit
  Leerzeichen im Namen, kaputtes JSON, JSON ist kein Objekt; `run` mit exakten
  Argumenten, Exit 3, Exit 1, Timeout.
- [ ] `npm run check`

### Task 2: Profil beim Öffnen verwenden

**Dateien:** `plugin/server/open-in-editor.ts`,
`plugin/server/__tests__/open-in-editor.test.ts`, `plugin/index.server.ts`

- [ ] `OpenInEditorDeps` um `readProfile(sandboxName, directory)` und
  `notify(notification)` erweitern; `index.server.ts` verdrahtet sie mit
  `readVscodeProfile` bzw. `server.notifications.send`.
- [ ] In `openInEditor` nach der Prüfung von Name und Ordner das Profil lesen;
  `--profile <name>` vor `--remote` einfügen.
- [ ] `invalid` → Log „profile ignored (<grund>)“, Hinweis, ohne Profil öffnen.
- [ ] URL-Fallback mit Profil → nur Log nach der Festlegung „URL-Fallback“.
- [ ] Tests: ohne Profil exakt die Argumente aus M19; mit Profil exakte
  Argumente; `invalid` → öffnet ohne Profil, ein Hinweis; `readProfile` wirft →
  öffnet ohne Profil; `ENOENT` mit oder ohne Profil → `status: "url"` wie in
  M19, kein Hinweis; ungültiger Sandbox-Name → `readProfile`
  wird nicht aufgerufen.
- [ ] `npm run check`
- [ ] Nutzer: `dev:reload`, kurz prüfen, dass ein Repo mit Profil-Eintrag im
  Profil öffnet.

### Task 3: Doku

- [ ] `plugin/README.md`, Abschnitt „Open in VS Code“: Key in `paseo.json` mit
  Beispiel; das Profil muss auf dem Mac existieren und Remote-SSH enthalten,
  sonst legt VS Code ein leeres an; ohne `code` kein Profil. Empfohlene
  Einstellungen für Extensions nach dem Ergebnis von Task 0, mit Ort (User,
  Profil, Workspace).
- [ ] FEASIBILITY K2: Nachtrag mit den Ergebnissen von Task 0 (kurz, Tabelle
  „Einstellung × Ort × Profil → Wirkung“) und dem Weg über `paseo.json`
  (warum nicht `sbxenv.yaml`, warum nicht `readProjectConfig`).
- [ ] MILESTONES M19.5: Ergebnis eintragen.

## Abnahme

Kit unverändert, Mac-Plugin neu geladen, Test-Repo mit SBX-Workspace A.

1. `paseo.json` von A ohne Eintrag → VS Code öffnet wie in M19, Log
   „(no profile)“, kein Hinweis.
2. `"paseo-sbx": { "vscode": { "profile": "SBX-Test" } }` im Worktree von A →
   VS Code öffnet A im Profil `SBX-Test`; Log nennt das Profil.
3. `"profile": "--help"` bzw. kaputtes JSON → VS Code öffnet ohne Profil, ein
   Hinweis in der App nennt den Grund.
4. Gestoppte Sandbox → der Klick startet sie (über `sbx exec` bzw. VS Code), A
   öffnet im Profil.
5. `paseo.json` von A in der App bearbeiten und speichern (falls die App das
   anbietet) → bleibt der Key `paseo-sbx` erhalten? Nur beobachten.
6. Ergebnisse von Task 0 stehen in K2 und `plugin/README.md`.
7. `npm run check` in `plugin/` ist grün.
