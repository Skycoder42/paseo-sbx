# Verwaiste Hosts aufräumen: Umsetzungsplan

> **For agentic workers:** Setze den Plan Task für Task um. Schritte nutzen
> Checkboxen (`- [ ]`) zum Abhaken.

> Grundlage: [MILESTONES.md, M18](../MILESTONES.md#m18--verwaiste-hosts-aufräumen)
> und [H3](../FEASIBILITY.md#h3--viele-hosts-offline-hosts-aufräumen) (Lösungsidee
> „Routine-Check im Mac-Plugin“, Nachtrag zur Abnahme M17).
> Aufbauend auf dem Abgleich aus M16 und dem Entfernen aus M17
> (`server/archive-watch.ts`, `server/sandbox-removal.ts`, Commit `0ee6aef`).

**Goal:** Meldet der Abgleich für einen Host der Sandbox `gone`, weil seine
Sandbox laut erfolgreichem `sbx ls` nicht mehr existiert, trägt das Plugin den
Host aus. Wie in M17 behält die App den Host (Paseo-Bug #8862), also meldet das
Plugin ihn auch hier per Benachrichtigung und Warnzeile.

**Architecture:**

- **Reine Logik** (`server/orphan-hosts.ts`, neu): Entscheidung „austragen oder
  warten“ für die Hosts im Zustand `gone` eines Durchlaufs und die Texte für Log
  und Benachrichtigung. Voll getestet.
- **Einbinden** in die Schleife aus M16/M17: Nach `removeArchived` trägt derselbe
  Durchlauf die verwaisten Hosts aus, einen nach dem anderen, über
  `hosts.remove`. Danach `hostRemoved` und `notify` wie in M17, damit Warnzeile
  und Klick auf Settings → Hosts ohne neuen Client-Code greifen.
- **sbx-Daemon zuerst** (`server/archive-probe.ts`): Vor `sbx ls` fragt der
  Abgleich `sbx daemon status --json`. Läuft der sbx-Daemon nicht, entfällt
  `sbx ls`, und der Durchlauf gilt wie ein gescheitertes `sbx ls`: jeder Host ist
  `unreachable`. Ein `sbx ls` mit Exit-Code ungleich 0 bleibt wie bisher
  `unreachable`. Das gilt für den ganzen Abgleich, also auch für M16 und M17.

**Tech Stack:** TypeScript, Paseo Plugin-SDK 0.18.2 (`context.paseo.hosts.remove`,
`server.notifications.send`), Node, Vitest, oxlint/oxfmt.

## Global Constraints

- Code-, Log- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte macht der Nutzer.
- Kein Umweg über die `paseo`-CLI oder Dateien im Paseo-Home, wo das SDK reicht.
- `sbx`, `paseo`, `ssh`, `dev:reload` und `dev:logs` führt der Nutzer
  aus, nicht der Agent.
- Das Plugin trägt einen Host **nur** nach dem Zustand `gone` aus, nie nach
  `unreachable`, `stopped`, `state-lost`, `creating` oder `active`. Schlägt
  `sbx ls` fehl, ist jeder Host `unreachable` (M16), und nichts wird ausgetragen.
- Hosts ohne Sandbox-Markierung (`sbx-sandbox` in den Metadaten) sieht der
  Abgleich gar nicht (`selectSandboxHosts`), sie bleiben unberührt.
- Das Plugin entfernt in M18 keine Sandbox. Einziges neues `sbx`-Kommando ist
  `sbx daemon status --json`, und es darf den sbx-Daemon nicht starten.
- `npm run check` ist grün.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Auslöser | Ein Host ist in **zwei aufeinanderfolgenden** Durchläufen `gone`. Ein einzelner Durchlauf genügt nicht, damit ein kurzer Aussetzer von `sbx ls` (z. B. beim Neustart des sbx-Daemons) keinen Host kostet. Das Gedächtnis liegt wie in M16 im Prozess; nach einem Plugin-Neustart braucht es wieder zwei Durchläufe (rund 60 s). |
| Host-Status | Nur ein Host, der nicht `online` ist. Ist er trotz fehlender Sandbox `online`, wartet das Plugin (kein Log über das `gone` hinaus); Paseo bemerkt das Ende der Verbindung im nächsten Durchlauf. |
| Entstehende Sandboxes | `gone` setzt schon voraus, dass keine Operation läuft (`creating` geht vor, M16 Zeile 1). Der Host entsteht erst nach erfolgreichem `sbx create` (`start.ts`, Phase `connect`), es gibt also keinen Host vor seiner Sandbox. |
| sbx-Daemon | Vor `sbx ls` prüft `sbx daemon status --json`, ob der sbx-Daemon läuft. Läuft er nicht, scheitert die Abfrage oder ist die Antwort unlesbar, wird kein `sbx ls` ausgeführt, und `listSandboxes` liefert `{ ok: false }` mit Grund (`sbx daemon <status>`). Damit vertraut das Plugin nie einer Liste von einem sbx, dessen Daemon nicht läuft. Exit-Code von `sbx ls` ungleich 0 → ebenfalls `{ ok: false }` (bisher schon so, `execCommand` wirft). „Läuft“ heißt `"status": "running"` ([Task 1](#ergebnis-task-1)). |
| Folge für M16 | Bisher startete `sbx ls` einen gestoppten sbx-Daemon von selbst, die Sandboxes standen danach als `stopped` im Log (M16, Abnahme 2). Jetzt bleibt der Daemon gestoppt, und alle Hosts stehen als `unreachable (sbx daemon …)`. In beiden Fällen handelt das Plugin nicht. |
| Austragen | `hosts.remove(registrationId)` aus dem Kontext der Subscription. Dafür bekommt `gone` `registrationId`, `serverId` und `hostStatus` des Hosts. `describeState` bleibt unverändert (`<name>: gone`). |
| Reihenfolge | Erst `report`, dann `removeArchived` (M17), dann die verwaisten Hosts, einer nach dem anderen. Nach `signal` startet kein weiterer Schritt. |
| Ergebnis | `removed` oder `failed` (`hosts.remove` wirft). `failed` wird im nächsten Durchlauf wiederholt. Gibt es den Host im nächsten Durchlauf nicht mehr, verschwindet auch sein Gedächtnis. |
| Protokoll | Präfix `paseo-sbx: archive-watch`, je Host nur bei Änderung: `<name>: host removed (sandbox gone)`, `<name>: host removal failed (<message>)`. |
| Merkliste und Warnzeile | Nach `removed` mit `serverId` ruft die Schleife `hostRemoved` wie in M17. Die Warnzeile „Remove host <name>“ und der Klick auf Settings → Hosts kommen damit unverändert aus M17 (Task 7). Ohne `serverId` kennt die App den Host nicht, es gibt nichts zu melden außer dem Log. |
| Benachrichtigung | Nur bei `removed`, Schlüssel `orphan-<name>`, Klick öffnet den Screen `host-settings`. Titel „Sandbox host removed“, Text „<name>: the sandbox no longer exists, so its host was removed. Paseo still lists it; remove it in Settings → Hosts (Paseo bug #8862).“ `failed` steht nur im Log, weil der nächste Durchlauf es ohnehin wiederholt. |
| Offline, Sandbox vorhanden | Nicht Teil von M18. Der Abgleich protokolliert ihn schon als `unreachable (host …)` (M16, Zeile 4a). |

### Entscheidungstabelle Austragen

Für einen Host im Zustand `gone`, die erste zutreffende Zeile gilt:

| # | Bedingung | Ergebnis |
|---|---|---|
| 1 | Host ist `online` | warten |
| 2 | im vorigen Durchlauf nicht `gone` (oder erster Durchlauf) | warten |
| 3 | `hosts.remove` wirft | `failed` |
| 4 | sonst | `removed` |

„Warten“ heißt: kein Aufruf, kein Log außer der Zustandszeile aus M16.

## Review Focus

1. **Nur `gone` löst aus:** Für jeden anderen Zustand der M16-Tabelle wird kein
   Host ausgetragen, auch nicht, wenn `sbx ls` fehlschlägt. Getestet in Task 3.
2. **Zwei Durchläufe:** `gone` → aktiv → `gone` trägt nicht aus; zweimal
   hintereinander `gone` schon. Getestet in Task 2.
3. **Kein `sbx ls` ohne laufenden sbx-Daemon:** Daemon gestoppt, Status
   unlesbar oder Abfrage gescheitert → `sbx ls` wird nicht aufgerufen, kein Host
   ausgetragen. Getestet in Task 2.
4. **Nacheinander und abbrechbar:** Nach `signal` wird kein weiterer Host
   ausgetragen. Getestet in Task 3.
5. **Melden nur bei Änderung:** Zweimal dasselbe `failed` ergibt eine Zeile.
   Getestet in Task 3.

---

## Umsetzung

### Task 1: `sbx daemon status` und `sbx ls` prüfen

Offen: das JSON-Format von `sbx daemon status --json`, ob der Befehl einen
gestoppten sbx-Daemon startet, und wie sich `sbx ls --json` bei gestopptem
Daemon verhält (H3).

- [x] Nutzer: Alles läuft, mindestens eine Sandbox aktiv:
  `sbx daemon status --json; echo "exit $?"` → Ausgabe an den Agenten.
- [x] Nutzer: `sbx daemon stop`, dann zweimal hintereinander
  `sbx daemon status --json; echo "exit $?"` (läuft der Daemon nach dem ersten
  Aufruf wieder?), danach `sbx ls --json; echo "exit $?"` → Ausgaben an den
  Agenten.
- [x] Agent: Ergebnis unten festhalten, Parser und Bedingung „läuft“ festlegen,
  H3 ergänzen.

#### Ergebnis Task 1

**2026-12-19, sbx v0.56.0:**

- **Format:** `sbx daemon status --json` gibt ein Objekt mit `status`, `socket`
  und, nur bei laufendem Daemon, `logs` aus. Laufend: `"status": "running"`,
  gestoppt: `"status": "stopped"`, beide Male Exit 0.
- **Kein Start:** Zwei Aufrufe nacheinander melden beide `stopped`, die Abfrage
  startet den Daemon also nicht.
- **`sbx ls` startet den Daemon:** Bei gestopptem Daemon gibt `sbx ls --json`
  `✓ started daemon (7s)` aus und danach die vollständige Liste. Das bestätigt
  M16 (Spike V7). Mit der Vorprüfung ruft das Plugin `sbx ls` in diesem Fall gar
  nicht erst auf.
- **Docker Desktop:** `sbx` hängt nicht von Docker Desktop ab (eigene MicroVMs),
  ein Beenden von Docker Desktop hat keine Auswirkung. Der Fall entfällt; die
  Annahme in H3 („Läuft Docker Desktop oder …“) ist korrigiert.
- **Festlegung:** `parseDaemonStatus` liest nur `status`. `running` → läuft,
  jeder andere String → läuft nicht (mit diesem Wert als Grund), kein Objekt oder
  kein String-`status` → unlesbar. Ein Exit-Code ungleich 0 gilt wie bei
  `sbx ls` als gescheitert.

### Task 2: Entscheidung und Texte

**Dateien:** `server/orphan-hosts.ts` (neu),
`server/__tests__/orphan-hosts.test.ts` (neu), `server/archive-watch.ts`,
`server/__tests__/archive-watch.test.ts`

- [x] `SandboxState` `gone` bekommt `registrationId`, `serverId` und `hostStatus`;
  `classifyLocal` und die Tests anpassen. `describeState` bleibt bei
  `<name>: gone`.
- [x] `selectOrphans(result, previouslyGone): OrphanHost[]` nach Zeilen 1–2 der
  Tabelle. *Umgesetzt:* dazu `goneSandboxes(result)` für das Gedächtnis des
  nächsten Durchlaufs.
- [x] `parseDaemonStatus(stdout): { running: true } | { running: false; status: string } | null`
  nach dem Ergebnis von Task 1. *Umgesetzt* in `server/archive-watch.ts` neben
  `parseSandboxList`.
- [x] `listSandboxes` (`server/archive-probe.ts`): erst `sbx daemon status --json`,
  nur bei `running` dann `sbx ls --json`. Sonst `{ ok: false }` mit
  `sbx daemon <status>`, `sbx daemon status returned no readable status` oder
  dem Text von `describeFailure("sbx daemon status", …)`. Kommentar zu
  „startet einen gestoppten sbx-Daemon“ anpassen.
- [x] `describeOrphanRemoval(name, outcome): { log; notification | null }`.
- [x] Tests: jede Zeile der Tabelle, `gone` → anderer Zustand → `gone`, Host
  ohne `serverId`; Parser mit den Ausgaben aus Task 1, leer und kaputt;
  `listSandboxes` mit Fake-`RunCommand`: Daemon läuft → genau zwei Aufrufe in
  dieser Reihenfolge; läuft nicht, unlesbar, Startfehler, Timeout → kein
  `sbx ls`; `sbx ls` mit Exit-Code ungleich 0 → `{ ok: false }`.
- [x] `npm run check`

### Task 3: Schleife und Einbinden

**Dateien:** `server/archive-watch.ts`, `index.server.ts`, Tests

- [x] Gedächtnis je Sandbox: „im letzten Durchlauf `gone`“ und die Logzeile des
  letzten Ergebnisses. Ein Host, der im Durchlauf fehlt, streicht beides.
- [x] Nach `removeArchived`: `removeOrphans(result, hosts, signal)` nach der
  Tabelle, nacheinander, Abbruch nach `signal`. Nach `removed` `hostRemoved`
  (nur mit `serverId`) und `notify` mit `open` auf `host-settings`.
  *Umgesetzt:* Auch die Benachrichtigung gibt es nur mit `serverId`, wie in den
  Festlegungen („nichts zu melden außer dem Log“). Merken und Benachrichtigen
  teilen sich die Hilfsfunktionen mit M17 (`rememberRemovedHost`, `send`).
- [x] Ein Durchlauf, der als Ganzes scheitert (`{ failed }`), lässt das Gedächtnis
  unverändert: Er zählt weder als `gone` noch als „nicht `gone`“.
- [x] `index.server.ts`: keine neuen Abhängigkeiten nötig; Kommentar zum Abgleich
  um M18 ergänzen. Kommentar zu `hostRemoved` in `ArchiveWatchDeps` und
  `shared/removed-hosts.ts` erwähnt M18.
- [x] Tests mit Fake-Deps:
  - kein `remove` für `active`, `stopped`, `unreachable`, `state-lost`,
    `creating`, `archived` (das bleibt M17),
  - erster Durchlauf `gone` → kein `remove`, zweiter → `remove`, Log,
    `hostRemoved`, eine Benachrichtigung mit Klick-Ziel,
  - `remove` wirft → `failed` im Log, keine Benachrichtigung; nochmal dasselbe →
    keine zweite Zeile; nächster Durchlauf erfolgreich → `removed`,
  - Abbruch nach dem ersten von zwei verwaisten Hosts,
  - gescheiterter Durchlauf zwischen zwei `gone` zählt nicht als Unterbrechung.
- [x] `npm run check`
- [x] Nutzer: `npm run dev:reload`, `npm run dev:logs`.

## Abnahme

Entspricht der Abnahme von M18, Punkt 1 angepasst an Paseo-Bug #8862. Zwei
SBX-Workspaces A und B über das Plugin anlegen. Das Log zeigt `npm run dev:logs`.

1. `sbx rm --force <A>` von Hand → spätestens nach zwei Durchläufen (rund 2 min)
   `<A>: host removed (sandbox gone)` im Log, `paseo host ls` zeigt den Host
   nicht mehr. Eine Benachrichtigung „Sandbox host removed“ erscheint, die
   Seitenleiste zeigt „Remove host <A>“; ein Klick öffnet Settings → Hosts.
   Nach dem Entfernen dort sind Host, Workspace-Eintrag und Warnzeile
   verschwunden, auch nach einem Neustart der App. *(M18, 1; geändert wegen
   #8862)*
2. `sbx daemon stop` → im Log alle Hosts `unreachable (sbx daemon stopped)`,
   `sbx daemon status --json` meldet auch nach mehreren Durchläufen `stopped`
   (kein `sbx ls` hat ihn gestartet), kein Host wird ausgetragen. *(M18, 2)*
3. Während ein neuer SBX-Workspace angelegt wird (M12–M14), wird sein Host nicht
   ausgetragen; er steht als `creating`, danach `active`. *(M18, 3)*
4. Ein Host ohne Sandbox-Markierung (z. B. ein anderer Rechner) bleibt in
   `paseo host ls`. *(M18, 4)*
5. B ist weiter `active` und unverändert.
6. Unit-Tests aus Task 2 und 3 sind grün (`npm run check`). *(M18, 5)*

Nach der Abnahme: Ergebnis in MILESTONES.md bei M18 eintragen, Test-Sandboxes
mit `sbx rm --force` und Test-Hosts mit `paseo host rm` entfernen.
