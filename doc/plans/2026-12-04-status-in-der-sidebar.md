# Status in der Sidebar: Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> Grundlage: [MILESTONES.md, M14.5](../MILESTONES.md#m145--status-in-der-sidebar).
> Aufbauend auf M14 (Commit `3c03c94`, „create workspace in sandbox“). Der
> Spike vom 2026-12-04 hat die Varianten der `SidebarRow` im Footer gezeigt, der
> Spike-Code ist wieder entfernt.

**Goal:** Eine Zeile ganz unten in der linken Sidebar zeigt jederzeit, was das
Plugin gerade tut. Während eine Sandbox entsteht, spiegelt sie den Fortschritt.
Ein Klick führt zum passenden Ort. Später öffnet die Zeile eine Verwaltungsseite.

**Architecture:**

- **Server:** Ein Speicher für Vorgänge (`OperationStore`) im Server-Teil.
  `runStart` und der Watcher melden dort jede Phase. Eine Subscription schickt
  beim Abonnieren die vollständige Liste und danach bei jeder Änderung wieder
  die vollständige Liste. Ein RPC quittiert einen abgeschlossenen Vorgang.
- **Shared:** Schemas, Subscription und RPC, dazu die reine Logik: welcher
  Vorgang angezeigt wird, welcher Text und was ein Klick tut. Diese Logik ist
  testbar, der Client ruft sie nur auf.
- **Client:** Ein `addSidebarFooterItem` mit **einer** `SidebarRow`. Die Zeile
  abonniert die Liste mit `useSubscription` und setzt Klicks in Navigation um.

**Tech Stack:** TypeScript, React (Client), Paseo Plugin-SDK 0.18.2
(`@getpaseo/plugin`, `/server`, `/client`, `/client/ui`), zod, Vitest,
oxlint/oxfmt.

