# Sprung in den SBX-Workspace: Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> Grundlage: [MILESTONES.md, M14](../MILESTONES.md#m14--workspace-anlegen) und die
> optionale Zeile „Sprung in den neuen Workspace“,
> [DESIGN.md, Schritt 10](../DESIGN.md#ablauf-beim-anlegen-eines-sbx-workspaces),
> [FEASIBILITY.md, P2](../FEASIBILITY.md). Umgesetzt ist M14 bis einschließlich
> Commit `3c03c94` („create workspace in sandbox“).

**Goal:** Ist der SBX-Workspace angelegt, kommt der Nutzer ohne Suchen hinein: Wer
noch im Workspace mit dem `sbx`-Terminal ist, springt automatisch. Alle anderen
springen mit einem Klick auf die Benachrichtigung.

**Was die M14-Abnahme gezeigt hat (2026-12-03):**

- `open: { type: "workspace", workspaceId }` einer Benachrichtigung kennt keinen
  Host. Die App sucht den Workspace auf dem Mac und zeigt „Workspace not
  available“.
- `sbx` übernimmt beim Klonen den echten `origin`, der Workspace erscheint unter
  dem richtigen Projekt. Das zunächst geplante Umstellen von `origin` entfällt.

**Architecture:** Einen Workspace auf einem anderen Host öffnet nur der Client,
mit `navigation.openWorkspace({ workspaceId, serverId })`. Diese `navigation`
haben nur bestimmte Stellen: der Handler `client.onNotificationOpen`, Screens und
Panels. Deshalb gibt es zwei Wege:

1. **Benachrichtigung (Task 1):** Der Server schickt `workspaceId` und `serverId`
   als `data`. Ein Client-Handler springt beim Klick.
2. **Status-Panel (Tasks 2 bis 4):** Nach dem Start öffnet das Modal neben dem
   Terminal ein kleines Panel des Plugins. Es abonniert den Status der Sandbox
   beim Server und springt, sobald der Workspace fertig ist. Ein Panel ist nur
   gerendert, solange sein Workspace offen ist. Damit springt es nur, wenn der
   Nutzer noch dort ist. Ob das so stimmt, prüft der Spike in Task 2.

**Tech Stack:** TypeScript, React (Client), Paseo Plugin-SDK 0.18.2
(`@getpaseo/plugin`, `/server`, `/client`, `/client/ui`), zod, Vitest,
oxlint/oxfmt.

**Spec:** [MILESTONES.md, M14](../MILESTONES.md#m14--workspace-anlegen),
festgelegt mit dem Nutzer im Gespräch vom 2026-12-03: „direkt springen, wenn
erkennbar ist, dass der Nutzer noch im Terminal-Workspace ist; sonst entscheidet
der Nutzer zwischen ‚immer springen‘ und einem Modal“.

## Global Constraints

- Code-, UI- und Terminal-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits, kein Staging, keine Branch-Wechsel durch den Agenten. Die
  Commit-Schritte unten macht der Nutzer.
- `sbx`, `paseo`, `dev:reload` und `dev:logs` führt der Nutzer aus, nicht der Agent.
- Das Plugin entfernt nie eine Sandbox oder einen Host.
- Client-Code (`client/`, `index.client.tsx`) hat keine Unit-Tests (siehe
  `vitest.config.mts`). Entscheidungslogik gehört deshalb nach `shared/` und wird
  dort getestet. Der Client ruft sie nur auf.
- `npm run check` ist grün.

## Festlegungen dieses Plans

| Frage | Festlegung |
|---|---|
| Benachrichtigung | Kein `open` mehr. `data: { sandboxName, workspaceId, serverId }`. Der Handler ignoriert `data` in anderer Form. |
| Wann springt das Panel | Nur bei einem Wechsel von `waiting` auf `ready`, den das Panel selbst miterlebt. Meldet das Abo beim Öffnen sofort `ready`, etwa weil der Nutzer später zurückkommt, springt es nicht und zeigt einen Button „Open workspace“. |
| Schlüssel des Status | Die `workspaceId` des Workspace mit dem `sbx`-Terminal auf dem Mac. Das Panel kennt sie aus seinen Props. Das Plugin verwendet diesen Workspace für die nächste Sandbox wieder, dann ersetzt deren Status den alten. |
| Status bei Fehlern | `ended` mit dem Text, der auch im Terminal steht. Das Panel zeigt ihn an und springt nicht. |
| Ort des Panels | `location: "explorer"`, also neben dem Terminal, sodass das Terminal sichtbar bleibt. Der Spike prüft das. |
| Status im Speicher | Nur im Server-Prozess, nicht auf Platte. Nach einem Neustart des Plugins kennt der Server ihn nicht mehr. Das Panel zeigt dann „unknown“. |

## Review Focus

1. **Panel öffnet erst, nachdem der Workspace schon fertig ist:** Erwartet:
   kein Sprung, Button „Open workspace“. Getestet in Task 3 (`shouldJump`).
2. **Zwei Sandboxen nacheinander im selben Workspace:** Der Status der zweiten
   ersetzt den der ersten. Ein offenes Panel sieht `waiting` und springt bei
   `ready` in den **neuen** Workspace. Getestet in Task 3.
3. **Abo bricht ab und verbindet neu:** Paseo abonniert nach einem Reconnect neu,
   und der Server liefert sofort den aktuellen Status. Wer `ready` schon gesehen
   hat, springt nicht ein zweites Mal. Getestet in Task 3 (`shouldJump` mit
   `ready` → `ready`).
4. **`data` einer Benachrichtigung in falscher Form:** Erwartet: kein Sprung,
   kein Fehler. Getestet in Task 1.
5. **Ein Listener wirft:** Die übrigen bekommen den Status trotzdem, der Fehler
   landet im Log. Getestet in Task 3.

---

## Umsetzung

### Task 1: Sprung aus der Benachrichtigung

**Files:**
- Create: `plugin/shared/sandbox-ready.ts`, Test `plugin/shared/__tests__/sandbox-ready.test.ts`
- Modify: `plugin/server/start.ts`, `plugin/server/__tests__/start.test.ts`
- Modify: `plugin/index.client.tsx`

**Interfaces:**
- Produces (in `shared/sandbox-ready.ts`):

  ```ts
  export const sandboxReadySchema = z.object({
    sandboxName: z.string().min(1),
    workspaceId: z.string().min(1),
    serverId: z.string().min(1),
  });
  export type SandboxReady = z.infer<typeof sandboxReadySchema>;

  /** The ready data of a notification, or null when `data` has another shape. */
  export function parseSandboxReady(data: unknown): SandboxReady | null;
  ```

  `StartDeps.notify` nimmt statt `open` ein optionales `data?: SandboxReady`.

- [ ] **Step 1: Tests schreiben.**
  - `sandbox-ready.test.ts`:
    - *„accepts the ready data of a notification“*:
      `{ sandboxName: "a", workspaceId: "ws_1", serverId: "srv_1" }` kommt
      unverändert zurück, ein zusätzliches Feld fällt weg.
    - *„rejects other data“* als `it.each`: `undefined`, `null`, `"ws_1"`, `{}`,
      ohne `serverId`, `serverId: ""`, `serverId: 1` → `null`.
  - `start.test.ts`:
    - Der Erfolgs-Test erwartet statt `open` das Feld
      `data: { sandboxName: name, workspaceId: "ws_1", serverId: "srv_1" }`.
    - Der Fehlschlag-Test bleibt bei `toHaveBeenCalledExactlyOnceWith` ohne
      `data`.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl.**
  Run: `cd plugin && npx vitest run shared/__tests__/sandbox-ready.test.ts server/__tests__/start.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Umsetzen.**
  - `shared/sandbox-ready.ts` mit `safeParse`.
  - `start.ts`: `connectAndCreate` liefert bei `created` ein `ready: SandboxReady`
    statt `open`. `connectAndReport` hängt es als `data` an.
  - `index.client.tsx`: `client.onNotificationOpen(({ event, navigation }) => …)`.
    `parseSandboxReady(event.data)`. Bei `null` passiert nichts, sonst
    `navigation.openWorkspace({ workspaceId, serverId })`. Die Cleanup-Funktion
    gibt `contribute` zurück.

- [ ] **Step 4: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.

- [ ] **Step 5: Abnahme (Nutzer).** `npm run dev:reload`, Sandbox anlegen, auf
  „Sandbox workspace ready“ klicken.
  - Erwartet: Der Workspace auf dem Sandbox-Host öffnet sich.
  - Zusätzlich: Klappt das auch bei einer System-Benachrichtigung, während die
    App im Hintergrund ist?
  - Nebenbei die offenen Punkte der M14-Abnahme:
    - Abnahme 4: Auf dem Mac ist kein weiterer lokaler Workspace entstanden.
    - Abnahme 5: `git fetch sandbox-<name>` holt einen Commit aus der Sandbox.
    - Die Zeit von „sbx fertig“ bis „ready“ grob notieren.

- [ ] **Step 6: Commit (Nutzer).**

### Task 2: Spike, Status-Panel neben dem Terminal

Ein Wegwerf-Stand, der nicht committet wird. Er klärt, ob ein Panel den Weg trägt.

- [ ] **Step 1: Spike bauen (Agent).**
  - `client.addWorkspacePanel({ id: "sandbox-status", title: "Sandbox", icon: "ShieldCheck", locations: ["explorer"], Component })`.
  - Die Komponente loggt Mount und Unmount mit `console.log` und zeigt ihre
    `workspaceId`. Ein Button „Jump“ ruft
    `navigation.openWorkspace({ workspaceId, serverId })` mit zwei Konstanten
    auf. Die Werte kommen aus dem Log des letzten Laufs
    (`workspace <name>: created <id>`) und der Host-Liste.
  - Ein Timer springt 20 s nach dem Mount automatisch auf dieselbe Weise.
  - `Started` in `client/start-section.tsx` ruft nach dem Fokus auf das Terminal
    `client.openPanel("sandbox-status", { workspaceId, location: "explorer" })`
    auf. `client` kommt per Closure aus `contribute`, wie die Komponente
    registriert wird.

- [ ] **Step 2: Prüfen (Nutzer).**
  1. Öffnet sich das Panel neben dem Terminal, ohne dem Terminal den Fokus zu
     nehmen? Bleibt das Terminal sichtbar?
  2. Springt der Timer nach 20 s, solange du im Workspace bleibst?
  3. Wechselst du vor Ablauf in einen anderen Workspace: Kommt „unmount“ im Log
     (`npm run dev:logs` bzw. Konsole des Clients), und bleibt der Sprung aus?
  4. Wechselst du nur auf einen anderen Tab im selben Workspace: Bleibt das
     Panel gemountet?

- [ ] **Step 3: Entscheidung, Ergebnis hier eintragen.**
  - **Punkte 1 bis 3 tragen** → Tasks 3 und 4 wie geplant.
  - **Panel bleibt gemountet, wenn der Workspace gewechselt wird** → Die
    Bedingung „nur, wenn du noch dort bist“ ist so nicht erkennbar. Nutzer
    entscheidet zwischen „immer springen“ und einem Modal. Der Plan wird dafür
    angepasst, bevor es weitergeht.
  - **Panel öffnet nicht neben dem Terminal oder stört es** → anderen Ort
    (`"workspace"`) testen. Trägt auch der nicht, gilt dieselbe Entscheidung wie
    im Punkt davor.

  Danach den Spike-Stand verwerfen (`git checkout` der geänderten Dateien
  **durch den Nutzer**, oder der Agent macht die Änderungen von Hand rückgängig).

### Task 3: Status der Sandbox auf dem Server

**Files:**
- Create: `plugin/shared/sandbox-status.ts`, Test `plugin/shared/__tests__/sandbox-status.test.ts`
- Create: `plugin/server/sandbox-status.ts`, Test `plugin/server/__tests__/sandbox-status.test.ts`
- Modify: `plugin/server/start.ts`, `plugin/server/__tests__/start.test.ts`, `plugin/index.server.ts`

**Interfaces:**
- Consumes: `sandboxReadySchema` (Task 1).
- Produces:

  ```ts
  // shared/sandbox-status.ts
  export const sandboxStatusSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("unknown") }),
    z.object({ kind: z.literal("waiting"), sandboxName: z.string() }),
    z.object({ kind: z.literal("ready"), ...sandboxReadySchema.shape }),
    z.object({ kind: z.literal("ended"), sandboxName: z.string(), message: z.string() }),
  ]);
  export type SandboxStatus = z.infer<typeof sandboxStatusSchema>;

  export const sandboxStatusEvents = defineSubscription({
    method: "sandbox.status",
    input: z.object({ workspaceId: z.string() }),
    event: sandboxStatusSchema,
  });

  /** Whether the panel jumps: only when it saw this sandbox go from waiting to ready. */
  export function shouldJump(previous: SandboxStatus | undefined, next: SandboxStatus): boolean;

  // server/sandbox-status.ts
  export interface SandboxStatusStore {
    set(workspaceId: string, status: SandboxStatus): void;
    /** Calls `listener` at once with the current status ("unknown" if none), then on every change. */
    watch(workspaceId: string, listener: (status: SandboxStatus) => void | Promise<void>): () => void;
  }
  export function createSandboxStatusStore(): SandboxStatusStore;
  ```

  `StartDeps.setStatus(workspaceId: string, status: SandboxStatus): void`.

- [ ] **Step 1: Tests schreiben.**
  - `shared/__tests__/sandbox-status.test.ts`, `shouldJump` als `it.each`:
    - `waiting(a)` → `ready(a)`: `true`.
    - `undefined` → `ready(a)`: `false` (Panel kam zu spät).
    - `ready(a)` → `ready(a)`: `false` (neu verbunden).
    - `waiting(a)` → `ready(b)`: `false` (ein Status ging verloren, im Zweifel
      nicht springen).
    - `waiting(a)` → `ended(a)`, `unknown` → `ready(a)`: `false`.
  - `server/__tests__/sandbox-status.test.ts`:
    - *„reports unknown for a workspace without status“*.
    - *„reports the current status at once and every change after“*.
    - *„keeps the statuses of workspaces apart“*.
    - *„stops reporting after the watcher was removed“*.
    - *„keeps reporting to others when a listener throws or rejects“*, mit
      `console.error`.
  - `start.test.ts`, im Block „connecting the host and the workspace“:
    - Nach dem Öffnen des Terminals: `setStatus(<Mac-Workspace>, { kind: "waiting", sandboxName })`.
    - Bei `created`: `{ kind: "ready", sandboxName, workspaceId: "ws_1", serverId: "srv_1" }`.
    - Bei `failed` und `daemon-timeout`: `{ kind: "ended", sandboxName, message: <Terminal-Text> }`.
    - Bei einem Exit-Code ungleich 0: `ended` mit dem Text von `describeOutcome`.
    - Beim Stopp des Plugins: kein Aufruf nach `waiting`.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl.**
  Run: `cd plugin && npx vitest run shared/__tests__/sandbox-status.test.ts server/__tests__/sandbox-status.test.ts server/__tests__/start.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Umsetzen.**
  - `server/sandbox-status.ts`: eine `Map` mit dem Status je Workspace und eine
    `Map` mit einem `Set` von Listenern je Workspace.
  - `start.ts`: `setStatus` an den genannten Stellen. Der Schlüssel ist die
    `workspaceId` des Mac-Workspace aus `runStart`, sie wird an `watchAndLog` und
    `connectAndReport` weitergereicht.
  - `index.server.ts`: ein Store in `contribute`,
    `setStatus: (id, status) => store.set(id, status)`. Dazu
    `server.handle(sandboxStatusEvents, ({ workspaceId }, { push, signal }) => …)`:
    `watch(workspaceId, push)`, beim Abbruch von `signal` den Listener entfernen.

