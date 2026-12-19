# Archivieren erkennen: Umsetzungsplan

> **For agentic workers:** Setze den Plan Task für Task um. Schritte nutzen
> Checkboxen (`- [ ]`) zum Abhaken.

> Grundlage: [MILESTONES.md, M16](../MILESTONES.md#m16--archivieren-erkennen) und
> die [Entscheidung in P3](../FEASIBILITY.md#entscheidung-spike-m16-2026-12-06-abgleich-der-registry-per-ssh).
> Aufbauend auf M14.5. Der Spike vom 2026-12-06 hat den Mechanismus mit einem
> Wegwerf-Skript bestätigt, das Skript ist wieder entfernt.

**Goal:** Das Plugin auf dem Mac erfährt, dass ein SBX-Workspace archiviert wurde,
auch wenn das passierte, während der Mac-Daemon aus war. Es protokolliert das und
tut sonst nichts.

**Architecture:**

- **Reine Logik** (`server/archive-watch.ts`): Auswahl der Sandbox-Hosts aus
  `paseo.hosts.list()`, Parser für die Ausgaben von `sbx ls` und der SSH-Abfrage, dazu `classify`, das aus diesen
  Daten den Zustand einer Sandbox bestimmt. Voll getestet.
- **Abfragen** (`server/archive-probe.ts`): `listSandboxHosts` über das SDK
  (`paseo.hosts`), `listSandboxes` und `readSandbox` über `RunCommand` (wie
  `probeSandboxDaemon`). Alle übersetzen Fehler in Werte und werfen nie.
- **Schleife** (`createArchiveWatch` in `server/archive-watch.ts`): läuft,
  solange mindestens eine Seitenleiste die Subscription `operationsEvents` offen
  hält, und nutzt deren `context.paseo`. Ein Durchlauf beim Verbinden, danach
  alle 60 s. Protokolliert nur Änderungen je Sandbox. Endet mit der letzten
  Subscription oder dem Plugin.
- **Einbinden** im Handler von `operationsEvents` (`index.server.ts`).
  `contribute()` selbst hat keinen Paseo-Client (`PluginServerContext` ohne
  `paseo`), ein Subscription-Kontext schon, gültig bis zu seinem `signal`.

**Tech Stack:** TypeScript, Paseo Plugin-SDK 0.18.2 (`execCommand` aus
`@getpaseo/plugin/server`, `context.paseo.hosts` aus dem Subscription-Kontext), Node, Vitest, oxlint/oxfmt.

## Global Constraints

- Code-, Log- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte macht der Nutzer.
- Kein Umweg über die `paseo`-CLI oder Dateien im Paseo-Home, wo das SDK reicht.
- `sbx`, `paseo`, `ssh`, `dev:reload` und `dev:logs` führt der Nutzer aus, nicht
  der Agent.
- Das Plugin entfernt nie eine Sandbox oder einen Host. In M16 ändert es gar
  nichts, es protokolliert nur.
- Der Abgleich fragt **nie** eine Sandbox ab, die laut `sbx ls` nicht läuft. SSH
  würde sie wecken (FEASIBILITY P3, Spike V4/V5).
- `npm run check` ist grün.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Welche Sandboxes | Hosts mit der Metadaten-Markierung `sbx-sandbox` (`HOST_METADATA_KEY`). Sandboxes ohne markierten Host (z. B. von Hand angelegte) bleiben außen vor. |
| Host-Liste | `paseo.hosts.list()` aus dem Subscription-Kontext. Liefert je Host `metadata` und `serverId` (`@getpaseo/protocol` `hosts.d.ts`). Nicht die CLI, siehe [Ergebnis Task 1](#ergebnis-task-1). |
| Auslöser | Die Subscription `operationsEvents`, die die Seitenleiste (`client/sidebar-status.tsx:41`) immer offen hält. Jede offene Subscription meldet ihren `paseo.hosts` an und ab. Die Schleife läuft, solange mindestens eine angemeldet ist, und nutzt die zuletzt angemeldete. Ohne offene App gibt es keinen Abgleich; ein in der Zeit archivierter Workspace fällt beim nächsten Öffnen auf. Das ist gewollt. |
| Zustände | `archived`, `active`, `stopped`, `gone`, `unreachable`, `state-lost`, `creating`. Bedeutung siehe [Entscheidungstabelle](#entscheidungstabelle). |
| Transport | `ssh -o BatchMode=yes -o ConnectTimeout=5 <name>.sbx <skript>`, das Abfrage-Skript als ein Argument. Timeout `COMMAND_TIMEOUT_MS` (10 s). Nicht `sbx exec`: gleich wirksam, aber im Spike langsamer, und SSH ist der Weg, den Paseo selbst nutzt. |
| Abfrage in der Sandbox | Ein Aufruf liest `~/.paseo/server-id` und `~/.paseo/projects/workspaces.json`. Ausgabe: erste Zeile `server-id <id>` (leer, wenn die Datei fehlt), danach die Registry. Fehlt die Registry: Exit 3. |
| Daemon-Kennung | Die `serverId` des Hosts muss zur `server-id` in der Sandbox passen. Sonst `state-lost`: Der Daemon in der Sandbox hat sein `~/.paseo` verloren und ist neu. Fehlt eine der beiden, wird nicht verglichen. |
| Zuordnung in der Registry | Einträge mit `metadata["paseo-sbx"].role == "sandbox"` und `.sandbox == <name>`. Mindestens einer mit `archivedAt == null` → `active`. Alle mit `archivedAt` → `archived`. Keiner → `state-lost`. |
| Sandbox im Aufbau | Hat der Vorgangs-Speicher (M14.5) für die Sandbox einen Vorgang in `checkout`, `create` oder `connect`, gilt `creating`, ohne Abfrage. Zwischen „Host eingetragen“ und „Workspace angelegt“ stünde sonst kurz `state-lost` im Log. Nach einem Plugin-Neustart ist der Speicher leer (Ansatz A aus M14.5); eine dabei unterbrochene Sandbox erscheint dann als `state-lost`. Für M16 hingenommen, M17 darf `state-lost` nie zerstören. |
| Intervall | Erster Durchlauf, sobald die erste Subscription angemeldet ist, danach 60 s **nach dem Ende** des vorigen. Durchläufe überlappen nie. |
| Parallelität | Die SSH-Abfragen eines Durchlaufs laufen nacheinander, nach einem Abbruch startet keine weitere. Nachtrag 2026-12-19: Parallele sbx-Prozesse warten auf dieselbe Docker-Anmeldung (`another sbx process is refreshing the Docker sign-in`), ein Durchlauf startet deshalb höchstens einen sbx-Proxy zur Zeit. |
| Host nicht online | Nachtrag 2026-12-19: Meldet Paseo den Host nicht als `online`, fragt der Abgleich die Sandbox nicht ab (Zeile 4a). Beim Wiederverbinden würde SSH nur mit Paseo um denselben sbx-Proxy konkurrieren und ohnehin scheitern. Archivieren lässt den Host online, die Erkennung wartet höchstens, bis Paseo wieder verbunden ist. Ein Daemon mit verlorenem Zustand, mit dem Paseo nicht verbindet, erscheint dadurch als `unreachable` statt `state-lost`. |
| Protokoll | `console.log` mit Präfix `paseo-sbx: archive-watch`. Je Sandbox nur, wenn sich der Zustand gegenüber dem vorigen Durchlauf ändert, beim ersten Durchlauf also jede. Ein Durchlauf ohne Hosts schreibt nichts. Fehler der Host-Liste und von `sbx ls` werden ebenfalls nur bei Änderung protokolliert. Sichtbar mit `npm run dev:logs`. |
| Gedächtnis | Nur im Prozess. Bleibt erhalten, wenn die letzte Subscription geht und später wieder eine kommt (kein erneutes Log beim Wiederverbinden). Nach einem Plugin-Neustart protokolliert der erste Durchlauf alle Zustände neu, auch ein schon bekanntes `archived`. Für M16 genügt das, M17 handelt dann jedes Mal neu. |
| Plugin-Stopp | `createArchiveWatch` nimmt das `stopped.signal` aus `contribute()`. Ein laufender Durchlauf endet, danach wird nichts mehr protokolliert, auch wenn noch Subscriptions angemeldet sind. Dasselbe gilt, wenn die letzte Subscription geht. |

### Entscheidungstabelle

Reihenfolge der Prüfung, die erste passende Zeile gilt:

| # | Bedingung | Zustand | Log-Detail |
|---|---|---|---|
| 1 | Vorgang für die Sandbox in `checkout`, `create`, `connect` | `creating` | – |
| 1a | – (vor allen Sandboxes) `paseo.hosts.list()` wirft | Durchlauf `failed` | `host list failed: <message>` |
| 2 | `sbx ls --json` schlägt fehl oder liefert kein JSON-Array | `unreachable` | `sbx ls failed with exit code <n>: <erste Zeile stderr>` bzw. `sbx ls returned no JSON array` (Texte von `describeFailure`) |
| 3 | Sandbox fehlt in `sbx ls` | `gone` | – |
| 4 | `status` ≠ `running` | `stopped` | `<status>` |
| 4a | Paseo-Status des Hosts ≠ `online` | `unreachable` | `host <status>` |
| 5 | SSH endet mit Exit ≠ 0 und ≠ 3, Timeout oder Startfehler | `unreachable` | `ssh failed with exit code <n>: <erste Zeile stderr>`, `ssh did not answer within 10 s` (Texte von `describeFailure`) |
| 6 | Exit 3 (Registry fehlt) | `state-lost` | `no workspace registry` |
| 7 | Registry kein JSON-Array | `unreachable` | `workspace registry not readable` |
| 8 | `server-id` ≠ `serverId` des Hosts (beide bekannt) | `state-lost` | `daemon id <neu> != host <alt>` |
| 9 | kein markierter Eintrag | `state-lost` | `no workspace marked for this sandbox` |
| 10 | ein markierter Eintrag mit `archivedAt == null` | `active` | `<workspaceId>` |
| 11 | sonst | `archived` | `<workspaceId> at <archivedAt>` |

`archived` entsteht nur in Zeile 11, also nur bei lesbarer Registry, passender
Daemon-Kennung und einem markierten Eintrag mit `archivedAt`. Ein Formatwechsel
der Registry landet in 7, 9 oder 10.

## Review Focus

1. **Kein Wecken:** Für `stopped`, `gone`, `creating`, bei fehlschlagendem
   `sbx ls` und bei einem Host, der nicht `online` ist, wird kein `ssh`
   aufgerufen. Getestet in Task 4.
2. **Kein falsches `archived`:** Jede Zeile 1–10 der Tabelle hat einen Test, der
   zeigt, dass sie nicht `archived` ergibt. Getestet in Task 2.
3. **Zwei Workspaces für dieselbe Sandbox** (z. B. einer archiviert, einer
   aktiv) → `active`. Getestet in Task 2.
4. **Log nur bei Änderung:** Zwei gleiche Durchläufe schreiben einmal. Getestet
   in Task 4.
5. **Plugin-Stopp während eines Durchlaufs:** Kein Log danach, keine weitere
   Runde. Getestet in Task 4.
6. **Werfende Abhängigkeit:** Ein Fehler in einer Abfrage stoppt die Schleife
   nicht. Getestet in Task 4.
7. **An- und Abmelden:** Zwei Subscriptions starten genau eine Schleife. Geht
   eine, läuft sie mit der anderen weiter; geht die letzte, endet sie ohne
   weiteres Log. Getestet in Task 4.

---

## Umsetzung

### Task 1: Host-Liste im Plugin-Prozess prüfen

Der Mac-Daemon wird von der App gestartet. Ob `paseo` dort auf dem `PATH` liegt,
ist nicht belegt. `sbx` liegt dort (Vorprüfung, M10).

- [x] Vorübergehend in `contribute()` einmal
  `execCommand("paseo", ["host", "ls", "--json"], { timeout: COMMAND_TIMEOUT_MS })`
  aufrufen und Exit, die ersten 200 Zeichen von stdout und `process.env.PATH`,
  `process.env.PASEO_HOME` und `os.homedir()` protokollieren.
- [x] Nutzer: `npm run dev:reload`, `npm run dev:logs`, Ausgabe an den Agenten.
- [x] Entscheidung festhalten (in diesem Plan, Abschnitt
  [Ergebnis Task 1](#ergebnis-task-1)):
  - **Läuft `paseo host ls --json`:** CLI nutzen. Die Ausgabe ist ein öffentliches
    Format mit `metadata` und `serverId` je Host.
  - **Sonst:** `<PASEO_HOME oder ~/.paseo>/hosts.json` lesen (JSON-Array von
    Host-Einträgen mit `connection`, `metadata` und `serverId`, siehe
    `paseo:packages/server/src/server/connected-hosts/index.ts:36, 74`). Internes
    Format wie die Registry, gleiche Begründung wie in P3.
- [x] Probe-Code wieder entfernen.

#### Ergebnis Task 1

**2026-12-06: technisch gingen beide, gewählt ist das SDK.** Im Plugin-Prozess
lief `paseo host ls --json` mit Exit 0 in rund 180 ms und lieferte das JSON-Array
der Hosts. `paseo` liegt auf dem `PATH` des Daemons, `PASEO_HOME` ist gesetzt
(`~/.paseo`), `hosts.json` wäre lesbar. Probe-Code ist entfernt.

Entscheidung mit dem Nutzer: **kein CLI-Umweg.** Die Host-Liste kommt aus
`context.paseo.hosts.list()` der Subscription `operationsEvents`, die die
Seitenleiste immer offen hält (Festlegung „Auslöser“). Dass ein Workspace bei
geschlossener App bis zum nächsten Öffnen unbemerkt liegen bleibt, ist in
Ordnung. Vorbild für einen Client, der länger als ein Aufruf lebt:
`watchAndLog` in `server/start.ts:122` nutzt `context.paseo` des `startRpc`
weiter, nachdem der RPC geantwortet hat.

### Task 2: Parser und Entscheidungslogik

**Dateien:** `server/archive-watch.ts` (neu), `server/__tests__/archive-watch.test.ts` (neu)

- [x] Typen:
  ```ts
  export type SandboxState =
    | { kind: "archived"; workspaceId: string; archivedAt: string }
    | { kind: "active"; workspaceId: string }
    | { kind: "stopped"; status: string }
    | { kind: "gone" }
    | { kind: "unreachable"; reason: string }
    | { kind: "state-lost"; reason: string }
    | { kind: "creating" };

  export interface SandboxHost { sandboxName: string; serverId: string | null }

  /** The sandboxes from `sbx ls`, name → status; `ok: false` when it failed. */
  export type SandboxList = { ok: true; status: Map<string, string> } | { ok: false; reason: string };

  export type RemoteRead =
    | { kind: "ok"; serverId: string | null; registry: string }
    | { kind: "no-registry" }
    | { kind: "failed"; reason: string };
  ```
- [x] `selectSandboxHosts(entries: HostEntry[]): SandboxHost[]` (Einträge aus
  `paseo.hosts.list()`): Hosts mit nicht leerem `metadata["sbx-sandbox"]`, Name
  aus der Markierung, leere `serverId` → `null`. Gleiche Namen nur einmal (der
  erste mit `serverId` gewinnt, sonst der erste).
- [x] `parseSandboxList(json): Map<string, string> | null`: JSON-Array, je
  Eintrag `name` → `status` (Spike: `running`, `stopped`). `null`, wenn kein
  Array.
- [x] `parseRemoteOutput(stdout): { serverId: string | null; registry: string }`:
  erste Zeile `server-id <id>` bzw. `server-id ` (leer → `null`), Rest Registry.
- [x] Entscheidung nach der [Entscheidungstabelle](#entscheidungstabelle), in
  zwei Teilen, damit die Schleife nur bei Bedarf fragt:
  - `classifyLocal({ host, creating, list }): SandboxState | null`,
    Zeilen 1–4a (4a seit 2026-12-19); `null` heißt „läuft, abfragen“.
  - `classifyRemote(host, remote): SandboxState`, Zeilen 5–11.
  - `classify({ host, creating, list, remote })` verbindet beide (für die Tests
    der ganzen Tabelle).
- [x] `describeState(name, state): string` für das Log, z. B.
  `dart-app-main-k3f9: archived (wks_…, 2026-12-06T13:56:29.816Z)`.
- [x] Tests:
  - jede Zeile der Tabelle einmal, mit dem erwarteten Zustand,
  - Zeilen 1–10 jeweils mit einem markierten, archivierten Eintrag in der
    Registry, damit sichtbar ist, dass die frühere Zeile gewinnt,
  - zwei markierte Einträge (einer archiviert, einer aktiv) → `active`,
  - Eintrag für eine andere Sandbox und Eintrag ohne `paseo-sbx` → ignoriert,
  - `role: "terminal"` mit passendem Namen → ignoriert,
  - `server-id` leer oder Host ohne `serverId` → kein Vergleich,
  - Parser: kaputtes JSON, falsche Typen, Hosts ohne Markierung oder
    `serverId`, doppelte Hosts.
- [x] `npm run check`

### Task 3: Abfragen

**Dateien:** `server/archive-probe.ts` (neu), `server/__tests__/archive-probe.test.ts` (neu)

Alle drei Funktionen werfen nie. `listSandboxes` und `readSandbox` nehmen
`run: RunCommand = execCommand`.

- [x] `listSandboxHosts(hosts)` → `{ ok: true; hosts: SandboxHost[] } | { ok: false; reason }`.
  `hosts` ist die Teilmenge `{ list(): Promise<{ hosts: … }> }` von
  `context.paseo.hosts` (wie `HostApi` in `sandbox-workspace.ts:78`). Behält
  Hosts mit nicht leerem `metadata[HOST_METADATA_KEY]`, `serverId` leer → `null`.
  Wirft `list()`, wird daraus `{ ok: false, reason: message }`.
- [x] `listSandboxes(run)` → `SandboxList`. `sbx ls --json`, Timeout
  `COMMAND_TIMEOUT_MS`. Fehler über `describeFailure("sbx", error)`.
  Achtung: Ein gestoppter sbx-Daemon wird hier mitgestartet und braucht bis 8 s
  (Spike V7). Das liegt unter dem Timeout.
- [x] `readSandbox(name, run)` → `RemoteRead`. Aufruf:
  ```ts
  run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", `${name}.sbx`, REMOTE_SCRIPT], …)
  ```
  `execCommand` hat kein stdin. `ssh` fügt alle Argumente nach dem Host mit
  Leerzeichen zusammen und gibt sie der Login-Shell in der Sandbox. Das Skript
  geht deshalb als **ein** Argument mit, ohne `sh -c` und ohne eigenes Quoting.
  Es ist POSIX-sh und läuft so in jeder Login-Shell.
  ```sh
  home="${PASEO_HOME:-$HOME/.paseo}"
  printf 'server-id %s\n' "$(cat "$home/server-id" 2>/dev/null)"
  cat "$home/projects/workspaces.json" 2>/dev/null || exit 3
  ```
  Exit 3 → `no-registry`, sonst Fehler → `failed` mit `describeFailure("ssh", …)`.
  `sbx ls` meldet Fehler mit `describeFailure("sbx ls", …)`; `classifyLocal`
  übernimmt den Text unverändert. `HostList` steht in `archive-watch.ts`.
  Der Test hält den genauen Argumentvektor fest.
- [x] Tests mit einem Fake-`RunCommand` (wie `probeSandboxDaemon` in
  `host.test.ts`): Argumente und Timeout, Erfolg, Exit 3, Exit 255, Timeout
  (`killed`), `ENOENT`. Für `listSandboxHosts` ein Fake-`hosts`: Auswahl nach
  Markierung, fehlende `metadata`, werfendes `list()`.
- [x] `npm run check`

### Task 4: Abgleich und Schleife

**Dateien:** `server/archive-watch.ts`, `server/__tests__/archive-watch.test.ts`

- [x] `reconcile(deps, hosts, signal?): Promise<Map<string, SandboxState> | { failed: string }>`:
  1. `listSandboxHosts`. Fehlschlag → `{ failed }`. Keine Hosts → leere Map, kein
     `sbx ls`.
  2. `listSandboxes` einmal.
  3. Je Host: `creating` aus `deps.busySandboxes()`. Nur wenn `classifyLocal`
     `null` liefert (Sandbox läuft, kein Vorgang, `sbx ls` ok, Host `online`),
     `readSandbox` aufrufen. Die Abfragen laufen nacheinander; nach `signal`
     startet keine weitere (Nachtrag 2026-12-19, vorher parallel).
- [x] `createArchiveWatch(deps, stopped, { intervalMs = 60_000 })` →
  `{ attach(hosts: HostList, signal: AbortSignal): void; idle(): Promise<void> }`.
  `idle()` endet, sobald kein Lauf mehr aktiv ist (für Tests). `attach` meldet einen
  Client an, bis sein `signal` abbricht. Die erste Anmeldung startet die
  Schleife, die letzte Abmeldung oder `stopped` beendet sie (eigener
  `AbortController` je Lauf). Jeder Durchlauf nimmt die zuletzt angemeldete,
  noch offene `hosts`. Das Gedächtnis gehört zu `createArchiveWatch`, nicht zum
  Lauf. Schleife wie `poll` in `host.ts` mit `deps.sleep(ms, signal)`. Je Durchlauf `reconcile`, dann
  `report`: vergleicht mit dem vorigen Ergebnis (Zustand und Detail) und ruft
  `deps.log` nur für Änderungen auf. Verschwundene Hosts werden aus dem
  Gedächtnis gestrichen, ohne Log. Ein werfendes `reconcile` wird protokolliert,
  die Schleife läuft weiter. Ein fehlgeschlagener Durchlauf (Zeile 1a oder Wurf) schreibt
  `run failed: <reason>`, nur bei Änderung, und lässt das Gedächtnis der Sandboxes unberührt.
  Ein neuer Lauf wartet das Ende eines abgebrochenen ab, damit Durchläufe nie überlappen. Nach `signal.aborted` kein Log mehr.
  ```ts
  /** The subset of `context.paseo.hosts` used here. */
  export interface HostList {
    list(): Promise<{ hosts: { serverId: string | null; metadata?: Record<string, string> }[] }>;
  }
  export interface ArchiveWatchDeps {
    listSandboxHosts(hosts: HostList): Promise<{ ok: true; hosts: SandboxHost[] } | { ok: false; reason: string }>;
    listSandboxes(): Promise<SandboxList>;
    readSandbox(name: string): Promise<RemoteRead>;
    /** Sandbox names with an operation in checkout, create or connect. */
    busySandboxes(): Set<string>;
    log(message: string): void;
    sleep(ms: number, signal: AbortSignal): Promise<void>;
  }
  ```
- [x] Tests mit Fake-Deps:
  - kein `readSandbox` für `stopped`, `gone`, `creating` und bei fehlschlagendem
    `sbx ls`,
  - kein `sbx ls` ohne Hosts,
  - erster Durchlauf protokolliert jede Sandbox, ein gleicher zweiter nichts,
    eine Änderung genau eine Zeile,
  - `active` → `archived` erzeugt die Zeile `…: archived (…)`,
  - `reconcile` wirft im ersten Durchlauf → Log, zweiter Durchlauf läuft,
  - Abbruch während `sleep` und während `readSandbox` → keine weitere Zeile,
    Promise endet,
  - zwei `attach` → ein Lauf; erste abgemeldet → nächster Durchlauf mit der
    zweiten `hosts`; beide abgemeldet → kein Durchlauf mehr; erneutes `attach`
    → neuer Lauf, gleicher Zustand wird nicht erneut protokolliert,
  - `stopped` bricht ab, obwohl noch angemeldet; späteres `attach` startet
    nichts.
- [x] `npm run check`

### Task 5: Einbinden

**Dateien:** `index.server.ts`, `server/operations.ts` (falls nötig)

- [x] In `contribute()` nach dem Anlegen von `operations`:
  ```ts
  const archiveWatch = createArchiveWatch(
    {
      listSandboxHosts: (hosts) => listSandboxHosts(hosts),
      listSandboxes: () => listSandboxes(),
      readSandbox: (name) => readSandbox(name),
      busySandboxes: () => busySandboxes(operations.snapshot()),
      log: (message) => console.log(`paseo-sbx: archive-watch ${message}`),
      sleep,
    },
    stopped.signal,
  );
  ```
  Im Handler von `operationsEvents` zusätzlich
  `archiveWatch.attach(context.paseo.hosts, signal)`.
  `busySandboxes(list)` ist eine kleine reine Funktion (Vorgänge in `checkout`,
  `create`, `connect` mit `sandboxName`), getestet in
  `operations.test.ts`. `sleep` steht heute lokal in `server/start.ts:156`
  (`delay` aus `node:timers/promises`); dieselbe Zeile in `index.server.ts` nutzen
  oder exportieren. Umgesetzt: `sleep` aus `server/start.ts` exportiert,
  `busySandboxes` in `server/operations.ts`.
- [x] `npm run check`
- [ ] Nutzer: `npm run dev:reload`, `npm run dev:logs` → sobald die App
  verbunden ist, eine Zeile je SBX-Workspace mit `active`.

## Abnahme

Entspricht der Abnahme von M16. Vorher zwei SBX-Workspaces A und B über das
Plugin anlegen. Das Log zeigt `npm run dev:logs`.

1. A in der App archivieren → spätestens nach 60 s
   `archive-watch <A>: archived (…)`. Für B keine neue Zeile. *(M16, 1 und 4)*
2. `sbx daemon stop` → `<A>` und `<B>` werden `stopped`, kein `archived` für B.
   Danach weckt Paseos Wiederverbinden die Sandboxes (S6), B wird wieder
   `active`. *(M16, 2)*
3. Paseo-App und Mac-Daemon beenden. B in der Sandbox archivieren:
   `sbx exec <B> paseo workspace archive <id>` (ID aus dem Log). Mac-Daemon
   und App starten → im ersten Durchlauf `<B>: archived (…)`. *(M16, 3)*
4. Während eine neue Sandbox entsteht (M12–M14), steht sie im Log als
   `creating`, danach `active`, nie `state-lost`.
5. Unit-Tests aus Task 2 bis 5 sind grün (`npm run check`). *(M16, 5)*

Nach der Abnahme: Ergebnis in MILESTONES.md bei M16 eintragen, Test-Sandboxes
mit `sbx rm --force` und Test-Hosts mit `paseo host rm` entfernen.
