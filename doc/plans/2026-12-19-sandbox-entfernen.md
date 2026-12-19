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
| Schritt 3: Commits sichern | `git -C <cwd> fetch sandbox-<name>` auf dem Mac (`gitWrite`), Timeout 120 s. Danach liegen alle Branches der Sandbox unter `refs/sandboxes/<name>/*` (S2). Die Refs bleiben als Sicherung stehen, das Aufräumen gehört zu M22.5. |
| Schritt 4: Sandbox entfernen | `sbx env rm --force --name <name>` im Haupt-Checkout, Timeout 120 s, stdin leer. Läuft ohne Rückfrage ([Task 1](#ergebnis-task-1)). Kein Rückfallweg: Scheitert es, ist das Ergebnis `failed`, und die Benachrichtigung nennt `sbx rm --force <name>`. Das Kit aus `sbx-kit/` hat weder `preRemove` noch Volumes. |
| Schritt 5: Host austragen | `paseo.hosts.remove(registrationId)` aus dem Kontext der Subscription. Erst damit verschwindet der Workspace-Eintrag aus der App ([Task 1](#ergebnis-task-1)). Dafür bekommt `SandboxHost` die `registrationId`. Schlägt es fehl, bleibt ein Host ohne Sandbox; der nächste Durchlauf meldet `gone`, das Austragen übernimmt M18. |
| Ergebnis | `removed`, `kept` (Schritte 1–3 halten an, mit Grund) oder `failed` (Schritt 4 oder 5 schlägt fehl). `kept` und `failed` lassen die Sandbox in Ruhe, bis der nächste Durchlauf es erneut versucht. |
| Protokoll | Präfix `paseo-sbx: archive-watch`. Je Sandbox nur bei Änderung des Ergebnisses (Art und Grund), wie in M16. `removed` immer, mit dem Ziel der Refs. |
| Benachrichtigung | Nur bei `kept` und `failed`, nur bei Änderung des Grunds. Text nennt die Sandbox, den Grund und den Ausweg, z. B. „Commit or discard the changes in the sandbox, or remove it with: `sbx rm --force <name>`“. Für `removed` keine Benachrichtigung, der Workspace ist schon aus der App verschwunden. |
| Gedächtnis | Wie M16 nur im Prozess. Nach einem Plugin-Neustart meldet das erste `kept` erneut. |
| Seitenleiste | Keine Anzeige für das Entfernen (M14.5 bleibt unverändert). |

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
| 7 | `git fetch` scheitert | `kept` | `fetch failed: <erste Zeile stderr>` |
| 8 | `sbx env rm` scheitert | `failed` | Text von `describeFailure("sbx env rm", …)` |
| 9 | `hosts.remove` wirft | `failed` | `host removal failed: <message>` |
| 10 | sonst | `removed` | – |

Zeilen 1–7 lassen die Sandbox vollständig unberührt. Zwischen 7 und 8 liegt der
einzige Schritt, der Daten zerstört.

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

- [ ] `SandboxState` `archived` bekommt `cwd: string | null` (gleich für alle
  markierten Einträge, sonst `null`), `SandboxHost` bekommt `registrationId`.
  `selectSandboxHosts`, `classifyRemote` und ihre Tests anpassen. `describeState`
  bleibt unverändert.
- [ ] Typen:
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
- [ ] `parseCloneCheck(stdout, exitCode): CloneCheck` für das Skript aus Task 3.
- [ ] `describeRemoval(name, outcome): { log: string; notification: … | null }`.
- [ ] Tests: jede Zeile 1–7 der Tabelle, Parser mit leerer, kaputter und
  unerwarteter Ausgabe.
- [ ] `npm run check`

### Task 3: Abfragen und Befehle

**Dateien:** `server/removal-probe.ts` (neu),
`server/__tests__/removal-probe.test.ts` (neu)

Alle Funktionen werfen nie und nehmen `run: RunCommand = execCommand`.

- [ ] `checkClone(name, cwd, run)` → `CloneCheck`. SSH wie `readSandbox`, ein
  Argument. Der Pfad geht als einzeln gequotetes Wort ins Skript
  (`shellQuote`: `'…'`, `'` als `'\''`). Skript, POSIX-sh:
  ```sh
  cd <cwd> 2>/dev/null || exit 4
  git symbolic-ref -q HEAD >/dev/null || exit 5
  git status --porcelain --untracked-files=normal
  ```
  Exit 4 → `no-clone`, 5 → `detached`, 0 mit Ausgabe → `dirty`, 0 leer →
  `clean`, sonst `failed`.
- [ ] `hasSandboxRemote(cwd, name, run)` über `tryGit` mit `notFoundCodes`
  `[2, 128]` (fehlendes Remote bzw. fehlendes Repo).
- [ ] `fetchSandbox(cwd, name, run)` über `gitWrite`, Timeout 120 s.
- [ ] `removeSandbox(cwd, name, run)`: `sbx env rm --force --name <name>` mit `cwd`, Timeout 120 s.
- [ ] Tests mit Fake-`RunCommand`: genaue Argumentvektoren, Timeouts, Exit-Codes,
  Startfehler, und ein `cwd` mit Leerzeichen, `'` und `$` (das Skript per
  `/bin/sh -c` ausführen und den Pfad prüfen).
- [ ] `npm run check`

### Task 4: Ablauf und Schleife

**Dateien:** `server/sandbox-removal.ts`, `server/archive-watch.ts`, Tests

- [ ] `removeArchivedSandbox(deps, host, state, signal): Promise<RemovalOutcome>`
  nach der Tabelle, Schritt für Schritt, Abbruch nach `signal` zwischen den
  Schritten.
- [ ] `ArchiveWatchDeps` bekommt `removal` (die Funktionen aus Task 3 und
  `removeHost(hosts, registrationId)`) und `notify`. `HostList` bekommt
  `remove(registrationId)`.
- [ ] Nach `report`: für jede Sandbox mit `archived` nacheinander
  `removeArchivedSandbox`. Gedächtnis je Sandbox für das letzte Ergebnis, Log und
  Benachrichtigung nur bei Änderung. Ein verschwundener Host streicht auch dieses
  Gedächtnis.
- [ ] Tests mit Fake-Deps:
  - kein Schritt für `active`, `stopped`, `gone`, `unreachable`, `state-lost`,
    `creating`,
  - zwei archivierte Sandboxes nacheinander, nie gleichzeitig,
  - `kept` zweimal → eine Zeile, eine Benachrichtigung; anderer Grund → neue,
  - `kept` → nächster Durchlauf `removed`,
  - Abbruch während `fetchSandbox` → kein `removeSandbox`, kein Log danach,
  - werfende Abhängigkeit stoppt die Schleife nicht.
- [ ] `npm run check`

### Task 5: Einbinden

**Dateien:** `index.server.ts`

- [ ] `removal` und `notify` an `createArchiveWatch` übergeben; `attach` mit
  `paseo.hosts` deckt `list` und `remove` ab.
- [ ] Kommentare in `index.server.ts` und `start.ts` anpassen, die sagen, dass
  das Plugin nie eine Sandbox entfernt.
- [ ] `npm run check`
- [ ] Nutzer: `npm run dev:reload`, `npm run dev:logs`.

## Abnahme

Entspricht der Abnahme von M17. Zwei SBX-Workspaces A und B über das Plugin
anlegen. Das Log zeigt `npm run dev:logs`.

1. In A einen Commit anlegen, nicht pushen, A archivieren → spätestens nach 60 s
   `<A>: removed`, der Commit liegt unter `refs/sandboxes/<A>/*` im Haupt-Checkout.
   *(M17, 1)*
2. `sbx ls` zeigt A nicht mehr, `paseo host ls` den Host nicht mehr. *(M17, 2)*
3. Der Workspace-Eintrag von A ist aus der App verschwunden, ohne Spinner.
   *(M17, 3)*
4. B ist weiter `active` und unverändert. *(M17, 4)*
5. In B eine Datei ändern, nicht committen, B archivieren → `kept (uncommitted
   changes)`, eine Benachrichtigung, Sandbox und Host bleiben. Committen → im
   nächsten Durchlauf `removed`. *(M17, 5)*
6. Unit-Tests aus Task 2 bis 4 sind grün (`npm run check`).

Nach der Abnahme: Ergebnis in MILESTONES.md bei M17 eintragen, Test-Sandboxes
mit `sbx rm --force` und Test-Hosts mit `paseo host rm` entfernen.