- [ ] **Step 4: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.

- [ ] **Step 5: Commit (Nutzer).**

### Task 4: Status-Panel im Client

Nur, wenn der Spike in Task 2 Step 3 „Punkte 1 bis 3 tragen“ ergeben hat.

**Files:**
- Create: `plugin/client/sandbox-status-panel.tsx`
- Modify: `plugin/client/start-section.tsx`, `plugin/client/sandbox-action.tsx`, `plugin/client/sandbox-modal-content.tsx` (falls `openPanel` durchgereicht werden muss)
- Modify: `plugin/index.client.tsx`

**Interfaces:**
- Consumes: `sandboxStatusEvents`, `shouldJump`, `SandboxStatus` (Task 3).

- [ ] **Step 1: Panel umsetzen.** `SandboxStatusPanel({ workspaceId, navigation, theme })`:
  - `useSubscription(sandboxStatusEvents, { workspaceId }, onEvent)`. Den
    vorigen Status in einem `useRef` halten. Bei `shouldJump(previous, next)`
    `navigation.openWorkspace({ workspaceId: next.workspaceId, serverId: next.serverId })`.
  - Anzeige je Status, Texte:

    | Status | Text | Button |
    |---|---|---|
    | `unknown` | „No sandbox is being created in this workspace.“ | – |
    | `waiting` | „Creating <name>. This workspace switches to the sandbox once it is ready.“ | – |
    | `ready` | „<name> is ready.“ | „Open workspace“ |
    | `ended` | `message` | – |

  - Ist `navigation` nicht da (ältere App), fehlt der Button, und es gibt
    keinen Sprung.
  - Bausteine aus `client/modal-parts.tsx` wiederverwenden, wo sie passen.
