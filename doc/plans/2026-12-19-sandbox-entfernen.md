# Sandbox entfernen: Umsetzungsplan

> **For agentic workers:** Setze den Plan Task für Task um. Schritte nutzen
> Checkboxen (`- [ ]`) zum Abhaken.

> Grundlage: [MILESTONES.md, M17](../MILESTONES.md#m17--sandbox-entfernen),
> [S2](../FEASIBILITY.md#s2--worktree-als-klon-quelle) (Rückweg der Commits),
> [S7](../FEASIBILITY.md#s7--sandbox-beim-archivieren-entfernen) (Entfernen) und
> [H3](../FEASIBILITY.md#h3--viele-hosts-offline-hosts-aufräumen) (Hosts).
> Aufbauend auf dem Abgleich aus M16 (`server/archive-watch.ts`, Commit `516dac1`).

**Goal:** Meldet der Abgleich eine Sandbox als `archived`, sichert das Plugin
ihre Commits im Haupt-Checkout auf dem Mac, entfernt die Sandbox und trägt den
Host aus. Kann es die Commits nicht sicher holen, bleibt die Sandbox stehen, und
die Nutzerin erfährt warum.

**Architecture:**

- **Reine Logik** (`server/sandbox-removal.ts`, neu): Parser für die Git-Prüfung
  in der Sandbox, Entscheidung „entfernen oder behalten“ und die Texte für Log und
  Benachrichtigung. Voll getestet.
- **Abfragen und Befehle** (`server/removal-probe.ts`, neu): Git-Prüfung per
  SSH, Remote-Prüfung und `git fetch` auf dem Mac, Entfernen der Sandbox. Alle
  übersetzen Fehler in Werte und werfen nie. Den Host trägt die Schleife über
  `paseo.hosts.remove` aus.
- **Ablauf** (`removeArchivedSandbox` in `server/sandbox-removal.ts`): die
  Schritte einer Sandbox nacheinander, mit Abbruch nach dem ersten Fehlschlag.
- **Einbinden** in die Schleife aus M16: Nach `report` entfernt derselbe
  Durchlauf jede Sandbox im Zustand `archived`, eine nach der anderen.
  Benachrichtigungen über `server.notifications.send` aus `contribute()`.

**Tech Stack:** TypeScript, Paseo Plugin-SDK 0.18.2 (`execCommand`,
`context.paseo.hosts.remove`, `server.notifications.send`), Node, Vitest,
oxlint/oxfmt.

## Global Constraints

- Code-, Log- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte macht der Nutzer.
- Kein Umweg über die `paseo`-CLI oder Dateien im Paseo-Home, wo das SDK reicht.
- `sbx`, `paseo`, `ssh`, `dev:reload` und `dev:logs` führt der Nutzer aus, nicht
  der Agent.
- Das Plugin entfernt eine Sandbox und ihren Host **nur** nach dem Zustand
  `archived` aus dem Abgleich, nie nach `unreachable`, `state-lost`, `stopped`,
  `gone` oder `creating`. Hosts ohne Sandbox bleiben M18.
- Ohne erfolgreichen `git fetch sandbox-<name>` wird nichts entfernt.
- Der Abgleich fragt weiterhin nie eine Sandbox ab, die laut `sbx ls` nicht läuft
  oder deren Host nicht `online` ist (M16, Zeilen 4 und 4a). `archived` setzt
  beides schon voraus.
- `npm run check` ist grün.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Auslöser | Ein Durchlauf des Abgleichs ergibt `archived` für die Sandbox. Das gilt in jedem Durchlauf erneut, nicht nur beim Wechsel: Ein Entfernen, das stehen geblieben ist, wird im nächsten Durchlauf wiederholt. „Archiviert“ ist endgültig, die App kennt kein Wiederherstellen (P3, Spike). |
| Reihenfolge | Erst alle Zustände protokollieren (`report` wie in M16), dann die archivierten Sandboxes nacheinander entfernen. Höchstens ein sbx- oder SSH-Prozess zur Zeit, wie die Abfragen (Nachtrag M16, 2026-12-19). Nach `signal` startet kein weiterer Schritt, ein laufender Befehl darf zu Ende laufen. |
| Haupt-Checkout | Der `cwd` des archivierten, markierten Eintrags in der Registry der Sandbox. Der Klon in der Sandbox liegt am selben Pfad wie der Haupt-Checkout auf dem Mac (`sandbox-workspace.ts`). Haben mehrere markierte Einträge verschiedene `cwd`, wird nichts entfernt (`checkout unclear`). Feldname bestätigt in [Task 1](#ergebnis-task-1). |
| Schritt 1: Remote | `git -C <cwd> remote get-url sandbox-<name>` auf dem Mac. Fehlt das Verzeichnis oder das Remote, wird nichts entfernt. Das Remote legt `sbx` an und entfernt es beim Stoppen und Entfernen (S2). |
| Schritt 2: Arbeitsstand | Eine SSH-Abfrage in der Sandbox (Transport wie M16) prüft im Klon: Ist `HEAD` ein Branch (`git symbolic-ref -q HEAD`)? Ist `git status --porcelain --untracked-files=normal` leer? Uncommittete Änderungen und Commits auf einem losgelösten `HEAD` holt kein Fetch, beides hält das Entfernen auf. |
| Schritt 3: Commits sichern | `git -C <cwd> fetch sandbox-<name>` auf dem Mac (`gitWrite`), Timeout 120 s. Danach liegen alle Branches der Sandbox unter `refs/sandboxes/<name>/*` (S2). Zur Sicherheit prüft `git cat-file -e <HEAD>^{commit}`, dass der Commit von `HEAD` aus Schritt 2 jetzt im Haupt-Checkout liegt. Die Refs bleiben als Sicherung stehen, das Aufräumen gehört zu M22.5. |
| Schritt 4: Sandbox entfernen | `sbx env rm --force --name <name>` im Haupt-Checkout, Timeout 120 s, stdin leer. Läuft ohne Rückfrage ([Task 1](#ergebnis-task-1)). Kein Rückfallweg: Scheitert es, ist das Ergebnis `failed`, und die Benachrichtigung nennt `sbx rm --force <name>`. Das Kit aus `sbx-kit/` hat weder `preRemove` noch Volumes. |
| Schritt 5: Host austragen | `paseo.hosts.remove(registrationId)` aus dem Kontext der Subscription. Erst damit verschwindet der Workspace-Eintrag aus der App ([Task 1](#ergebnis-task-1)). Dafür bekommt `SandboxHost` die `registrationId`. Schlägt es fehl, bleibt ein Host ohne Sandbox; der nächste Durchlauf meldet `gone`, das Austragen übernimmt M18. |
| Ergebnis | `removed`, `kept` (Schritte 1–3 halten an, mit Grund) oder `failed` (Schritt 4 oder 5 schlägt fehl). `kept` und `failed` lassen die Sandbox in Ruhe, bis der nächste Durchlauf es erneut versucht. |
| Protokoll | Präfix `paseo-sbx: archive-watch`. Je Sandbox nur bei Änderung des Ergebnisses (Art und Grund), wie in M16: `<name>: removed (commits in refs/sandboxes/<name>/*)`, `<name>: kept (<Grund>)`, `<name>: removal failed (<Grund>)`. |
| Benachrichtigung | Bei jedem Ergebnis, nur bei Änderung. Für `kept` und `failed` nennt der Text die Sandbox, den Grund und den Ausweg, z. B. „Commit or discard the changes in the sandbox, or remove it with: `sbx rm --force <name>`“. Für `removed` (geändert nach der Abnahme, [Task 6](#task-6-hinweis-auf-den-host-in-der-app)): „Sandbox removed“ mit dem Ziel der Refs und dem Hinweis, den Host in Settings → Hosts zu entfernen, weil die App ihn behält (Paseo-Bug #8862). |
| Gedächtnis | Wie M16 nur im Prozess. Nach einem Plugin-Neustart meldet das erste `kept` erneut. |
| Seitenleiste | Keine Anzeige für das Entfernen selbst. Geändert nach der Abnahme ([Task 7](#task-7-warnung-in-der-seitenleiste)): Über der Statuszeile steht je ausgetragenem Host, den die App noch listet, eine Warnzeile „Remove host <name>“; ein Klick öffnet Settings → Hosts. |

### Entscheidungstabelle Entfernen

Für eine Sandbox im Zustand `archived`, die erste zutreffende Zeile gilt:

| # | Bedingung | Ergebnis | Grund |
|---|---|---|---|
| 1 | markierte Einträge mit verschiedenem `cwd` | `kept` | `checkout unclear` |
| 2 | Remote `sandbox-<name>` im Haupt-Checkout fehlt oder Verzeichnis fehlt | `kept` | `no remote sandbox-<name> in <cwd>` |
| 3 | SSH-Prüfung scheitert | `kept` | Text von `describeFailure("ssh", …)` |
| 4 | Klon fehlt in der Sandbox | `kept` | `no clone at <cwd>` |
| 5 | `HEAD` losgelöst | `kept` | `detached HEAD` |
| 6 | Arbeitsstand nicht sauber | `kept` | `uncommitted changes` |
| 7 | `git fetch` scheitert | `kept` | Text von `describeFailure("git fetch", …)` |
| 7a | Commit von `HEAD` fehlt nach dem Fetch | `kept` | `commit <id> not in <cwd> after fetch` |
| 8 | `sbx env rm` scheitert | `failed` | Text von `describeFailure("sbx env rm", …)` |
| 9 | `hosts.remove` wirft | `failed` | `host removal failed: <message>` |
| 10 | sonst | `removed` | – |

Zeilen 1–7a lassen die Sandbox vollständig unberührt. Zwischen 7a und 8 liegt der
einzige Schritt, der Daten zerstört. Scheitert die Prüfung des Remotes (Zeile 2)
oder des Commits (7a) selbst, etwa durch einen Timeout, bleibt die Sandbox mit
diesem Fehler als Grund.

## Review Focus

1. **Nichts zerstören ohne Sicherung:** Jede Zeile 1–7 hat einen Test, der
   zeigt, dass weder `removeSandbox` noch `hosts.remove` aufgerufen werden.
2. **Nur `archived` löst aus:** Für jeden anderen Zustand der M16-Tabelle startet
   kein Schritt. Getestet in Task 4.
3. **Kein Quoting-Loch:** Der `cwd` aus der Registry geht in die SSH-Abfrage. Ein
   Pfad mit Leerzeichen, `'` und `$` landet unverändert bei `git -C`. Getestet in
   Task 3.
4. **Nacheinander und abbrechbar:** Zwei archivierte Sandboxes werden
   nacheinander entfernt, nach `signal` startet kein weiterer Schritt. Getestet in
   Task 4.
5. **Melden nur bei Änderung:** Zweimal dasselbe `kept` ergibt eine Zeile und
   eine Benachrichtigung. Getestet in Task 4.

---

## Umsetzung

### Task 1: Verhalten von `sbx env rm` und `hosts.remove` prüfen

Offen aus S7 und H3. Mit einer Wegwerf-Sandbox aus dem Test-Repo, angelegt über
das Plugin.

- [x] Nutzer: In der Sandbox einen Commit anlegen, nicht pushen. Registry lesen:
  `ssh <name>.sbx cat ~/.paseo/projects/workspaces.json` → Feldname und Wert des
  Pfads im markierten Eintrag an den Agenten.
- [x] Nutzer: Im Haupt-Checkout `git fetch sandbox-<name>` und
  `git for-each-ref refs/sandboxes/<name>` → Ausgabe an den Agenten (bestätigt
  den Rückweg mit sbx v0.56.0).
- [x] Nutzer: Im Haupt-Checkout, ohne Terminal-Eingabe:
  `sbx env rm --force --name <name> </dev/null; echo "exit $?"` → Ausgabe an den
  Agenten. Gesucht: Rückfrage, Exit-Code, Laufzeit, Meldungen.
- [x] Nutzer: Den Host danach in der App bzw. mit `paseo host rm` austragen →
  Verschwindet der Workspace-Eintrag aus der Seitenleiste, oder bleibt ein
  Eintrag mit Spinner (H3)?
- [x] Agent: Ergebnis unten festhalten, Schritt 4 der Festlegungen entscheiden,
  bei einem Befund zu H3 die Machbarkeitsprüfung ergänzen.

#### Ergebnis Task 1

**2026-12-19, sbx v0.56.0, Paseo 0.21.3 in der Sandbox:**

- **Pfad:** Der markierte Eintrag hat `cwd` mit dem Pfad des Haupt-Checkouts
  (`kind: "local_checkout"`, `worktreeRoot` gleich `cwd`). Gelesen wird `cwd`.
- **Rückweg:** `git fetch` holt den neuen Commit nach
  `refs/remotes/sandbox-<name>/main` und spiegelt ihn nach
  `refs/sandboxes/<name>/main`. S2 gilt weiter.
- **Entfernen:** `sbx env rm --force --name <name> </dev/null` im Haupt-Checkout
  zeigt den Plan („1 to destroy“) und die Warnung zu nicht geholten Commits, fragt
  aber nicht nach und endet mit Exit 0 („Removed sandbox …“). **Entscheidung:**
  Schritt 4 nutzt `sbx env rm`, ohne Rückfallweg. Scheitert es (z. B. ohne
  `sbxenv.yaml` im Haupt-Checkout), ist das Ergebnis `failed`, die
  Benachrichtigung nennt `sbx rm --force <name>`.
- **Host:** Nach dem Entfernen der Sandbox bleibt der Host als `Offline` in der
  App, der Workspace-Eintrag bleibt in der Projektliste. Erst das Austragen des
  Hosts (Settings → Hosts → Remove) entfernt auch den Workspace-Eintrag.
  Schritt 5 ist also nötig, und er genügt für Abnahme 3. Nachgetragen in H3.

### Task 2: Entscheidung und Texte

**Dateien:** `server/sandbox-removal.ts` (neu),
`server/__tests__/sandbox-removal.test.ts` (neu), `server/archive-watch.ts`

- [x] `SandboxState` `archived` bekommt `cwd: string | null` (gleich für alle
  markierten Einträge, sonst `null`), `SandboxHost` bekommt `registrationId`.
  `selectSandboxHosts`, `classifyRemote` und ihre Tests anpassen. `describeState`
  bleibt unverändert. *Umgesetzt:* `archived` trägt zusätzlich die
  `registrationId` des Hosts, damit die Schleife nach `reconcile` den Host
  austragen kann, ohne die Hosts erneut zu suchen.
- [x] Typen:
  ```ts
  export type CloneCheck =
    | { kind: "clean" }
    | { kind: "no-clone" }
    | { kind: "detached" }
    | { kind: "dirty" }
    | { kind: "failed"; reason: string };

  export type RemovalOutcome =
    | { kind: "removed"; refs: string }
    | { kind: "kept"; reason: string }
    | { kind: "failed"; reason: string };
  ```
  *Umgesetzt:* `clean` trägt die Commit-ID von `HEAD` (für Zeile 7a). `kept`
  trägt einen strukturierten `KeepReason` (je Zeile eine Art), damit der Hinweis
  der Benachrichtigung vom Grund abhängt. `failed` nennt den Schritt
  (`sandbox`, `host` oder `unexpected` für eine werfende Abhängigkeit). Dazu
  `Presence` (`present`/`missing`/`failed`) für Remote und Commit.
- [x] `parseCloneCheck(stdout, exitCode): CloneCheck | null` für das Skript aus
  Task 3; `null` für jede unbekannte Antwort, die Abfrage macht daraus `failed`.
- [x] `describeRemoval(name, outcome): { log: string; notification: … | null }`.
- [x] Tests: jede Zeile 1–7 der Tabelle, Parser mit leerer, kaputter und
  unerwarteter Ausgabe.
- [x] `npm run check`

### Task 3: Abfragen und Befehle

**Dateien:** `server/removal-probe.ts` (neu),
`server/__tests__/removal-probe.test.ts` (neu)

Alle Funktionen werfen nie und nehmen `run: RunCommand = execCommand`.

- [x] `checkClone(name, cwd, run)` → `CloneCheck`. SSH wie `readSandbox`, ein
  Argument. Der Pfad geht als einzeln gequotetes Wort ins Skript
  (`shellQuote`: `'…'`, `'` als `'\''`). Skript, POSIX-sh (umgesetzt):
  ```sh
  cd <cwd> 2>/dev/null || exit 4
  git symbolic-ref -q HEAD >/dev/null
  case $? in 0) ;; 1) exit 5 ;; *) exit 6 ;; esac
  git rev-parse --verify -q HEAD
  git --no-optional-locks status --porcelain --untracked-files=normal
  ```
  Exit 4 → `no-clone`, 5 → `detached`, 0 mit Commit-ID und weiterer Ausgabe →
  `dirty`, 0 nur mit Commit-ID → `clean`, sonst `failed`. Exit 6 trennt einen
  Git-Fehler (z. B. kein Repo) vom losgelösten `HEAD`.
- [x] `hasSandboxRemote(cwd, name, run)` über `tryGit` mit `notFoundCodes`
  `[2, 128]` (fehlendes Remote bzw. fehlendes Repo).
- [x] `fetchSandbox(cwd, name, run)` über `gitWrite`, Timeout 120 s.
- [x] *Zusätzlich:* `hasCommit(cwd, commit, run)` über `tryGit` mit `cat-file -e`
  (Zeile 7a).
- [x] `removeSandbox(cwd, name, run)`: `sbx env rm --force --name <name>` mit `cwd`, Timeout 120 s.
  Dafür bekommt `RunCommand` die Option `cwd`, `describeFailure` und `gitWrite`
  einen Timeout-Parameter. stdin bleibt eine offene Pipe von `execCommand`, ist
  also kein Terminal; nach Task 1 fragt `--force` ohnehin nicht nach.
- [x] Tests mit Fake-`RunCommand`: genaue Argumentvektoren, Timeouts, Exit-Codes,
  Startfehler, und ein `cwd` mit Leerzeichen, `'` und `$` (das Skript per
  `/bin/sh -c` ausführen und den Pfad prüfen).
- [x] `npm run check`

### Task 4: Ablauf und Schleife

**Dateien:** `server/sandbox-removal.ts`, `server/archive-watch.ts`, Tests

- [x] `removeArchivedSandbox(deps, hosts, name, state, signal): Promise<RemovalOutcome | null>`
  nach der Tabelle, Schritt für Schritt, Abbruch nach `signal` zwischen den
  Schritten (`null`). Ist die Sandbox entfernt, wird der Host auch nach einem
  Abbruch noch ausgetragen.
- [x] `ArchiveWatchDeps` bekommt `removal` (die Funktionen aus Task 3) und
  `notify`. `HostList` bekommt `remove(registrationId)`, das
  `removeArchivedSandbox` direkt aufruft.
- [x] Nach `report`: für jede Sandbox mit `archived` nacheinander
  `removeArchivedSandbox`. Gedächtnis je Sandbox für das letzte Ergebnis, Log und
  Benachrichtigung nur bei Änderung. Ein verschwundener Host streicht auch dieses
  Gedächtnis.
- [x] Tests mit Fake-Deps:
  - kein Schritt für `active`, `stopped`, `gone`, `unreachable`, `state-lost`,
    `creating`,
  - zwei archivierte Sandboxes nacheinander, nie gleichzeitig,
  - `kept` zweimal → eine Zeile, eine Benachrichtigung; anderer Grund → neue,
  - `kept` → nächster Durchlauf `removed`,
  - Abbruch während `fetchSandbox` → kein `removeSandbox`, kein Log danach,
  - werfende Abhängigkeit stoppt die Schleife nicht.
- [x] `npm run check`

### Task 5: Einbinden

**Dateien:** `index.server.ts`

- [x] `removal` und `notify` an `createArchiveWatch` übergeben; `attach` mit
  `paseo.hosts` deckt `list` und `remove` ab.
- [x] Kommentare in `index.server.ts` und `start.ts` anpassen, die sagen, dass
  das Plugin nie eine Sandbox entfernt (auch in `host.ts` und
  `create-terminal.ts`).
- [x] `npm run check`
- [x] Nutzer: `npm run dev:reload`, `npm run dev:logs`.

### Task 6: Hinweis auf den Host in der App

Aus der Abnahme (2026-12-19): Punkte 1, 2, 4 und 5 bestanden. Bei Punkt 3 bleiben
Host und Workspace-Eintrag in der App, auch nach einem Neustart, bis die
Nutzerin den Host in Settings → Hosts entfernt. Ursache ist der Paseo-Bug
[#8862](https://github.com/getpaseo/paseo/issues/8862): Die App übernimmt Hosts
aus der Liste des Daemons, entfernt sie aber nie wieder. Kein Weg des Plugins
erreicht die Host-Liste der App (Recherche in
[H3](../FEASIBILITY.md#h3--viele-hosts-offline-hosts-aufräumen)). Bis Paseo den
Bug behebt, meldet das Plugin den letzten Schritt.

**Dateien:** `server/sandbox-removal.ts`, `server/archive-watch.ts`, Tests

- [x] `describeRemoval` liefert auch für `removed` eine Benachrichtigung:
  Titel „Sandbox removed“, Text „<name>: its commits are in
  refs/sandboxes/<name>/*. Paseo still lists its host; remove it in Settings →
  Hosts (Paseo bug #8862).“ Schlüssel wie bei `kept` (`removal-<name>`), nur bei
  Änderung.
- [x] Tests anpassen.
- [x] `npm run check`
- [x] Nutzer: `npm run dev:reload`, Abnahme 3 wiederholen.
- [ ] Nutzer (optional): #8862 und PR #8863 unterstützen.
- [ ] Wenn #8862 behoben ist: Benachrichtigung für `removed` wieder streichen.

### Task 7: Warnung in der Seitenleiste

Wunsch aus der Abnahme: Solange die App einen ausgetragenen Host noch listet,
zeigt das SBX-Item der Seitenleiste eine Warnung. Ein Klick darauf und auf die
Benachrichtigung „Sandbox removed“ öffnet die Host-Einstellungen.

**Grenze:** Ein Plugin kann nur die Host-Liste in den Einstellungen öffnen, nicht
die Seite eines einzelnen Hosts. `openExternalUrl` aus dem Client-SDK leitet
`paseo://`-Links an die Navigation der App, und `parseInternalLink`
(`@getpaseo/protocol`) erlaubt unter `settings` nur Abschnitte
(`paseo://settings/hosts`). Die Benachrichtigung kann nur einen Agent, einen
Workspace oder einen Screen des Plugins öffnen; ein `onNotificationOpen`-Handler
würde alle Klicks des Plugins übernehmen, auch „Workspace öffnen“ aus `start.ts`.

**Dateien:** `shared/removed-hosts.ts`, `server/removed-hosts.ts` (neu),
`client/host-settings-screen.tsx` (neu), `client/sidebar-status.tsx`,
`server/archive-watch.ts`, `index.server.ts`, `index.client.tsx`, Tests

- [x] Merkliste der ausgetragenen Hosts (`sandboxName`, `serverId`,
  `removedAt`) auf dem Server, gespeichert in
  `$XDG_STATE_HOME/paseo-sbx/removed-hosts.json` (sonst `~/.local/state`), weil
  die App diese Hosts über Neustarts behält. Höchstens 100 Einträge. Nicht im
  Paseo-Home. Lese- und Schreibfehler werden geloggt, die Liste bleibt im
  Speicher.
- [x] `archived` trägt die `serverId` des Hosts; nach `removed` ruft die Schleife
  `hostRemoved` (nur mit `serverId`, sonst kennt die App den Host nicht).
- [x] Subscription `sandbox.removed-hosts` liefert die Liste. Der Client zeigt nur
  die Hosts, die `useHosts()` dieser App noch listet; jede App entscheidet für
  sich. Nach dem Entfernen in der App verschwindet die Zeile von selbst.
- [x] Warnzeile je Host über der Statuszeile: Symbol `ServerOff`, Text
  „Remove host <name>“, Warnsymbol in `statusWarning`. Klick:
  `openExternalUrl("paseo://settings/hosts")`.
- [x] Benachrichtigung „Sandbox removed“ mit
  `open: { type: "screen", screenId: "host-settings" }`; der Screen öffnet beim
  Laden dieselbe Host-Liste.
- [x] Tests: Merkliste (Datei, Laden, Ersetzen, Obergrenze, Fehler),
  `hostsToRemove`, Schleife (`hostRemoved`, ohne `serverId`, Fehler beim Merken,
  Klick-Ziel nur bei `removed`).
- [x] `npm run check`
- [x] Nutzer: `npm run dev:reload`, Abnahme 3 wiederholen.
- [ ] Wenn #8862 behoben ist: Warnzeile, Screen und Merkliste wieder streichen.

## Abnahme

Entspricht der Abnahme von M17. Zwei SBX-Workspaces A und B über das Plugin
anlegen. Das Log zeigt `npm run dev:logs`.

1. In A einen Commit anlegen, nicht pushen, A archivieren → spätestens nach 60 s
   `<A>: removed`, der Commit liegt unter `refs/sandboxes/<A>/*` im Haupt-Checkout.
   *(M17, 1)*
2. `sbx ls` zeigt A nicht mehr, `paseo host ls` den Host nicht mehr. *(M17, 2)*
3. Eine Benachrichtigung „Sandbox removed“ nennt den Host, die Seitenleiste
   zeigt „Remove host <A>“ mit Warnsymbol, auch nach einem Neustart der App. Ein
   Klick auf die Benachrichtigung oder die Zeile öffnet Settings → Hosts. Nach
   dem Entfernen des Hosts dort sind Host, Workspace-Eintrag und Warnzeile von A
   verschwunden und kommen nicht wieder, auch nicht nach einem Neustart der App.
   *(M17, 3; geändert wegen Paseo-Bug #8862, siehe Task 6 und 7)*
4. B ist weiter `active` und unverändert. *(M17, 4)*
5. In B eine Datei ändern, nicht committen, B archivieren → `kept (uncommitted
   changes)`, eine Benachrichtigung, Sandbox und Host bleiben. Committen → im
   nächsten Durchlauf `removed`. *(M17, 5)*
6. Unit-Tests aus Task 2 bis 4 sind grün (`npm run check`).

Nach der Abnahme: Ergebnis in MILESTONES.md bei M17 eintragen, Test-Sandboxes
mit `sbx rm --force` und Test-Hosts mit `paseo host rm` entfernen.