**Spec:** Festgelegt mit dem Nutzer im Gespräch vom 2026-12-04, siehe
[Festlegungen](#festlegungen-dieses-plans).

## Global Constraints

- Code-, UI- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte unten macht der Nutzer.
- `sbx`, `paseo`, `dev:reload` und `dev:logs` führt der Nutzer aus, nicht der Agent.
- Das Plugin entfernt nie eine Sandbox oder einen Host.
- Client-Code (`client/`, `index.client.tsx`) hat keine Unit-Tests (siehe
  `vitest.config.mts`). Entscheidungslogik gehört deshalb nach `shared/` und wird
  dort getestet.
- `npm run check` ist grün.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Ort | `addSidebarFooterItem`, genau eine `SidebarRow`. |
| Icon | Dasselbe wie die Action im Dialog (`ShieldCheck`), unabhängig von der Phase. Die Konstante wandert dazu nach `shared/`, Dialog und Zeile nutzen sie gemeinsam. |
| Rechte Seite | Bei laufendem Vorgang `ActivityIndicator` in Akzentfarbe, bei `ready` das Icon `CircleCheck` in `statusSuccess`, bei `failed` `CircleAlert` in `statusDanger`. Ohne Vorgang nichts. |
| Phasen | Benannt nach den Schritten im Server-Code: `checkout` (`runCheckout`), `create` (`sbx env create` im Terminal), `connect` (`connectHost` und `setUpSandboxWorkspace`), `ready`, `failed`. Ohne Vorgang ist die Zeile im Ruhezustand. |
| Texte | Ruhezustand: „SBX ready“. `checkout`: „Checking out <branch>“ bzw. „Checking out“, solange der Branch noch nicht feststeht. `create`: „Creating <sandbox>“. `connect`: „Connecting <sandbox>“. `ready`: „<sandbox> ready“. `failed`: „<sandbox> failed“. |
| Klick | Ruhezustand: nichts. `checkout`: nichts. `create`, `connect`: zum Terminal `[sbx-create] <sandbox>` springen. `ready`: Workspace auf dem Sandbox-Host öffnen und den Vorgang quittieren, die Zeile fällt auf den nächsten Vorgang oder den Ruhezustand zurück. `failed`: siehe nächste Zeile. |
| Klick bei `failed` | Zum Terminal springen, falls es noch offen ist, und den Vorgang quittieren. Im Terminal steht die vollständige Meldung, auch der Befehl `sbx rm --force <name>`. Ist das Terminal schon zu, wird nur quittiert (entschieden 2026-12-04). |
| Tab beim Sprung zum Terminal | Der Sprung landet im richtigen Workspace, wählt den Terminal-Tab aber nicht aus (FEASIBILITY, Nachtrag M12). Ein Sprung-Screen hilft hier nicht: Screens haben nur `openAgent`, `openWorkspace` und `openBrowser`, kein `openTerminal`. `focus()` nutzt bereits `navigation.openTerminal`. Hingenommen wie in M12. |
| Fehlermeldung | `failed` trägt den Text, der auch im Terminal steht (`describeOutcome`, `describeHostOutcome`, `describeWorkspaceOutcome`). Die Zeile zeigt ihn als Accessibility-Label. |
| Checkout scheitert | Bei `stale` und `failed` aus `runCheckout` verschwindet der Vorgang ohne Fehlerzustand. Das Modal ist in dem Moment noch offen und zeigt die Meldung selbst. |
| `sbx` abgelehnt | Ein abgelehnter Plan endet wie ein Fehler mit Exit-Code ≠ 0 und erscheint als `failed`. Das Plugin kann beides nicht unterscheiden (M12, Abnahme 6). |
| Mehrere Vorgänge | Abgeschlossene Vorgänge (`ready`, `failed`) haben Vorrang, der am frühesten abgeschlossene zuerst. Gibt es keinen, zeigt die Zeile den Vorgang mit der jüngsten Änderung. Nach dem Quittieren rückt der nächste nach. |
| Reihenfolge | Ein globaler Zähler `seq` im Speicher, der bei jeder Änderung steigt. Er ist unabhängig von der Uhr und deshalb eindeutig. |
| Schlüssel | `id` = `randomUUID()` beim Start von `runStart`. Der Sandbox-Name steht erst nach dem Checkout fest. |
| Subscription | Eine für alle Vorgänge, Eingabe `{}`. Jedes Event ist die vollständige Liste, kein Diff. Nach einem Reconnect stimmt der Stand deshalb sofort wieder. |
| Quittieren | RPC `sandbox.operations.dismiss({ id })`. Entfernt nur `ready` und `failed`, sonst passiert nichts. Wirkt auf alle verbundenen Clients. |
| Plugin-Stopp | Ein Vorgang, der mit `aborted` endet, wird nicht mehr gemeldet. Der Speicher verschwindet mit dem Prozess. Was danach gilt, siehe [Neustart und verlorener Zustand](#neustart-und-verlorener-zustand). |
| Verwaltungsseite | Nicht in diesem Plan. Die Zeile ist so gebaut, dass später ein Klick im Ruhezustand `openScreen` aufrufen kann. |

## Neustart und verlorener Zustand

Was passiert in welchem Fall:

| Fall | Server-Speicher | Watcher und Terminal | Folge für die Zeile |
|---|---|---|---|
| App neu geladen, Client verbindet neu | bleibt | laufen weiter | Paseo abonniert neu, die Subscription liefert sofort die vollständige Liste. **Kein Problem.** |
| Plugin neu geladen (`dev:reload`, Update) | weg | Watcher bricht mit `aborted` ab. Das Terminal wartet noch bis zu `HOST_WAIT_SECONDS` auf `host-result` und endet dann ohne Ergebnis. | Die Zeile fällt auf „SBX ready“ zurück. Ein laufender Vorgang ist ohne Hinweis verschwunden, ein noch nicht quittiertes `ready` oder `failed` ebenso. Die Sandbox kann halb fertig sein, also ohne Host oder ohne Workspace. |
| Daemon neu gestartet | weg | Terminal vermutlich ebenfalls weg | wie oben. Zusätzlich fehlt die Terminal-Ausgabe als Hinweis. |

Halb fertige Sandboxes gibt es heute schon (M12, „Nicht enthalten: Fortsetzen
nach einem Plugin-Reload“). Neu ist nur, dass die Zeile den Verlust **verbirgt**,
statt ihn zu zeigen. Vier Wege, damit umzugehen:

| | Ansatz | Was die Nutzerin sieht | Aufwand | Bewertung |
|---|---|---|---|---|
| **A** | **Hinnehmen.** Nur Speicher im Prozess. | Nach dem Neustart „SBX ready“. Ein `ready` hat die Benachrichtigung bereits gezeigt, ein Abbruch mitten im Ablauf bleibt unbemerkt. | keiner | Für Entwicklung und seltene Neustarts vertretbar. Ehrlich ist es nicht. |
| **B** | **Speichern und als unterbrochen markieren.** Jede Änderung landet zusätzlich in einer JSON-Datei. Beim Start liest der Server sie ein. `ready` und `failed` bleiben, wie sie sind. Ein Vorgang in `checkout`, `create` oder `connect` wird zu `failed` mit dem Text „Interrupted by a plugin restart. Check `sbx ls` and remove the sandbox with `sbx rm --force <name>` if needed.“ | Den unterbrochenen Vorgang als Fehler, mit dem Weg zum Aufräumen. | klein: ein Datei-Adapter am Speicher und ein Test für das Einlesen | **Empfehlung.** Ehrlich und billig. Passt zu „das Plugin entfernt nie selbst“. |
| **B′** | Wie B, aber in den Workspace-Metadaten des Mac-Workspace `[sbx-create] …` statt in einer Datei (`setMetadata`, P7). | wie B | klein bis mittel | Paseo speichert das selbst, es braucht keinen eigenen Pfad. Der Workspace wird aber für die nächste Sandbox wiederverwendet. Die Metadaten bräuchten deshalb eine Map nach Sandbox-Name. Das SDK hat keinen Datenordner für Plugins, B braucht dafür einen festen Pfad. |
| **C** | **Fortsetzen.** Zusätzlich `statusDir` und `terminalId` speichern. Beim Start hängt sich der Server wieder an die Statusdatei bzw. setzt bei `connect` neu an. | Der Vorgang läuft nach dem Neustart weiter. | hoch: `connectHost` und `setUpSandboxWorkspace` müssen wiederholbar sein, der Host darf nicht doppelt eingetragen werden. | Erst sinnvoll zusammen mit M15 (Neustart). Außerhalb dieses Meilensteins. |
| **D** | **Aus der Wirklichkeit rekonstruieren.** Beim Start `sbx ls`, `hosts.list()` (Metadaten `sbx-sandbox`) und Workspaces abgleichen. | Sandboxes ohne Host oder ohne Workspace als Warnung. | mittel bis hoch | Das ist der Abgleich aus M16 und M18 und die Datenbasis der späteren Verwaltungsseite. Er sagt, *was* da ist, aber nicht, *ob* gerade etwas läuft. Ergänzt B, ersetzt es nicht. |

**Entscheidung (2026-12-04):** Ansatz A. Der Speicher wird so geschnitten,
dass B später ein reiner Zusatz ist (`OperationStore` mit `snapshot()`, später
`restore(list)`). [Task 6](#task-6-optional-zustand-speichern-ansatz-b) bleibt als
Vorlage im Plan und wird in diesem Meilenstein **nicht** umgesetzt. C und D
gehören zu M15 bis M18.

## Navigation aus der Footer-Zeile

Die Props eines Sidebar-Items (`PluginSidebarItemProps`) haben **kein**
`navigation`, nur `openScreen` und `openPopover`. Laut SDK geht trotzdem:

- **Zum Terminal auf dem Mac:** `usePaseo().terminals.ref(terminalRef).focus()`.
  Das Modal macht das heute schon (`client/start-section.tsx`), mit dem `ref`
  aus `useTerminals({ hosts: [hostId], where: … })`. Intern ruft `focus()`
  `navigation.openTerminal(ref)` auf, mit dem Host des `ref`.
- **Zum Workspace auf dem Sandbox-Host:** Dafür gibt es kein `focus()`.
  `navigation.openWorkspace({ workspaceId, serverId })` haben nur Screens,
  Panels und `onNotificationOpen`. Kandidat: ein unsichtbarer **Sprung-Screen**.
  Die Zeile ruft `openScreen({ screenId: "open-workspace", params: { workspaceId, serverId } })`
  auf. Der Screen ruft beim Mount `navigation.openWorkspace(...)` auf und
  verschwindet damit wieder.

Beides prüft [Task 1](#task-1-spike-navigation-aus-der-footer-zeile), bevor
etwas gebaut wird.

## Verhältnis zum Plan „Sprung in den SBX-Workspace“

[2026-12-03-sprung-in-sbx-workspace.md](2026-12-03-sprung-in-sbx-workspace.md)
ist noch offen. Er überschneidet sich mit diesem Plan:

- **Task 1 dort** (Sprung aus der Benachrichtigung mit `onNotificationOpen`)
  bleibt unabhängig sinnvoll. Er ändert dasselbe `notify` in `start.ts`. Wer ihn
  zuerst umsetzt, ist egal, der andere zieht nach.
- **Tasks 2 bis 4 dort** (Status-Panel je Workspace mit eigenem Status-Speicher
  und Subscription je Workspace) decken sich weitgehend mit diesem Plan. Die
  Zeile zeigt den Status bereits, und ein Klick öffnet den fertigen Workspace.
  Es fehlt nur der automatische Sprung, solange die Nutzerin im Terminal ist.
  **Entscheidung (2026-12-04):** Dieser Plan wird zuerst umgesetzt. Den Plan
  „Sprung in den SBX-Workspace“ räumt der Nutzer danach auf, und das nicht im
  Rahmen dieses Plans.

## Review Focus

1. **Vorrang bei mehreren Vorgängen:** `ready` von A, `create` von B, danach
   ändert sich B. Die Zeile bleibt bei A, bis A quittiert ist, dann zeigt sie B.
   Getestet in Task 2 (`pickDisplayed`).
2. **Zwei abgeschlossene Vorgänge:** Der früher abgeschlossene kommt zuerst,
   egal ob `ready` oder `failed`. Getestet in Task 2.
3. **Quittieren eines laufenden Vorgangs:** Das passiert nicht, der Vorgang
   bleibt. Getestet in Task 3.
4. **Ein Listener wirft:** Die übrigen bekommen die Liste trotzdem, der Fehler
   landet im Log. Getestet in Task 3.
5. **Plugin-Stopp mitten im Ablauf:** Nach `aborted` kommt keine weitere
   Meldung. Getestet in Task 4.
6. **Reconnect:** Die Subscription liefert beim Abonnieren sofort die
   vollständige Liste. Getestet in Task 3 (`watch` ruft sofort auf).

---

## Umsetzung

### Task 1: Spike, Navigation aus der Footer-Zeile

Ein Wegwerf-Stand, der nicht committet wird.

- [x] **Step 1: Spike bauen (Agent).**
  - `addSidebarFooterItem` mit einer `SidebarRow` „SBX spike“. Ein Klick öffnet
    ein Popover mit drei Buttons:
    1. **„Focus terminal“:** sucht mit `useTerminals({ hosts: [host.id], where: (t) => t.ref.id === TERMINAL_ID })`
       ein Terminal und ruft `paseo.terminals.ref(t.ref).focus()` auf.
       `TERMINAL_ID` ist eine Konstante aus dem Log eines letzten Laufs
       (`-> terminal <id>`).
    2. **„Open workspace (screen)“:** `openScreen({ screenId: "open-workspace", params: { workspaceId: WS_ID, serverId: SERVER_ID } })`.
       Der Screen ruft in `useEffect` `navigation?.openWorkspace(...)` auf und
       loggt, ob `navigation` da ist. `WS_ID` und `SERVER_ID` kommen aus dem Log
       (`workspace <name>: created <id>`) und aus `paseo host ls --json`.
    3. **„Log hosts“:** loggt `host.id` aus den Props und `useHosts()`.
  - Eine Test-Subscription `spike.ping`, die beim Abonnieren und danach alle
    5 s einen Zähler schickt. Die Zeile zeigt den Zähler.

- [x] **Step 2: Prüfen (Nutzer).**
  1. „Focus terminal“ wechselt in den Mac-Workspace mit dem Terminal.
  2. „Open workspace“ öffnet den Workspace auf dem Sandbox-Host. Bleibt der
     Sprung-Screen sichtbar, flackert er, und was macht „Zurück“?
  3. `host.id` der Zeile ist die `serverId` des Mac-Hosts. Die Zeile erscheint
     genau einmal, auch wenn ein Sandbox-Host verbunden ist.
  4. Nach `npm run dev:reload` zählt die Zeile wieder ab 0. Damit ist belegt,
     dass Paseo die Subscription nach einem Plugin-Reload neu aufbaut.
  5. Nach einem Neuladen der App zählt sie weiter, statt bei 0 zu beginnen.

- [x] **Step 3: Entscheidung, Ergebnis hier eintragen.**
  - **1 bis 5 tragen** → Tasks 2 bis 5 wie geplant.
  - **Sprung-Screen trägt nicht** (bleibt stehen, flackert stark oder kaputtes
    „Zurück“): Bei `ready` öffnet die Zeile stattdessen ein Popover mit dem Text
    „Open it from the notification or the sidebar“. Gab es Task 1 des
    Sprung-Plans, steht dort zusätzlich der Klick auf die Benachrichtigung. Der
    Nutzer entscheidet vor Task 5.
  - **`host.id` ≠ Mac-`serverId` oder Zeile mehrfach** → Task 5 filtert auf den
    Host, dessen Server-Teil die Vorgänge kennt. Der Plan wird vorher angepasst.

  Danach den Spike-Code entfernen (Agent, von Hand).

  **Ergebnis (2026-12-04):** Alle fünf Punkte tragen, Tasks 2 bis 5 wie geplant.
  1. `terminals.ref(ref).focus()` aus dem Popover der Footer-Zeile springt zum
     Terminal. ✅
  2. Der Sprung-Screen `open-workspace` öffnet den Workspace auf dem
     Sandbox-Host. ✅
  3. `host.id` der Zeile ist die `serverId` des Mac-Hosts (`srv_…` aus
     `useHosts()`), auch wenn ein Sandbox-Host online ist. ✅
  4. Nach `dev:reload` beginnen `tick` und `sub` neu, die Zeile abonniert
     selbst wieder. ✅
  5. Nach einem Neuladen der App zählt `tick` weiter, `sub` steigt auf #2.
     Der Server-Speicher übersteht das Neuladen, der Client abonniert neu. ✅

  Der Spike-Code ist entfernt.

### Task 2: Vertrag und Anzeige-Logik

**Files:**
- Create: `plugin/shared/operations.ts`, Test `plugin/shared/__tests__/operations.test.ts`
- Create: `plugin/shared/icon.ts` (die Konstante `SANDBOX_ICON = "ShieldCheck"`)
- Modify: `plugin/client/sandbox-action.tsx` (nutzt `SANDBOX_ICON`)

**Interfaces:**

```ts
// shared/operations.ts
export const operationPhaseSchema = z.enum(["checkout", "create", "connect", "ready", "failed"]);

export const operationSchema = z.object({
  id: z.string(),
  /** Increases on every change of any operation; orders "most recent". */
  seq: z.number().int(),
  /** Set once the operation reached ready or failed; orders the finished ones. */
  finishedSeq: z.number().int().nullable(),
  phase: operationPhaseSchema,
  branch: z.string().nullable(),
  sandboxName: z.string().nullable(),
  /** The sbx-create terminal on the Mac host, from `create` on. */
  terminal: z.object({ workspaceId: z.string(), terminalId: z.string() }).nullable(),
  /** The sandbox workspace, only in `ready`. */
  workspace: z.object({ workspaceId: z.string(), serverId: z.string() }).nullable(),
  /** The terminal text of the failure, only in `failed`. */
  message: z.string().nullable(),
});
export type Operation = z.infer<typeof operationSchema>;

export const operationsEvents = defineSubscription({
  name: "sandbox.operations",
  input: z.object({}),
  event: z.object({ operations: z.array(operationSchema) }),
});

export const dismissOperationRpc = defineRpc({
  name: "sandbox.operations.dismiss",
  input: z.object({ id: z.string() }),
  output: z.object({ dismissed: z.boolean() }),
});

/** The operation the row shows: the earliest finished one, else the most recently changed one, else null. */
export function pickDisplayed(operations: readonly Operation[]): Operation | null;

/** The row's label; "SBX ready" for null. */
export function describeOperation(operation: Operation | null): string;

export type RowAction =
  | { kind: "none" }
  | { kind: "focus-terminal"; workspaceId: string; terminalId: string }
  | { kind: "open-workspace"; workspaceId: string; serverId: string; dismiss: string }
  | { kind: "focus-terminal-and-dismiss"; workspaceId: string; terminalId: string; dismiss: string }
  | { kind: "dismiss"; id: string };

/** What a press on the row does. */
export function rowAction(operation: Operation | null): RowAction;
```

- [x] **Step 1: Tests schreiben** (`shared/__tests__/operations.test.ts`).
  - `pickDisplayed` als `it.each`:
    - leer → `null`.
    - ein Vorgang in `create` → dieser.
    - zwei laufende, B mit höherem `seq` → B.
    - `ready` (A) und `create` (B, höheres `seq`) → A.
    - `failed` (A, `finishedSeq` 5) und `ready` (B, `finishedSeq` 3) → B.
  - `describeOperation` für alle Phasen und `null`, auch `checkout` ohne Branch
    und `failed` ohne Sandbox-Name (Fallback „SBX failed“).
  - `rowAction`:
    - `null` und `checkout` → `none`.
    - `create` und `connect` mit Terminal → `focus-terminal`, ohne Terminal → `none`.
    - `ready` mit Workspace → `open-workspace`, ohne Workspace → `dismiss`.
    - `failed` mit Terminal → `focus-terminal-and-dismiss`, ohne → `dismiss`.
  - `operationsEvents.event` weist ein Event ohne `operations` ab.

- [x] **Step 2: Tests laufen lassen, sie schlagen fehl.**
  Run: `cd plugin && npx vitest run shared/__tests__/operations.test.ts`
  Expected: FAIL.

- [x] **Step 3: Umsetzen.** Reine Funktionen ohne Zugriff auf den SDK-Laufzeitteil
  außer `defineRpc`/`defineSubscription`. `SANDBOX_ICON` in `sandbox-action.tsx`
  übernehmen.

- [x] **Step 4: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.

### Task 3: Speicher für Vorgänge auf dem Server

**Files:**
- Create: `plugin/server/operations.ts`, Test `plugin/server/__tests__/operations.test.ts`

**Interfaces:**

```ts
// server/operations.ts
export interface OperationStore {
  /** Adds an operation in `checkout` and returns its id. */
  begin(input: { branch: string | null }): string;
  /** Changes an operation; ignores unknown ids. Sets seq, and finishedSeq on ready/failed. */
  update(id: string, patch: Partial<Omit<Operation, "id" | "seq" | "finishedSeq">>): void;
  /** Removes an operation without a trace (checkout stale/failed, plugin stop). */
  drop(id: string): void;
  /** Removes a finished operation; false for running or unknown ones. */
  dismiss(id: string): boolean;
  snapshot(): Operation[];
  /** Calls `listener` at once with the snapshot, then after every change. Returns the removal. */
  watch(listener: (operations: Operation[]) => void | Promise<void>): () => void;
}
export function createOperationStore(newId?: () => string): OperationStore;
```

`snapshot()` und eine spätere `restore()` sind die Naht für Ansatz B.

- [x] **Step 1: Tests schreiben.**
  - *„reports the snapshot at once and after every change“*.
  - *„increases seq on every change and sets finishedSeq once“*: erst `ready`
    setzt `finishedSeq`, eine spätere Änderung ändert es nicht.
  - *„dismisses finished operations only“*: `create` → `false` und bleibt;
    `ready`/`failed` → `true` und weg; unbekannte id → `false`.
  - *„drops an operation without reporting it as finished“*.
  - *„ignores updates of unknown ids“*, ohne Event.
  - *„stops reporting after the watcher was removed“*.
  - *„keeps reporting to others when a listener throws or rejects“*, mit
    `console.error`.

- [x] **Step 2: Tests laufen lassen, sie schlagen fehl.**
  Run: `cd plugin && npx vitest run server/__tests__/operations.test.ts`
  Expected: FAIL.

- [x] **Step 3: Umsetzen.** Eine `Map` nach `id`, ein `Set` von Listenern, ein
  Zähler für `seq`. Listener werden einzeln mit `try`/`catch` bzw.
  `Promise.resolve(...).catch(...)` aufgerufen. `newId` ist standardmäßig
  `randomUUID` aus `node:crypto`.

- [x] **Step 4: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.

### Task 4: Phasen aus dem Ablauf melden

**Files:**
- Modify: `plugin/server/start.ts`, `plugin/server/__tests__/start.test.ts`
- Modify: `plugin/index.server.ts`

**Interfaces:**
- `StartDeps.operations: Pick<OperationStore, "begin" | "update" | "drop">`.

- [x] **Step 1: Tests schreiben** (`start.test.ts`, mit einem echten
  `createOperationStore()` und `snapshot()` als Prüfung).
  - Beim Start: ein Vorgang in `checkout` mit `branch` aus der Eingabe.
  - `runCheckout` liefert `stale` oder `failed` → kein Vorgang mehr.
  - Terminal geöffnet → `create` mit `sandboxName`, `branch` aus dem Checkout,
    `terminal: { workspaceId, terminalId }`.
  - Öffnen des Terminals scheitert → kein Vorgang mehr. Das Modal zeigt den
    Fehler.
  - Exit-Code 0 → `connect`.
  - Exit-Code ≠ 0, `terminal-closed`, `timed-out` → `failed` mit dem Text von
    `describeOutcome`.
  - Host nicht online, `daemon-timeout`, `add-failed` → `failed` mit dem
    Terminal-Text aus `describeHostOutcome`.
  - Workspace scheitert → `failed` mit dem Text aus `describeWorkspaceOutcome`.
  - Workspace angelegt → `ready` mit `workspace: { workspaceId, serverId }`.
  - `aborted` an beliebiger Stelle → keine Änderung nach dem Abbruch.

- [x] **Step 2: Tests laufen lassen, sie schlagen fehl.**
  Run: `cd plugin && npx vitest run server/__tests__/start.test.ts`
  Expected: FAIL.

- [x] **Step 3: Umsetzen.**
  - `runStart`: `begin` vor `runCheckout`. Die `id` wird an `watchAndLog`,
    `connectAndReport` und `connectAndCreate` durchgereicht.
  - `connectAndCreate` liefert zusätzlich, ob und womit der Ablauf endete. Die
    Texte für `failed` sind dieselben wie die des Terminals (`report.terminal`),
    damit Terminal und Zeile dasselbe sagen.
  - `index.server.ts`: ein Store in `contribute`. Dazu
    `server.handle(operationsEvents, (_input, { push, signal }) => { const stop = store.watch((operations) => push({ operations })); signal.addEventListener("abort", stop, { once: true }); })`
    und `server.handle(dismissOperationRpc, ({ id }) => ({ dismissed: store.dismiss(id) }))`.

- [x] **Step 4: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.

- [ ] **Step 5: Commit (Nutzer).** Tasks 2 bis 4 gemeinsam.

### Task 5: Zeile in der Sidebar

**Files:**
- Create: `plugin/client/sidebar-status.tsx`
- Create (je nach Task 1): `plugin/client/open-workspace-screen.tsx`
- Modify: `plugin/index.client.tsx`

**Interfaces:**
- Consumes: `operationsEvents`, `dismissOperationRpc`, `pickDisplayed`,
  `describeOperation`, `rowAction`, `SANDBOX_ICON` (Tasks 2 bis 4).

- [x] **Step 1: Zeile umsetzen.** `SidebarStatus({ theme, host, openScreen })`:
  - `useSubscription(operationsEvents, {}, (event) => setOperations(event.operations))`,
    die Liste in `useState`. Bis zum ersten Event gilt sie als leer, also
    „SBX ready“.
  - `const shown = pickDisplayed(operations)`. Damit
    `<SidebarRow icon={SANDBOX_ICON} label={describeOperation(shown)} onPress={…} trailing={…} />`.
    `active` bleibt aus, bis es die Verwaltungsseite gibt.
  - `trailing`: laufend → `ActivityIndicator size="small"` in
    `theme.colors.accent`. `ready` → `Icon name="CircleCheck"` in
    `statusSuccess`. `failed` → `Icon name="CircleAlert"` in `statusDanger`.
    `null` → nichts.
  - `onPress` setzt `rowAction(shown)` um:
    - `focus-terminal…`: `useTerminals({ hosts: [host.id], where: … })` liefert
      das Terminal des angezeigten Vorgangs, wie in `start-section.tsx`. Danach
      `paseo.terminals.ref(t.ref).focus()`. Ist das Terminal nicht da, passiert
      nichts außer einem eventuellen `dismiss`.
    - `open-workspace`: der in Task 1 gewählte Weg, danach `dismiss`.
    - `dismiss`: `useRpc(dismissOperationRpc)`. Ein Fehler landet in
      `console.error`, die Zeile bleibt, wie sie ist.
  - `useMemo` und `useCallback` dort, wo `react-perf` es verlangt. Kein
    `oxlint-disable`.
- [x] **Step 2: Registrieren.** In `index.client.tsx`
  `client.addSidebarFooterItem({ id: "sandbox-status", title: "SBX", Component: SidebarStatus })`,
  dazu der Sprung-Screen aus Task 1, falls gewählt. Die Cleanup-Funktionen aller
  Registrierungen gibt `contribute` gesammelt zurück.
- [x] **Step 3: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.

  **Umgesetzt (2026-12-04):** `client/sidebar-status.tsx`,
  `client/open-workspace-screen.tsx` (Sprung-Screen aus Task 1, zeigt kurz
  `Loading`), Registrierung in `index.client.tsx`. Abweichung: `SidebarRow` hat
  kein Accessibility-Label. Die Fehlermeldung hängt deshalb am roten Icon rechts
  (`View accessibilityLabel`).
- [ ] **Step 4: Abnahme (Nutzer).** Siehe [Abnahme](#abnahme).
- [ ] **Step 5: Commit (Nutzer).**

### Task 6 (optional): Zustand speichern, Ansatz B

**Nicht Teil dieses Meilensteins** (Entscheidung 2026-12-04: Ansatz A). Bleibt als
Vorlage, falls B oder B′ später kommt. Der Plan wird vorher
um Dateipfad bzw. Metadaten-Schlüssel ergänzt.

- [ ] **Step 1: Tests schreiben.**
  - `restore` übernimmt `ready` und `failed` unverändert.
  - `restore` macht aus `checkout`, `create` und `connect` ein `failed` mit dem
    Text „Interrupted by a plugin restart …“ und dem Sandbox-Namen, falls er
    bekannt ist.
  - `seq` läuft nach `restore` über dem höchsten gelesenen Wert weiter.
  - Eine kaputte oder fehlende Datei ergibt eine leere Liste und einen
    Log-Eintrag, keinen Absturz.
- [ ] **Step 2: Umsetzen.** Ein Listener am Store schreibt atomar
  (`.tmp` + `rename`, wie `host-result`). `contribute` liest beim Start und ruft
  `restore` auf.
- [ ] **Step 3: Prüfen.** `npm run check` grün. Abnahme-Schritt 7 mit
  erwartetem `failed` statt „SBX ready“.

## Abnahme

1. Ohne Vorgang zeigt die Zeile ganz unten in der Sidebar „SBX ready“, mit dem
   Icon der Action im Dialog und ohne Inhalt rechts. Ein Klick tut nichts.
2. Sandbox anlegen. Nach „Continue“ zeigt die Zeile „Checking out <branch>“ mit
   Spinner, danach „Creating <name>“. Ein Klick während `create` springt in den
   Mac-Workspace mit dem Terminal.
3. Plan im Terminal freigeben. Die Zeile zeigt „Connecting <name>“, ein Klick
   springt ebenfalls zum Terminal.
4. Am Ende zeigt die Zeile „<name> ready“ mit grünem Haken. Ein Klick öffnet den
   Workspace auf dem Sandbox-Host, danach steht wieder „SBX ready“ da.
5. Plan im Terminal ablehnen (`N`). Die Zeile zeigt „<name> failed“ mit rotem
   Icon. Ein Klick springt zum Terminal mit der Meldung, die Zeile steht danach
   auf „SBX ready“.
6. Zwei Sandboxes kurz nacheinander anlegen. Die Zeile folgt der zuletzt
   geänderten. Wird die erste fertig, bleibt „<erste> ready“ stehen, auch wenn
   sich die zweite weiter ändert. Nach dem Klick zeigt die Zeile die zweite.
7. Während `create` `npm run dev:reload`. Die Zeile verbindet neu und zeigt
   „SBX ready“ (Ansatz A). Der Vorgang ist ohne Hinweis verschwunden, das ist so
   gewollt.
8. Die App neu laden, während ein Vorgang läuft. Die Zeile zeigt danach sofort
   wieder den laufenden Vorgang.
9. `npm run check` und die CI sind grün.

### Task 7: Doku

**Files:**
- Modify: `doc/MILESTONES.md`, `doc/DESIGN.md`, `doc/FEASIBILITY.md`, `plugin/README.md`

- [ ] **Step 1: Doku nachziehen.**
  - **MILESTONES:** M14.5 ✅ in Übersicht und Überschrift, „Ergebnis (Datum)“
    mit dem Ergebnis aus Task 1 und dem Hinweis, dass Ansatz A gilt. Ansatz B
    als Zeile bei den optionalen Meilensteinen eintragen. „Stand“
    aktualisieren.
  - **FEASIBILITY:** Abschnitt zu P1 bzw. P2 ergänzen: Sidebar-Footer, Navigation
    aus einem Sidebar-Item (`terminals.ref().focus()` und Sprung-Screen),
    Subscription nach Plugin-Reload.
  - **DESIGN:** In den Schritten 8 bis 10 die Zeile als dritten Kanal neben
    Terminal und Benachrichtigung nennen.
  - **README:** ein Absatz zur Zeile in der Sidebar.
- [ ] **Step 2: Commit (Nutzer), danach CI grün.**