- [ ] **Step 2: Registrieren und öffnen.**
  - `index.client.tsx`: `addWorkspacePanel` mit der Konfiguration aus dem Spike.
  - `Started` öffnet das Panel nach dem Fokus auf das Terminal, wie im Spike.
- [ ] **Step 3: Prüfen.**
  Run: `cd plugin && npm run check`
  Expected: grün.
- [ ] **Step 4: Abnahme (Nutzer).**
  1. Sandbox anlegen und im Workspace bleiben. Das Panel zeigt „Creating …“,
     und wenn der Workspace fertig ist, öffnet die App ihn von selbst. Die
     Benachrichtigung kommt zusätzlich.
  2. Sandbox anlegen und vor dem Ende in einen anderen Workspace wechseln. Es
     gibt keinen Sprung, nur die Benachrichtigung. Ein Klick darauf öffnet den
     Workspace.
  3. Danach in den Workspace mit dem Terminal zurückkehren. Das Panel zeigt
     „<name> is ready.“ und „Open workspace“, und der Button öffnet den
     Workspace.
  4. Eine Sandbox mit Fehler, etwa ohne laufenden Daemon. Das Panel zeigt den
     Fehlertext, es gibt keinen Sprung.
- [ ] **Step 5: Commit (Nutzer).**

## Abschluss

### Task 5: Doku, auch für den Abschluss von M14

Die Doku zu M14 ist noch nicht nachgezogen. Sie wird hier zusammen mit dem
Sprung erledigt.

**Files:**
- Modify: `doc/MILESTONES.md`, `doc/DESIGN.md`, `doc/FEASIBILITY.md`, `plugin/README.md`

- [ ] **Step 1: Doku nachziehen.**
  - **FEASIBILITY:**
    - H2 und S2: Die Annahme „`origin` muss umgestellt werden“ ist widerlegt,
      `sbx` übernimmt den echten `origin` beim Klonen.
    - P2: `hosts.client(serverId).workspaces.create` legt Projekt und Workspace
      an. `open` einer Benachrichtigung kennt keinen Host. Der Sprung geht über
      `onNotificationOpen` bzw. ein Panel mit
      `navigation.openWorkspace({ workspaceId, serverId })`, dazu das Ergebnis
      des Spikes.
    - P7: die Markierung `role: "sandbox"`.
  - **DESIGN:** Schritt 10 präzisieren (kein Umstellen von `origin`, Meldung,
    Benachrichtigung, Panel mit Sprung). Die offene Frage zum Sprung beantworten.
    Das Diagramm nachziehen.
  - **MILESTONES:**
    - M14 ✅ in der Übersicht und in der Überschrift. Den Punkt zu `origin` im
      Inkrement streichen, Abnahme 2 bleibt.
    - „Ergebnis (Datum)“ eintragen, „Stand“ aktualisieren.
    - Die Zeile „Sprung in den neuen Workspace“ bei den optionalen Meilensteinen
      als erledigt markieren oder entfernen.
  - **README:** ein Absatz zum Workspace auf dem Sandbox-Host und zum Sprung.
- [ ] **Step 2: Commit (Nutzer), danach CI grün.**
