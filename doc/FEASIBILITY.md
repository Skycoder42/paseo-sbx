# paseo-sbx – Machbarkeitsprüfung (Recherche)

> Ergebnis einer reinen Recherche-Session zum [Design-Dokument](DESIGN.md). Für jede
> Frage steht hier, was wir bereits wissen und ob das reicht oder ob es einen
> technischen Spike braucht. Spikes selbst sind noch nicht geplant.

Stand: 2026-11-25. Es wurde nur gelesen: keine Sandbox erstellt, kein Daemon
gestartet, kein Host eingetragen.

## Quellen

| Quelle | Inhalt |
|---|---|
| Paseo-Quellcode, Tag `v0.17.4` | [github.com/getpaseo/paseo](https://github.com/getpaseo/paseo) inkl. `docs/` und `public-docs/` (= Doku auf paseo.sh). Pfadangaben unten mit `paseo:` sind relativ zum Repo. |
| Installierte Paseo-App 0.17.4 | `/Applications/Paseo.app` (app.asar entpackt und stichprobenartig mit dem Quellcode abgeglichen) |
| `sbx` v0.54.1 | CLI-Hilfe aller Unterbefehle, lokale Konfiguration, Daemon-Log |
| Docker-Doku | [docs.docker.com/ai/sandboxes](https://docs.docker.com/ai/sandboxes/), Kit-Spezifikation [docker/sandbox-kit-spec](https://github.com/docker/sandbox-kit-spec), Release Notes `docker/sbx-releases` |
| Spike BM AI Software Factory | `/Library/Repos/INT/BM_AI_Software_Factory`: `sbxenv.yaml`, `sbx/` (README, Kits, Hooks), Commit-Historie. Getestet mit sbx v0.49.2 bzw. v0.54.0 und Paseo 0.14/0.16. |

Legende:

- **Bewertung**
  - **geklärt**: Doku, Code oder Spike reichen aus.
  - **teilweise**: Die Richtung ist klar, Details sind offen.
  - **Spike nötig**: Klären lässt es sich nur durch Ausprobieren.
  - **widerlegt**: Die Annahme im Design trifft nicht zu.
  - **erledigt**: Durch eine Entscheidung aufgelöst; das Design ist angepasst.
- **Blocker-Potenzial**: hoch, mittel oder niedrig.

## Gesamteinschätzung

Die Kernidee trägt. Der Spike in der BM AI Software Factory zeigt bereits einen
Paseo-Daemon in einer `sbx`-Sandbox, der per SSH als Paseo-Host angebunden ist und
mit dem Agenten, Terminals und Worktrees praktisch funktionieren. `sbx` bringt mit
`sbx setup ssh` einen fertigen SSH-Zugang mit (`ssh <name>.sbx`, ohne sshd in der
Sandbox). Paseo nutzt das System-`ssh` und kann diesen Zugang direkt verwenden.

**Drei Annahmen des Wunschablaufs halten aber nicht:**

1. **Keine dritte Workspace-Art.** Die Plugin-API lässt im Dialog „Neuer Workspace“
   nur `local` oder `worktree` zu. Ein Plugin kann aber eigene Felder in den Dialog
   einhängen. *Erledigt:* Das Design nutzt jetzt eine eigene Action im Dialog (P1).
2. **Kein Umleiten eines Workspaces.** Ein Workspace gehört fest zu einem Host.
   Das Plugin kann aber auf dem Sandbox-Host einen Workspace anlegen. Die App
   gruppiert ihn über die Git-Remote-URL unter demselben Projekt. *Erledigt:* Das
   Design legt den Workspace direkt auf dem Sandbox-Host an (P2). *Nachtrag
   (2026-12-02):* Für das Erstellen der Sandbox nutzt das Plugin einen lokalen
   Workspace im Haupt-Checkout, der das Terminal trägt (P5).
3. **Worktree und `sbx env create --clone` vertragen sich nicht.** `sbx` lehnt den
   Klon-Modus aus einem Git-Worktree ausdrücklich ab. Außerdem bindet `--clone`
   das Host-Repo schreibgeschützt als Klon-Quelle ein. Das ist unkritisch, weil
   der Arbeitsordner selbst ein Klon im Container bleibt (S3). *Erledigt:* Das
   Design checkt den Ziel-Branch im Haupt-Checkout aus und erstellt daraus die
   Sandbox (Ausweg a aus S2). Spike 1 hat bestätigt, dass das trägt.

Dazu kommt ein strukturelles Thema: **Plugin-Hooks feuern nur auf dem Daemon, dem
der Workspace gehört.** Wird der SBX-Workspace auf dem Sandbox-Host archiviert,
erfährt das Plugin auf dem Mac davon nichts von selbst.

Keiner dieser Punkte macht das Vorhaben unmöglich, aber Ablauf und UX aus dem
Design müssen neu geschnitten werden. Ob die Ersatzlösungen tragen, müssen Spikes
zeigen (siehe [Spike-Kandidaten](#spike-kandidaten)).

## Übersicht

| # | Frage | Bewertung | Blocker |
|---|---|---|---|
| P1 | Dritte Option im Workspace-Dropdown | erledigt (Action im Dialog) | niedrig |
| P2 | Workspace auf anderen Host umleiten | erledigt (direkt auf dem Sandbox-Host anlegen; lokaler Workspace im Haupt-Checkout für das Terminal) | niedrig |
| P3 | Lebenszyklus-Hooks (Anlegen, Archivieren, Start) | geklärt (Archivieren per Abgleich der Registry über SSH, Spike M16) | niedrig |
| P4 | Host-Prozesse aus dem Plugin starten | geklärt | niedrig |
| P5 | Terminal-Ansicht für die sbx-Freigabe | erledigt (Freigabe im Terminal, Spike 2026-12-02) | niedrig |
| P6 | Hosts per Plugin anlegen und entfernen | geklärt (`hosts.add` aus dem Plugin, M13) | niedrig |
| P7 | Zuordnung Workspace ↔ Sandbox speichern | geklärt | niedrig |
| P8 | Plugins aktiviert | geklärt | niedrig |
| P9 | Stabilität der Plugin-API | geklärt | mittel |
| H1 | Funktionsweise von SSH-Hosts in Paseo | geklärt | niedrig |
| H2 | Projektzuordnung über Hosts hinweg | erledigt (`sbx` übernimmt den echten `origin`, M14) | niedrig |
| H3 | Viele Hosts, Offline-Hosts, Aufräumen | teilweise, Spike nötig | mittel |
| H4 | Paseo-Daemon headless in der Sandbox | geklärt | niedrig |
| H5 | Versionsgleichheit App ↔ Sandbox-Daemon | teilweise, Spike nötig | mittel |
| H6 | Identität des Sandbox-Daemons | geklärt | niedrig |
| H7 | Einstellungen pro Host | geklärt | mittel |
| S1 | sbx-env ohne Agent-Start | geklärt | niedrig |
| S2 | Worktree als Klon-Quelle | erledigt (Ausweg a durch Spike 1 bestätigt) | niedrig |
| S3 | Klon-Modus ohne Host-Mount | erledigt (schreibgeschützte Klon-Quelle akzeptiert) | niedrig |
| S4 | Freigabe bei `sbx env create` | erledigt (interaktiv im Terminal, ohne `--force`) | niedrig |
| S5 | Paseo-Daemon dauerhaft in der Sandbox | geklärt | niedrig |
| S6 | Sandbox nach Neustart wieder starten | geklärt (Abnahme M15) | niedrig |
| S7 | Sandbox beim Archivieren entfernen | geklärt | mittel |
| S8 | Agent-Credentials in der Sandbox | geklärt (funktioniert) | niedrig |
| S9 | Git-Push/Pull aus der Sandbox | geklärt (mit konfiguriertem Secret) | niedrig |
| S10 | Ressourcenbedarf mehrerer Sandboxes | Risiko akzeptiert, kein Spike | mittel |
| S11 | Stabilität von `sbx env`, `kit`, `ssh` | geklärt | mittel |
| S12 | Governance für lokale Kits | geklärt | niedrig |
| K1 | SSH vom Mac in die Sandbox | geklärt | niedrig |
| K2 | VS Code in der Sandbox öffnen | teilweise, Spike nötig | mittel |
| K3 | Andere Editoren | teilweise | niedrig |
| K4 | Ports von Workspace-Skripten | optional (Nice-to-have), Spike nötig | niedrig |

Die [Feature-Abdeckung](#feature-abdeckung) ordnet die Ergebnisse den Features aus
dem Design zu.

---

## Paseo: Plugin-API

### P1 – Dritte Option im Workspace-Dropdown

**Frage:** Kann ein Plugin im Dialog „Neuer Workspace“ neben „Lokal“ und „Worktree“
eine dritte Option „SBX-Sandbox“ anbieten?

**Ergebnis:** Nein. Die Workspace-Art ist im Plugin-SDK fest auf
`"local" | "worktree"` typisiert (`paseo:packages/plugin/src/client/new-workspace.tsx:14,34`),
und das Protokoll kennt als Quelle nur `directory | worktree`
(`paseo:packages/protocol/src/messages.ts:3012-3037`). Host und Projekt sind für
Plugins im Dialog schreibgeschützt.

Möglich ist:

- `addNewWorkspaceItem`: ein eigenes Feld im Dialog, als Toggle, Select, Action
  oder Combobox. Darüber kann das Plugin `setIsolation("worktree")`, `setBranch`
  und `setMetadata({...})` setzen (`paseo:public-docs/plugins/reference.md:2449-2520`).
  Server-Hooks reagieren dann auf diese Metadaten.
- Ein eigener Einstieg über `addCommandCenterItem`, `addHeaderButton`, einen
  Sidebar-Eintrag oder einen eigenen Screen, der den Workspace selbst anlegt.

**Entscheidung (2026-11-25):** Keine dritte Option. Das Plugin hängt per
`addNewWorkspaceItem` eine Action „In Sandbox erstellen“ in den Dialog. Sie liest
Host, Projekt, `baseRef` und `branch` aus `useNewWorkspace()` und übernimmt ab da.
Den normalen Erstellen-Weg des Dialogs nutzt sie nicht. Plan und Fortschritt zeigt
sie im `Modal` aus `@getpaseo/plugin/client/ui` (`paseo:public-docs/plugins/reference.md:1167-1270`).
Darin funktionieren `usePaseo` und `useRpc`. Lang laufende Schritte laufen als
Subscription des Server-Teils (`defineSubscription`, ohne Timeout,
`paseo:public-docs/plugins/reference.md:2885-2965`).

**Nachtrag (2026-11-29, M10):** Was der Dialog liefert und wie das Plugin daraus
den Ziel-Branch ableitet:

- `useNewWorkspace().branch` ist nur gesetzt, wenn die Nutzerin einen **neuen**
  Branch benennt. Ob der Daemon danach `branch-off` oder `checkout` ausführt
  (`resolveWorktreeCreationIntent` im Daemon), sieht ein Plugin nicht. Das Plugin
  leitet den Ziel-Branch deshalb selbst aus `branch` und `baseRef` ab:

  | `branch` | `baseRef` | Ziel |
  |---|---|---|
  | gesetzt | Branch-Ref | neuer Branch `branch` ab dem Ref; existiert er schon → Abbruch |
  | leer | lokaler Branch x | bestehender Branch x |
  | leer | `<remote>/x`, kein lokales x | neuer Branch x ab `<remote>/x` |
  | leer | `<remote>/x`, lokales x vorhanden | bestehender Branch x, mit Abgleich |
  | egal | Change Request | Abbruch, noch nicht unterstützt |

- Abgleich von lokalem x mit `<remote>/x`: gleich → bereit; lokal voraus →
  bereit mit Warnung, die Sandbox nutzt den lokalen Stand; lokal zurück → bereit
  mit Hinweis, x wird per Fast-Forward nachgezogen (ab M11); beides → Abbruch.
- „Sauber“ heißt: keine geänderten, gestagten oder ungetrackten Dateien
  (`git status --porcelain --untracked-files=normal`). Ignorierte Dateien zählen
  nicht. Ungetrackte Dateien zählen mit, weil ein Checkout sie still mitnimmt.

**Nachtrag (2026-11-29, M11):** Workspaces der App lassen sich im Server-Teil über
`context.paseo.workspaces.list({ filter: { projectId } })` finden, seitenweise
(`pageInfo.hasMore`, `nextCursor`). Am echten Daemon geprüft:

- Ein lokaler Workspace kommt als `local_checkout` mit `workspaceDirectory` =
  Haupt-Checkout, ein Worktree-Workspace als `worktree` mit eigenem Verzeichnis
  unter `~/.paseo/worktrees/…`.
- Archivierte Workspaces liefert die Abfrage nicht; `archivingAt` war stets `null`.
- Das Plugin warnt deshalb, wenn das Verzeichnis eines Workspaces nach `realpath`
  gleich dem Haupt-Checkout ist. Eine Eigenschaft „ist Haupt-Checkout“ gibt es
  nicht.

Das Modal (`Modal` aus `@getpaseo/plugin/client/ui`) ist auf dem Desktop auf
520 pt Breite begrenzt. Das Plugin-SDK reicht keine Breitenoption durch (geprüft
2026-12-02 bis v0.19.0-beta.1), breite Ausgaben müssen umbrechen oder scrollen.

**Bewertung:** erledigt (vorher: widerlegt). Das Design ist angepasst.

**Blocker-Potenzial:** niedrig

### P2 – Workspace auf einen anderen Host umleiten

**Frage:** Kann das Plugin einen neu angelegten Workspace auf den Sandbox-Host
umlenken?

**Ergebnis:** Es gibt keine API zum Verschieben oder Umleiten. Die Suche nach
move, transfer, migrate und reassign ergab nichts. Auch `workspace.create.before`
kann den Host nicht ändern, weil die Anfrage keinen Host enthält.

Was geht: Über `context.paseo.hosts.client(serverId).workspaces.create(...)`
(Server) bzw. `getPaseoClient(serverId)` (Client) kann das Plugin einen Workspace
**direkt auf dem Sandbox-Host** anlegen. Pfade und IDs gelten dann auf dem
Zielhost. Wie die App das darstellt, beschreibt [H2](#h2--projektzuordnung-über-hosts-hinweg).

Folge: Läuft der Einstieg über den normalen Dialog (P1), entsteht zuerst ein
lokaler Worktree-Workspace. Danach legt das Plugin auf dem Sandbox-Host einen
zweiten an. Es gibt dann **zwei Workspaces** für einen SBX-Workspace. Den lokalen
könnte man ausblenden (`background`) oder gar nicht erst anlegen, wenn das Plugin
einen eigenen Einstieg nutzt.

**Entscheidung (2026-11-25):** Kein Umleiten und kein lokaler Workspace. Die Action
aus P1 erstellt die Sandbox und legt den Workspace direkt auf dem Sandbox-Host an.
Die einzelnen Schritte sind gegen die API geprüft:

| Schritt | Beleg |
|---|---|
| Repo-Pfad auf dem Mac finden | Der Projekt-Snapshot des Clients enthält `rootPath`; `usePaseo().projects.ref({ hostId, id })` nutzt ihn (`paseo:packages/plugin/src/client/reference-api.ts:72-80`). |
| `git` und `sbx` auf dem Mac ausführen | Server-Teil des Plugins, siehe P4 |
| Host hinterlegen | `paseo.hosts.add(...)` auf dem ausgewählten Daemon (Mac), siehe P6 |
| Workspace auf dem Sandbox-Host anlegen | `hosts.client(serverId).workspaces.create({ source: { kind: "directory", path } })`. Der Daemon legt das Projekt dabei selbst an (`paseo:public-docs/sdk/workspaces.md:23-62`). Der Klon liegt in der Sandbox unter demselben Pfad wie auf dem Mac (Spike, `sbx/hooks/postCreate/register-paseo.sh`). |
| Darstellung unter demselben Projekt | Gruppierung über `projectKey`, siehe H2 |

Eine Lücke bleibt: Eine Action im Dialog bekommt **keine Navigation**.
`PluginNewWorkspaceItemProps` erweitert nur `PluginHostProps`
(`paseo:packages/plugin/src/client/new-workspace.tsx:46`). `openWorkspace` gibt es
nur bei Screens und Panels (`paseo:packages/plugin/src/client/contracts.ts:49-88`).
Die Action kann also nicht automatisch in den neuen Workspace springen. Der
Workspace erscheint in der Sidebar unter dem Projekt. Das ist eine Komfortfrage und
kein Blocker; ein späterer Spike kann klären, ob es einen Weg gibt.

**Nachtrag (2026-12-02):** Die Entscheidung „kein lokaler Workspace“ ist
teilweise zurückgenommen. Der SBX-Workspace entsteht weiterhin direkt auf dem
Sandbox-Host. Für das Erstellen der Sandbox braucht das Plugin aber einen lokalen
Workspace im Haupt-Checkout, weil das Terminal für `sbx env create` einen
Workspace braucht (P5). Gibt es keinen, legt das Plugin ihn einmalig an; er bleibt
danach bestehen. Im Terminal-Spike geprüft (Paseo 0.18.2):

- `workspaces.create({ source: { kind: "directory", path, projectId } })` aus dem
  Server-Teil legt in rund 60 ms einen `local_checkout` an. Er erscheint in der
  Sidebar, wird aber nicht geöffnet. Setup-Befehle laufen dabei nicht
  (`setupStatus` leer). Mehrfaches Prüfen und Anlegen erzeugte keine Duplikate.
- `workspaces.open({ cwd })` (`openProject` des Daemons) holt stattdessen einen
  früher archivierten Workspace mit altem Titel zurück und braucht rund 3 s. Das
  Plugin nutzt deshalb `create`.
- Gefunden wird der Workspace wie in M11 über `workspaces.list` mit dem Filter
  `projectId` und dem Vergleich `realpath(workspaceDirectory)` = Haupt-Checkout.

**Nachtrag (2026-12-03, Abnahme M12):** Den Workspace im Hintergrund anzulegen
(`background: true` in `create`, `includeBackground: true` im Filter von `list`)
funktioniert technisch: Er fehlt in der Sidebar, `focus()` wechselt trotzdem
hinein, und die Freigabe im Terminal klappt. Ist er aber der einzige Workspace
des Projekts, verschwindet das **ganze Projekt** aus der App, samt dem Einstieg
ins Modal. Verworfen; der Workspace bleibt sichtbar. Aufräumen: `paseo workspace
ls --background` zeigt den versteckten Workspace, `paseo workspace archive <id>`
archiviert ihn. Danach erscheint das (jetzt leere) Projekt von selbst wieder in
der App.

**Nachtrag (2026-12-03, Abnahme M14):** Den Workspace auf dem Sandbox-Host legt
der Server-Teil mit `hosts.client(serverId).workspaces.create({ source: { kind:
"directory", path }, metadata })` an. Der Daemon in der Sandbox legt das Projekt
dabei selbst an; eine Projekt-ID vom Mac wäre dort nicht gültig. Die App zeigt
den Workspace unter demselben Projekt wie die lokalen Workspaces, mit Host-Badge
(H2). Zum Sprung: `open: { type: "workspace", workspaceId }` einer
Benachrichtigung kennt keinen Host. Die App sucht den Workspace auf dem Mac und
zeigt „Workspace not available“. Das Plugin schickt deshalb keine `open`-Angabe
mit. Einen Workspace auf einem anderen Host öffnet nur
`navigation.openWorkspace({ workspaceId, serverId })` im Client; wie die
Sidebar-Zeile daran kommt, steht im folgenden Nachtrag.

**Nachtrag (2026-12-06, M14.5):** Navigation aus der Sidebar, im Spike und in
der Abnahme von M14.5 geprüft (Paseo 0.18.2):

- `addSidebarFooterItem` mit einer `SidebarRow` erscheint genau einmal ganz
  unten in der Sidebar, auch wenn ein Sandbox-Host verbunden ist. `host.id` in
  den Props ist die `serverId` des Mac-Hosts. `SidebarRow` hat kein
  Accessibility-Label, das Plugin hängt es an das Icon rechts.
- Die Props eines Sidebar-Items haben kein `navigation`, nur `openScreen` und
  `openPopover`. Zum Terminal führt trotzdem
  `usePaseo().terminals.ref(ref).focus()`. Der Terminal-Tab wird dabei wie in
  M12 nicht ausgewählt.
- Zu einem Workspace auf einem anderen Host führt ein unsichtbarer
  **Sprung-Screen**: Die Zeile ruft `openScreen({ screenId, params: { workspaceId, serverId } })`
  auf, der Screen ruft beim Mount `navigation.openWorkspace(...)` auf. Damit
  ist die Lücke „keine Navigation“ von oben für Sidebar-Items geschlossen, für
  die Action im Dialog bleibt sie.
- Eine Subscription (`useSubscription`) baut Paseo nach einem Plugin-Reload und
  nach einem Neuladen der App selbst neu auf. Der Speicher im Server-Teil
  übersteht das Neuladen der App, aber nicht den Plugin-Reload.
- Ruft die Zeile `focus()` ohne Klick auf, wählt das den Terminal-Tab aus, wenn
  der Aufruf mindestens 300 ms nach dem Auftauchen des Terminals kommt. Sofort
  (0 ms) klappt es nicht; das Plugin nimmt 1000 ms (Task 6, Step 1 des Plans).
- Workspaces lassen sich nicht löschen. SDK, Protokoll und CLI kennen nur
  `archive` (`workspaces.ref(id).archive()`, liefert `error`). Archiviert das
  Plugin den einzigen Workspace im Haupt-Checkout, bleibt das Projekt in der App
  sichtbar. Ein Terminal verschwindet aus `terminals.list`, sobald sein Prozess
  endet.

**Bewertung:** erledigt (vorher: widerlegt). Das Design ist angepasst. Ob das
Anlegen per Plugin-SDK in der Praxis klappt, bleibt Teil von Spike 2.

**Blocker-Potenzial:** niedrig

### P3 – Lebenszyklus-Hooks

**Frage:** Kann das Plugin auf Anlegen, Archivieren und den Start von Paseo
reagieren?

**Ergebnis:**

| Ereignis | Verfügbarkeit |
|---|---|
| Anlegen | `workspace.create.before`: wartet, kann abbrechen, Timeout 30 s. `worktree.create.after`: wartet; bei `throw` wird der Worktree entfernt. `workspace.create.after`: nur Benachrichtigung. |
| Archivieren | Nur `workspace.archive.after`. Nicht blockierend, wird nicht abgewartet. Zusätzlich kann `registerWorktreeManager({create, remove, restore})` das Entfernen eines Worktrees beim Archivieren übernehmen (Timeout 120 s, seit 0.17). |
| Löschen, Unarchive | Kein Hook. Unarchive nur über `restore` des Worktree-Managers. |
| Start von Daemon/App | Kein Hook. `contribute()` läuft bei jedem Plugin- bzw. Daemon-Start, hat dort aber keinen Zugriff auf das SDK (`context.paseo` gibt es nur in Hooks und Handlern). |

Zustellung „live, best effort; no replay“ (`paseo:public-docs/plugins/hooks.md:692`):
Ereignisse bei gestopptem Daemon gehen verloren.

**Wichtig:** Hooks feuert nur der Daemon, dem der Workspace gehört („Calling B
does not forward B's plugin lifecycle hooks to A“,
`paseo:public-docs/plugins/reference.md:44`). Liegt der SBX-Workspace auf dem
Sandbox-Host (P2), löst sein Archivieren im Plugin auf dem Mac **nichts** aus.
Mögliche Wege:

- Das Plugin beobachtet die Workspaces des Sandbox-Hosts (`hosts.client(id)` mit
  Subscription).
- Oder das Plugin läuft zusätzlich im Sandbox-Daemon und meldet sich beim Mac.

Beides ist ungetestet.

#### Lösungsidee: Plugin auf beiden Daemons, Rückmeldung per SSH

> **Verworfen (2026-12-06).** Gewählt ist der Abgleich der Registry per SSH, siehe
> [Entscheidung](#entscheidung-spike-m16-2026-12-06-abgleich-der-registry-per-ssh).

> **Nur eine Idee (Stand 2026-11-25).** Die Bausteine sind belegt, die Idee als
> Ganzes nicht. Ob sie sinnvoll ist und wie sie genau funktioniert, muss vor der
> Implementierung noch einmal genau geprüft werden.

Das Plugin läuft in zwei Instanzen mit getrennten Aufgaben:

| Instanz | Aufgabe |
|---|---|
| Mac-Daemon | Alles mit Host-Bezug: `git`, `sbx env create/rm`, Hosts eintragen und austragen (P4). Zusätzlich ein Hintergrund-Abgleich, der prüft, ob SBX-Workspaces archiviert wurden. |
| Sandbox-Daemon | Reagiert auf `workspace.archive.after` und hält das Ereignis in der Sandbox fest, z. B. als Statusdatei. Ruft selbst nichts auf dem Mac auf. |

Der Mac fragt den Status per SSH ab, z. B. `ssh <name>.sbx <statusbefehl>` oder
`sbx exec <name> …`. Die Gegenrichtung, Sandbox zum Mac, wird nicht gebraucht.

Was dafür spricht:

- **Plugins gibt es pro Daemon.** Das Plugin lässt sich mit
  `paseo plugin install <Quelle>` im Sandbox-Daemon installieren, z. B. aus dem
  Startbefehl des Kits; `pluginsEnabled` setzt das Kit (P8). Belege:
  `paseo:public-docs/plugins/reference.md:3158` („Plugins are installed per
  daemon“) und `:3176-3250`.
- **Der Mac-Teil darf im Hintergrund arbeiten.** Der Server-Teil darf Node-APIs
  nutzen (`paseo:public-docs/plugins/reference.md:2883`). Einen Timer und einen
  `ssh`-Prozess kann er also schon in `contribute()` starten. Das Paseo-SDK braucht
  er dafür nicht, das es dort ohnehin nicht gibt.
- **Der SSH-Weg ist belegt.** `ssh <name>.sbx` und `sbx exec <name> paseo …`
  nutzt der Spike bereits vom Host aus (`sbx/hooks/postCreate/register-paseo.sh`).
- **Eventuell geht es auch ohne Sandbox-Plugin.** `paseo workspace ls` in der
  Sandbox listet die aktiven Workspaces des dortigen Daemons
  (`paseo:public-docs/cli.md:208-213`). Der Mac könnte also per SSH direkt
  nachsehen, ob der SBX-Workspace noch aktiv ist.

Worauf zu achten ist:

- **Abgleich statt Ereignis.** Hook-Ereignisse gehen verloren, wenn gerade kein
  Daemon läuft („no replay“). Robuster ist, beim Start des Mac-Daemons und danach
  regelmäßig den Zustand abzugleichen, statt auf einzelne Ereignisse zu warten.
- **Ein fehlender Workspace heißt nicht „archiviert“.** Fehlt er in
  `workspace ls`, kann auch Daemon-Zustand verloren gegangen sein. Bevor das Plugin
  eine Sandbox zerstört, braucht es ein eindeutiges Signal, z. B. die Statusdatei
  des Sandbox-Plugins. Ob die CLI archivierte Workspaces ausdrücklich anzeigt, ist
  nicht geprüft.
- **SSH weckt gestoppte Sandboxes** (K1, S6). Der Abgleich sollte vorher mit
  `sbx ls` prüfen, ob die Sandbox läuft.
- **Doppelte Plugin-Oberfläche.** Ist das Plugin auf mehreren Hosts installiert,
  zeigt die App einen Host-Picker für seine Beiträge
  (`paseo:public-docs/plugins/reference.md:3158`). Die Client-Teile müssen also
  wissen, ob sie auf dem Mac oder in einer Sandbox laufen.
- **Abhängigkeiten auf andere Punkte.** Die Sandbox-Instanz braucht das Plugin
  im Kit, und `sbx env rm` braucht vermutlich eine Freigabe (S7). Die Version des
  Plugins in der Sandbox muss zu der auf dem Mac passen (vgl. H5).

#### Entscheidung (Spike M16, 2026-12-06): Abgleich der Registry per SSH

Recherche im Quellcode von Paseo 0.18.2 und ein Spike mit zwei echten
SBX-Workspaces. Verglichen wurden vier Wege: Abgleich über das SDK
(`hosts.client(id)`), zweites Plugin in der Sandbox (Lösungsidee oben),
Erkennung im Client-Teil der App und Abfrage per SSH. Gewählt ist die Abfrage
per SSH.

Warum die anderen Wege nicht tragen:

- **SDK und CLI zeigen archivierte Workspaces nicht.** Der Server filtert sie
  heraus (`paseo:packages/server/src/server/workspace-directory.ts:174`), die
  Abfrage kennt keinen Schalter dafür. Ein fehlender Workspace kann archiviert,
  gelöscht oder verloren sein.
- **Im Hintergrund hat das Plugin weiterhin kein SDK.** `PluginServerContext`
  hat in 0.18.2 kein `paseo`.
- **Ein zweites Plugin in der Sandbox** hätte dieselbe Lücke („no replay“) und
  bräuchte trotzdem einen Abgleich, dazu ein zweites Paket im Kit.
- **Der Client-Teil der App** sieht alle Hosts, aber nur, solange die App läuft.

Was der Spike belegt:

- Archivieren löscht nichts. Es setzt `archivedAt` im Eintrag in
  `~/.paseo/projects/workspaces.json` des Daemons in der Sandbox (JSON-Array).
  Der Eintrag behält die Markierung `paseo-sbx` (P7). Die Datei gehört dem
  Nutzer `agent`, als der auch `ssh <name>.sbx` läuft.
- Die App kennt kein Wiederherstellen eines archivierten Workspaces.
  „Archiviert“ ist endgültig.
- Ein Archivieren bei gestopptem Mac-Daemon wird beim ersten Abgleich nach dem
  Start (mit verbundener App) erkannt.
- Fehlt die Registry, kommt „Zustand verloren“ heraus, nie „archiviert“. Der
  Daemon legt beim Start keine neue an. Seine Kennung steht in
  `~/.paseo/server-id` und muss zur `serverId` des Hosts passen.
- `ssh <name>.sbx` und `sbx exec` **wecken** eine gestoppte Sandbox (7–10 s). Eine
  laufende antwortet in 0,5–0,8 s.
- `sbx ls --json` liefert je Sandbox `name` und `status` (`running`, `stopped`)
  in 0,2–0,3 s. Ein gestoppter sbx-Daemon wird dabei mitgestartet (bis 8 s), die
  Sandboxes bleiben gestoppt. Schlägt `sbx ls` fehl (z. B. ohne
  Docker-Anmeldung), endet es mit Exit 1.

Ablauf des Abgleichs im Mac-Plugin, sobald die App verbunden ist, und danach
regelmäßig:

1. Sandboxes sind die Hosts mit der Metadaten-Markierung `sbx-sandbox`, gelesen
   per `paseo.hosts.list()` aus dem Kontext der Subscription, die die
   Seitenleiste offen hält. `contribute()` hat keinen Paseo-Client, ein
   Subscription-Kontext schon. Ohne offene App gibt es keinen Abgleich, ein
   Archivieren fällt dann beim nächsten Öffnen auf (Entscheidung 2026-12-06,
   kein Umweg über die `paseo`-CLI).
2. Einmal `sbx ls --json`. Schlägt es fehl, gilt für alle „nicht erreichbar“.
3. Fehlt eine Sandbox, gilt „weg“ (M18). Läuft sie nicht, wird sie **nicht**
   abgefragt, sonst würde der Abgleich sie wecken.
4. Für jede laufende Sandbox per `ssh <name>.sbx` die Registry und `server-id`
   lesen. Transport-Fehler → „nicht erreichbar“. Datei fehlt, kein markierter
   Eintrag oder andere `server-id` → „Zustand verloren“.
5. Markierter Eintrag mit `archivedAt` → „archiviert“, sonst „aktiv“.

Die Registry ist ein internes Format. Kit und Plugin ziehen dieselbe
Paseo-Version (H5, M8). Ein Formatwechsel ergibt „nicht erreichbar“, „Zustand
verloren“ oder „aktiv“, nie „archiviert“.

**Bewertung:** geklärt. Anlegen nutzt die Hooks des Mac-Daemons, den Start
übernimmt Paseos Wiederverbinden (S6, M15), das Archivieren erkennt der Abgleich
oben.

**Blocker-Potenzial:** niedrig

### P4 – Host-Prozesse aus dem Plugin starten

**Frage:** Darf der Server-Teil `git` und `sbx` auf dem Host ausführen?

**Ergebnis:** Ja.

- Plugins laufen ohne Sandbox als eigener Node-Subprozess des Daemons
  (`fork(process.execPath)`, `paseo:packages/server/src/server/plugins/runtime.ts:305-310`).
  Die Node-Version ist also die des Daemon-Prozesses: in der Mac-App Electron,
  also Node 24, beim CLI-Daemon die Node des Systems. Der Compiler baut den
  Server-Teil für `node20`.
- Das SDK bringt `spawnProcess` und `execCommand` mit.
- Timeouts: Hooks und RPCs 30 s, Worktree-Manager 120 s, Subscriptions unbegrenzt.
  Lang laufende Schritte wie die interaktive sbx-Freigabe müssen deshalb
  asynchron nach dem Hook laufen und brauchen eigenes Fehler- und
  Rollback-Handling.

Läuft das Plugin zusätzlich im Sandbox-Daemon (Lösungsidee in P3), gilt das nur
für die Instanz auf dem Mac. Nur sie führt Host-Befehle aus. Die Instanz in der
Sandbox darf keine brauchen, denn `git` und `sbx` liefen dort in der Sandbox und
nicht auf dem Mac. Auch das ist zunächst nur eine Idee.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### P5 – Terminal-Ansicht für die sbx-Freigabe

**Frage:** Kann das Plugin ein Terminal mit `sbx env create` öffnen, in dem die
Nutzerin die Freigabe bestätigt?

**Ergebnis:** Grundsätzlich ja.

- `paseo.terminals.create({ workspaceId, command, args, cwd })` startet ein PTY mit
  eigenem Befehl (`paseo:public-docs/sdk/reference.md:152-190`).
- Fokussieren geht aus dem Client mit `paseo.terminals.ref(...).focus()`.
- Einschränkungen:
  - Das Terminal braucht einen Workspace und läuft auf dessen Host. Für die
    Freigabe muss es also ein **lokaler** Workspace sein.
  - Ob sich das Ende des Prozesses mit Exit-Code zuverlässig erkennen lässt, ist
    offen.

Siehe auch [S4](#s4--freigabe-bei-sbx-env-create): Die Freigabe braucht ein TTY.

**Nachtrag (2026-11-25):** Seit der Entscheidung zu P2 gibt es keinen lokalen
Workspace, der das Terminal tragen könnte. Ein Terminal ist aber auch nicht nötig:
`sbx env plan` gibt den kompletten Plan aus, ohne etwas anzuwenden oder zu
genehmigen (siehe S4). Das Design zeigt diesen Plan im Modal und ruft nach der
Bestätigung `sbx env create --force` auf.

**Nachtrag (2026-12-02):** Die Entscheidung ist zurückgenommen: Die Freigabe
läuft doch im Terminal. Grund ist die Vereinfachung gegenüber dem Plan im Modal
(kein `--force`, kein Fingerprint des Plans, kein Parsen der Textausgabe von
`sbx`, keine Breitengrenze des Modals). Der Workspace für das Terminal ist ein
lokaler Workspace im Haupt-Checkout (P2).

**Terminal-Spike (2026-12-02, Paseo 0.18.2, sbx v0.55.0):** Test-Buttons im Modal,
`sbx env create --clone --name …` über ein Wrapper-Skript (`/bin/sh`) in einem
Terminal des Haupt-Checkout-Workspaces:

- **Terminal anlegen:** `context.paseo.terminals.create({ workspaceId, cwd,
  name, command, args })` aus dem Server-Teil startet den Befehl in einem PTY
  (`TERM=xterm-256color`).
- **Fokus:** Aus dem Modal findet `useTerminals` den Ref des neuen Terminals,
  `usePaseo().terminals.ref(ref).focus()` wechselt in Workspace und Tab. Das
  Modal schließt sich dabei.
- **Ende erkennen:** Das öffentliche Terminal-Handle liefert weder ein Exit-Event
  noch einen Exit-Code. Das Wrapper-Skript schreibt den Exit-Code von `sbx` in
  eine Datei, das Plugin liest sie (im Spike alle 2 s). Ergebnis: 0 nach
  erfolgreichem `create`, 1 nach Ablehnen des Plans („the plan … was not
  approved“). Ob das Terminal noch existiert, zeigt `terminals.list({ workspaceId })`.
  Endet der Prozess, verschwindet der Tab.
- **Hintergrund:** `context.paseo` aus dem Handler funktioniert auch, nachdem der
  RPC zurückgekehrt ist. Ein Plugin-Reload oder Daemon-Neustart beendet eine
  solche Beobachtung aber.
- **PATH:** Der PTY erbt den PATH des Daemons. Auf dem Testrechner (Paseo-App)
  enthält er `/opt/homebrew/bin` (`sbx`) und `Paseo.app/Contents/Resources/bin`
  (`paseo`). Die Login-Shell (`$SHELL -lc`) lieferte dieselben Werkzeuge.
- **Freigabe:** `sbx` zeigt den vollständigen Plan einschließlich
  Lifecycle-Befehlen und der Warnung „this plan runs commands on this machine“
  und fragt „Approve this plan? (y/N)“.
- **Tab schließen:** Siehe S7.

**Nachtrag (2026-12-03, Abnahme M12):** Zwei Abweichungen vom Spike:

- **Fokus wählt den Tab nicht:** `terminals.ref(ref).focus()` (in der App
  `navigation.openTerminal`) wechselt in den Workspace des Terminals, wählt dort
  aber nicht den Terminal-Tab. Aktiv bleibt der zuerst geöffnete Tab, zum Beispiel
  ein Chat. Im Spike fiel das nicht auf, weil das Terminal der einzige Tab war.
  Ein erneuter `focus()` nach 1 s und 3 s änderte nichts, am Timing liegt es also
  nicht. Auch wenn der Workspace beim Anlegen schon vorn ist, wird der Tab nicht
  aktiv. Ein Terminal über „+“ in der Tab-Leiste wird dagegen aktiv. Ein Wechsel
  in den Workspace ohne Terminal ist aus dem Modal nicht möglich (`openWorkspace`
  gibt es nur für Seitenleisten-Ansichten, Panels und Screens). Hingenommen
  (Entscheidung 2026-12-03): Die Nutzerin landet im richtigen Workspace und wählt
  den Tab selbst. Das Modal schließt sich beim Wechsel von selbst.
- **Tab-Titel:** Der `name` aus `terminals.create` erscheint nicht in der App. Sie
  zeigt den `title` des Terminals, und der kommt vom Prozess (zunächst `sh -c …`).
  Den Titel setzt das Wrapper-Skript deshalb selbst mit der Escape-Sequenz OSC 0
  (`printf '\033]0;%s\007'`). Das Protokoll kennt zwar `terminal.rename.request`,
  das SDK bietet dafür aber keine Methode an.

Sonst wie im Spike: Das Terminal erscheint rund 1 s nach „Weiter“ (auf dem Server
0,1 s nach dem Auschecken). Der Beobachter meldet 0 nach der Freigabe, 1 nach dem
Ablehnen und „terminal closed without exit code“, wenn der Tab während der
Rückfrage geschlossen wird. Ein lokales Kit, dessen Build fehlschlägt, bricht
`sbx env create` erst nach der Freigabe ab (Build-Fehler im Terminal, nach rund
20 s); der Beobachter meldet 1.

**Bewertung:** erledigt. Die Freigabe läuft im Terminal.

**Blocker-Potenzial:** niedrig

### P6 – Hosts per Plugin anlegen und entfernen

**Frage:** Kann das Plugin den Sandbox-Daemon als Host hinterlegen und wieder
austragen?

**Ergebnis:**

- Das SDK bietet `hosts.add({connection, label, metadata})`, `update`, `remove`,
  `list` und `observe` (`paseo:public-docs/sdk/reference.md:213-262`).
- Der Spike macht dasselbe über die CLI:
  `paseo host add ssh://<name>.sbx --meta sbx-sandbox=<name>`, dazu ein Upsert
  über `host ls --json` und `host update --replace-identity`, und `host rm` im
  `preRemove`-Hook.
- Offen ist, ob der Plugin-Kontext `hosts.add` darf. Der Fehlercode
  `permission_denied` existiert, laut Doku behalten Server-Plugins aber die Rechte
  ihrer Laufzeit.

**Nachtrag (2026-12-03, Abnahme M13):** `hosts.add` aus dem Server-Teil des
Plugins funktioniert (Paseo 0.18.2), die CLI ist nicht nötig. Das Plugin trägt
den Host nur noch über das SDK ein.

- Der Host erscheint mit `metadata: {"sbx-sandbox": "<name>"}` und Label
  `<name>` in `paseo host ls --json` und in der App und wird online.
- `hosts.add` antwortet mit `status: "connecting"`, bevor der Host online ist.
  Das Plugin fragt deshalb über `hosts.list` nach, bis `online` kommt. Die Dauer
  bis dahin wurde nicht gemessen; sie lag innerhalb des Timeouts von 30 s.
- Die Benachrichtigung aus `server.notifications.send` erscheint in der
  macOS-Mitteilungszentrale als „Sandbox host ready“.
- Austragen (`hosts.remove`) ist noch nicht umgesetzt (M17).

**Bewertung:** geklärt. Anlegen ist per Plugin-SDK bewiesen.

**Blocker-Potenzial:** niedrig.

### P7 – Zuordnung Workspace ↔ Sandbox speichern

**Frage:** Wo merkt sich das Plugin, welche Sandbox zu welchem Workspace gehört?

**Ergebnis:** Workspaces, Agents und Hosts haben ein `metadata`-Feld. Bei
Workspaces ist das beliebiges JSON, das einen Daemon-Neustart überlebt und in
jedem Hook-Payload steht. Bei Hosts sind es Strings. Dazu kommen Plugin-Settings
(`defineSettings`) und eigene Dateien.

**Nachtrag (2026-12-03, Abnahme M12):** `workspaces.create({ source, title,
metadata })` aus dem Server-Teil legt den Workspace mit der Markierung
`{ "paseo-sbx": { "role": "terminal" } }` an; der Mac-Daemon (Paseo 0.18.2)
übernimmt sie. `workspaces.list` liefert sie wieder, die Vorprüfung erkennt daran
den Workspace des Plugins. `workspaces.ref(id).setTitle(...)` benennt ihn um.

**Nachtrag (2026-12-03, Abnahme M14):** Der Workspace auf dem Sandbox-Host trägt
die Markierung `{ "paseo-sbx": { "role": "sandbox", "sandbox": "<name>" } }`.
`hosts.client(serverId).workspaces.create` übernimmt sie auf dem Daemon in der
Sandbox genauso.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### P8 – Plugins aktiviert

**Frage:** Lassen sich Plugins auf dem Entwicklungsrechner überhaupt ausführen?

**Ergebnis:** In `~/.paseo/config.json` fehlt `"pluginsEnabled": true`. Ohne diesen
Schalter laufen installierte Plugins nicht (`paseo:docs/plugins.md:39`). Das ist
eine Voraussetzung für die Nutzerinnen und Nutzer, kein Blocker.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### P9 – Stabilität der Plugin-API

**Frage:** Wie stabil ist die Plugin-API?

**Ergebnis:**

- Die API ist nicht als experimentell markiert.
- Paseo veröffentlicht aber sehr schnell: von 0.14.0 bis 0.17.4 in rund vier Wochen.
- Es gab bereits Brüche:
  - Hook-Namen wurden in 0.14 umbenannt (alte Namen gelten bis 2027-04-30).
  - In 0.16 wurde ein Timeline-Hook entfernt.
- Das Manifest legt per `requirements.paseo` (semver) fest, welche Paseo-Versionen
  unterstützt sind.

**Bewertung:** geklärt

**Blocker-Potenzial:** mittel (Pflegeaufwand)

---

## Paseo: Hosts und Verhalten auf Remote-Hosts

### H1 – Funktionsweise von SSH-Hosts in Paseo

**Frage:** Was passiert technisch bei `paseo host add ssh://…`?

**Ergebnis:**

- Hosts aus `paseo host add` gehören zum **lokalen Daemon**. Die App übernimmt sie
  automatisch als „routed“ Host.
- Der lokale Daemon startet dafür das **System-`ssh`**:
  ```
  ssh -T -o BatchMode=yes … -W 127.0.0.1:<daemonPort> <host>
  ```
  (`paseo:packages/protocol/src/ssh-transport.ts:63-82`). Damit gilt
  `~/.ssh/config` inklusive `ProxyCommand`.
- Paseo installiert oder startet remote nichts. Der Daemon muss also schon laufen
  (Standard `127.0.0.1:6767`).
- Die Authentifizierung läuft rein über SSH, ohne Passwortabfrage. Ein optionales
  Daemon-Passwort ist möglich.
- Andere Verbindungsarten: `tcp://`, `ws(s)://`, `unix://`, Relay bzw. Pairing.
  Relay (`relay.paseo.sh`) ist von der sbx-Policy blockiert.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### H2 – Projektzuordnung über Hosts hinweg

**Frage:** Wie erscheint ein Workspace auf dem Sandbox-Host in der App?

**Ergebnis:**

- Projekte und Workspaces gehören genau einem Host.
- Die App gruppiert Projekte aber über Hosts hinweg per `projectKey`. Der Schlüssel
  ist die normalisierte Git-Remote-URL (`paseo:packages/server/src/server/project-key.ts:6-33`).
- Ein Projekt kann deshalb mehrere Host-Einträge haben, und Workspace-Zeilen
  bekommen ein Host-Badge.
- **Bedingung:** Der Klon in der Sandbox muss als `origin` dieselbe echte
  Remote-URL haben wie das Projekt auf dem Mac, keinen Dateipfad.

**Nachtrag (Spike 1, 2026-11-26):** Die Bedingung ist von sich aus nicht erfüllt.
Im Klon zeigt `origin` auf die Klon-Quelle `/run/sandbox/source`. Ohne Anpassung
landet der Workspace in der App vermutlich unter einem eigenen Projekt. Eine
Lösungsidee steht in S2 (`origin` nach dem Anlegen umstellen). Das ist **nur eine
Idee** und muss vor der Umsetzung genau geprüft werden.

**Nachtrag (2026-12-03, Abnahme M14):** Die Annahme aus Spike 1 hält nicht. Mit
dem Test-Repo der Meilensteine (`origin` auf einer echten GitHub-URL) zeigt
`origin` im Klon auf dieselbe URL wie auf dem Mac. `sbx` übernimmt den echten
`origin` also beim Klonen. Der Workspace auf dem Sandbox-Host erscheint unter
demselben Projekt wie die lokalen Workspaces, mit Host-Badge. Ein Umstellen von
`origin` ist nicht nötig. Der Spike lief mit einem lokalen `origin`; ob das die
abweichende Beobachtung erklärt, ist nicht geprüft.

**Bewertung:** erledigt. Die Bedingung ist ohne Zutun des Plugins erfüllt.

**Blocker-Potenzial:** niedrig

### H3 – Viele Hosts, Offline-Hosts, Aufräumen

**Frage:** Wie verhält sich Paseo mit einem Host pro Workspace, also vielen Hosts,
von denen manche offline sind?

**Ergebnis:**

- **Grenzen:** 128 Registrierungen pro Daemon. Jede aktive Registrierung hält
  eine dauerhafte SSH-Verbindung.
- **Wiederverbinden:** Nicht erreichbare Hosts bleiben gespeichert und werden mit
  Backoff (1,5 s bis 30 s) endlos neu verbunden.
- **Nebenwirkung:** Eine SSH-Verbindung auf `<name>.sbx` startet eine gestoppte
  Sandbox. Solange der Host aktiv ist, lässt sich eine Sandbox deshalb praktisch
  nicht gestoppt halten. Abhilfe: den Host vorher deaktivieren
  (`hosts.update({enabled:false})`).
- **Vorteil derselben Mechanik:** Die Sandboxes kommen nach einem Neustart von
  selbst wieder hoch (siehe [S6](#s6--sandbox-nach-neustart-wieder-starten)).
- **Aufräumen:** Die App fügt routed Hosts nur hinzu. Einen Pfad, auf dem sie sie
  wieder entfernt, hat die Recherche nicht gefunden (vermutet: Es bleiben tote
  Hosts in der App).
- **Stabilität:** Es gibt offene Paseo-Issues zu Remote- und SSH-Hosts: #10600
  (App friert beim Verbinden ein), #4423 (Schedules hängen bei Offline-Host),
  #7745 und #9257.
- **Beobachtung (Felix, ausprobiert):** Ist ein Host offline, bleiben seine
  Workspaces in der App stehen und zeigen einen Lade-Spinner, bis er wieder da ist.

#### Lösungsidee: Routine-Check im Mac-Plugin

> **Nur eine Idee (Stand 2026-11-25).** Die Bausteine sind belegt, die Idee als
> Ganzes nicht. Ob sie sinnvoll ist und wie sie genau funktioniert, muss vor der
> Implementierung noch einmal genau geprüft werden.

Das Mac-Plugin prüft beim Start und danach regelmäßig im Hintergrund, ob es Hosts
gibt, die nicht mehr gebraucht werden. Es ist derselbe Abgleich wie in der
Lösungsidee zu [P3](#p3--lebenszyklus-hooks):

1. **Hosts auflisten.** Betrachtet werden nur Hosts mit der Metadaten-Markierung
   der Sandbox (wie im Spike `sbx-sandbox=<name>`), und von diesen nur die, die
   offline sind.
2. **Existiert die Sandbox noch?** Das zeigt `sbx ls --json`. Wenn nicht, trägt das
   Plugin den Host aus.
3. **Ist die Sandbox leer?** Das Plugin fragt per SSH den Paseo-Daemon in der
   Sandbox, z. B. mit `paseo workspace ls --background --json`. Gibt es dort keinen
   aktiven Workspace mehr, entfernt es die Sandbox und trägt den Host aus.

Was dafür spricht:

- **Host-Liste mit Status und Metadaten.** `hosts.list()` liefert pro Host den
  Verbindungsstatus, Zeitstempel für „zuletzt online“ und die Metadaten
  (`paseo:public-docs/sdk/reference.md:229-231`). Im Hintergrund gibt es das SDK im
  Plugin nicht, daher liefe das über die CLI: `paseo host ls --json` und
  `paseo host rm`. Genau so nutzt sie der Spike vom Host aus.
- **Ob eine Sandbox existiert, zeigt `sbx ls --json`** (`sbx ls --help`, v0.54.1).
- **Den Status in der Sandbox abfragen** geht per SSH bzw. `sbx exec`, wie in P3
  beschrieben.
- **Ausführen kann das Plugin das.** Der Server-Teil startet mit dem Mac-Daemon.
  `contribute()` kann sofort einen ersten Durchlauf und danach einen Timer
  starten.

Worauf zu achten ist:

- **„Nicht erreichbar“ ist nicht „weg“.** *(Korrigiert 2026-12-19: `sbx` hängt
  nicht von Docker Desktop ab; maßgeblich ist der sbx-Daemon, siehe Plan M18,
  Task 1. `sbx daemon status --json` meldet `running`/`stopped`, ohne den Daemon
  zu starten.)* Läuft Docker Desktop oder der
  sbx-Daemon nicht, sind alle Sandbox-Hosts offline, und `sbx ls` schlägt fehl oder
  liefert vielleicht eine leere Liste. Dann darf das Plugin nichts aufräumen.
  Entfernen sollte es nur, wenn `sbx ls` erfolgreich lief und die Sandbox fehlt.
- **Sandboxes, die gerade entstehen, auslassen.** Beim Anlegen ist der Host kurz
  eingetragen, aber noch nicht online. Ein Mindestalter für „offline“ oder eine
  Sperre für Sandboxes, die das Plugin gerade erstellt, verhindert Fehlgriffe.
- **Offline, aber Sandbox vorhanden, ist ein Sonderfall.** Paseo versucht endlos,
  sich neu zu verbinden, und SSH startet dabei eine gestoppte Sandbox (siehe oben).
  Bleibt der Host trotzdem offline, ist meist etwas kaputt, z. B. der Daemon in der
  Sandbox. Dann schlägt wahrscheinlich auch die SSH-Abfrage fehl. Für diesen Fall
  braucht es eine eigene Regel.
- **Klarstellen, was „leer“ heißt.** Gemeint ist: kein aktiver Workspace mehr,
  Hintergrund-Workspaces eingeschlossen. Ob die CLI archivierte Workspaces
  ausdrücklich ausweist, ist nicht geprüft (vgl. P3).
- **Datenverlust.** Im Klon liegen eventuell Commits, die weder gepusht noch über
  `sandbox-<name>` geholt wurden. `sbx env rm` warnt deshalb und braucht `--force`
  (S7). Ein automatisches Entfernen sollte das vorher prüfen oder die Nutzerin
  fragen, statt still zu löschen.
- **Entfernen ohne Rückfrage.**
  - `sbx env rm` braucht die `sbxenv.yaml` und den `--name` der Sandbox.
  - Ob `preRemove` im Hintergrund eine Freigabe verlangt, ist nicht geprüft.
  - Ausweg ohne `preRemove` ist `sbx rm --force <name>` (S7).
  - Kit-Volumes bleiben in jedem Fall zurück (S7).
- **Verschwinden die Workspace-Einträge mit dem Host?** Das ist zu bestätigen:
  Verschwinden mit `host rm` auch die Einträge mit Spinner aus der App?

**Nachtrag (2026-12-19, Task 1 im Plan zu M17):** Nach `sbx env rm` bleibt der
Host als `Offline` in der App, sein Workspace-Eintrag bleibt in der
Projektliste. Wird der Host ausgetragen (Settings → Hosts → Remove), verschwindet
auch der Workspace-Eintrag. Das Plugin muss den Host also selbst austragen, dann
bleibt kein toter Eintrag zurück.

**Nachtrag (2026-12-19, Abnahme M17):** Das genügt nicht. `paseo.hosts.remove`
trägt den Host nur beim Daemon aus. Die App führt eine eigene Host-Liste
(`@paseo:daemon-registry` im `localStorage`), in die `syncHostDiscovery`
(`packages/app/src/runtime/host-runtime.ts`) jeden Host des Daemons als
Verbindung „Via <Daemon>“ übernimmt, aber nie wieder entfernt. Host und
Workspace-Eintrag bleiben deshalb in der App, auch nach einem Neustart, bis die
Nutzerin den Host in Settings → Hosts entfernt. Bekannter Paseo-Bug
[#8862](https://github.com/getpaseo/paseo/issues/8862) (offen, p1), Fix in
[PR #8863](https://github.com/getpaseo/paseo/pull/8863) (offen); Gegenstück
[#9310](https://github.com/getpaseo/paseo/issues/9310): Entfernt man den Host
zuerst in der App, legt die App ihn neu an, solange der Daemon ihn listet. Die
Reihenfolge Daemon, dann App ist also die einzige, die hält. Geprüft und
verworfen: Plugin-SDK (Server und Client können die Liste der App nur lesen),
CLI und Deep-Links (nur Daemon bzw. Navigation), Platzhalter-`serverId`
(`local:`), Wiederverwenden von `serverId`s. Technisch möglich, aber verworfen:
den `localStorage` der App bei geschlossener App ändern, die App über
`--remote-debugging-port` fernsteuern (Sicherheitslücke), eine selbst gebaute App
mit PR #8863. **Entscheidung:** Das Plugin meldet nach dem Entfernen per
Benachrichtigung, dass der Host in Settings → Hosts von Hand zu entfernen ist,
bis Paseo den Bug behebt.

**Bewertung:** teilweise, Spike nötig (Aufräumen, Verhalten mit mehreren Hosts).
Die Lösungsidee oben ist ein Kandidat dafür.

**Blocker-Potenzial:** mittel

### H4 – Paseo-Daemon headless in der Sandbox

**Frage:** Läuft der Paseo-Daemon ohne Desktop-App unter Linux?

**Ergebnis:**

- Ja: `npm install -g @getpaseo/cli`, dann `paseo daemon run`.
- Es gibt offizielle Images für amd64 und arm64 auf Basis von Node 22. node-pty
  und die Sprachmodelle kommen als Prebuilds.
- Der Spike installiert den Daemon per V3-Kit (`sbx/kits/paseo/`) und startet ihn
  bei jedem Boot über einen Startbefehl mit `background: true`.
- Die Provider-CLIs (`claude`, `codex`, `gh`) müssen **in der Sandbox** installiert
  sein. Paseo transportiert keine Credentials.

**Bewertung:** geklärt, im Spike praktisch belegt

**Blocker-Potenzial:** niedrig

### H5 – Versionsgleichheit App ↔ Sandbox-Daemon

**Frage:** Müssen App, lokaler Daemon und Sandbox-Daemon dieselbe Version haben?

**Ergebnis:**

- Belegt ist: Der Remote-Daemon muss die Capabilities `connectedHosts` und
  `hostMultiplexing` melden, sonst lehnt Paseo die Verbindung ab
  (`unsupported_capability`). Ältere Daemons bekommen einen Update-Hinweis.
- Der Spike pinnt die Daemon-Version im Kit (Default 0.16.0) und empfiehlt, sie
  auf der Version der App zu halten.
- Weil Sandboxes so lange leben wie ihr Workspace und Paseo fast wöchentlich
  veröffentlicht, laufen App und Sandbox-Daemons zwangsläufig auseinander.
- Offen: Wie viel Abweichung verträgt das, und wie wird der Daemon in einer
  bestehenden Sandbox aktualisiert?

#### Lösungsidee: Kit kennt seine Paseo-Version, Plugin gleicht ab

> **Nur eine Idee (Stand 2026-11-25).** Die Bausteine sind belegt, die Idee als
> Ganzes nicht. Ob sie sinnvoll ist und wie sie genau funktioniert, muss vor der
> Implementierung noch einmal genau geprüft werden.

Grundgedanke:

1. **Das Kit weiß, zu welcher Paseo-Version es gehört.** Es wird nicht selbst mit
   Paseo versioniert, trägt diese Angabe aber mit sich.
2. **Das Plugin gleicht ab.** Vor dem Erstellen einer Sandbox vergleicht es die
   Paseo-Version des Kits mit der eigenen Umgebung, also der Paseo-Version auf dem
   Mac bzw. den Anforderungen des Plugins.
3. **Passt es nicht, bricht das Plugin mit einer Fehlermeldung ab.** Was „passt“
   heißt, ist noch festzulegen (siehe unten).
4. **Das Plugin bietet eine Reparatur an.** Es legt auf dem Mac einen normalen
   Worktree-Workspace an und startet darin einen Agenten mit einem vorgefertigten
   Prompt. Der Agent hebt die sbx-env auf die passende Kit-Version an. Danach wird
   der Branch geprüft, committet und gemergt wie jede andere Änderung. Ab dann
   lassen sich wieder SBX-Workspaces anlegen.

Im [Ablauf](DESIGN.md#ablauf-beim-anlegen-eines-sbx-workspaces) säße der Abgleich
direkt nach Schritt 4 (sbx-env prüfen) und vor der Freigabe. Fehler und
Reparatur-Angebot erschienen im selben Modal.

Was dafür spricht:

- **Kits können die Version schon heute tragen.** Das Paseo-Kit im Spike hat eine
  eigene `version`, ein Argument `paseoVersion` und
  `provides: paseo@${{ kit.args.paseoVersion }}` (`sbx/kits/paseo/paseo.yaml`).
- **Das Plugin kann die Angabe vor dem Erstellen lesen.**
  `sbx kit inspect <Referenz> --format json` zeigt ein Kit aus einem Verzeichnis,
  einer ZIP-Datei, einer OCI-Registry oder einem Git-Repository. Mit `--kit-arg`
  löst es die Argumente auf, mit `--resolved` auch `extends:`
  (`sbx kit inspect --help`, v0.54.1). Welche Kit-Referenz und welche Argumente
  gelten, steht in der `sbxenv.yaml`.
- **Das Plugin hat selbst eine Versionsangabe.** `requirements.paseo` im Manifest
  ist ein semver-Bereich (`paseo:public-docs/plugins/reference.md:98-101`).
- **Der Reparatur-Workspace geht mit dem SDK.** `workspaces.create` legt einen
  Worktree-Workspace an und startet über `agent: { config, prompt }` in einem
  Aufruf auch den ersten Agenten mit Prompt
  (`paseo:public-docs/sdk/workspaces.md:40-58`, `paseo:public-docs/sdk/agents.md:108-126`).
  Der Workspace läuft lokal auf dem Mac und braucht keine Sandbox.

Was zu klären bzw. zu beachten ist:

- **Was heißt „passt“?** Noch nicht festgelegt. Kandidaten:
  - exakt dieselbe Paseo-Version wie auf dem Mac,
  - gleiche Minor-Version,
  - innerhalb eines semver-Bereichs, den das Plugin vorgibt.

  Die Untergrenze aus H5 bleibt: Der Sandbox-Daemon muss `connectedHosts` und
  `hostMultiplexing` melden.
- **Woher kommt die Vergleichsversion auf dem Mac?** Wie das Plugin die
  Paseo-Version des Mac-Daemons bzw. der App zuverlässig ermittelt, ist nicht
  geprüft.
- **Nur neue Sandboxes profitieren.** Die sbx-env wirkt nur beim Erstellen.
  Bestehende Sandboxes laufen mit ihrer alten Daemon-Version weiter, bis sie neu
  erstellt werden. Ob das Plugin auch bei bestehenden Sandboxes abgleichen soll,
  z. B. per SSH mit der Version des laufenden Daemons, ist offen.
- **Prompt starten oder nur vorbelegen?** Der Agent kann sofort loslaufen, oder die
  Nutzerin prüft den Prompt erst. Ein Prompt lässt sich in einen bestehenden
  Composer schreiben, beim Anlegen eines Workspaces aber nicht nur vorbelegen
  (`paseo:public-docs/plugins/reference.md:2446-2447`). Die einfachste Variante ist,
  den Agenten direkt zu starten.
- **Woher kennt der Agent die richtige Kit-Version?** Der Prompt muss die
  Zielversion und die Kit-Referenz enthalten. Dafür braucht es einen festen Ort,
  an dem passende Kit-Versionen veröffentlicht werden.
- **Kein Sprung in den neuen Workspace.** Wird die Reparatur aus der Action im
  Dialog angestoßen, gibt es keine Navigation (P2). Der Workspace erscheint in der
  Sidebar.

**Bewertung:** teilweise, Spike nötig

**Blocker-Potenzial:** mittel

### H6 – Identität des Sandbox-Daemons

**Frage:** Was passiert, wenn eine Sandbox neu erzeugt wird?

**Ergebnis:**

- Paseo pinnt die `serverId` eines Hosts. Bei einer Abweichung kommt
  `server_id_mismatch`, und es braucht `--replace-identity`.
- Die `serverId` lässt sich über `PASEO_SERVER_ID` oder ein persistentes
  `~/.paseo`-Volume stabil halten. Der Spike nutzt das Volume.
- Da paseo-sbx eine Sandbox nie neu erzeugt, sondern beim Archivieren entfernt,
  ist das unkritisch.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### H7 – Einstellungen pro Host

**Frage:** Gelten die gewohnten Einstellungen auch im SBX-Workspace (Ziel 2, X1)?

**Ergebnis:**

- **Pro Host**, also in der Daemon-Konfiguration der Sandbox, liegen:
  - Provider, Agent- und Terminal-Profile
  - Sprachmodus
  - „Check usage“
  - Plugins, Schedules
  - `appendSystemPrompt`, Worktree-Root, Service-Ports
- **Pro Gerät**, also in der App, liegen unter anderem Seitenleiste, Darstellung
  und bevorzugter Editor.
- Folge: Eine neue Sandbox startet mit leerer Paseo-Konfiguration. Das Plugin
  oder Kit müsste die relevanten Einstellungen vom Mac übernehmen. Sonst stellt
  man pro Sandbox neu ein.

**Bewertung:** geklärt. Welche Einstellungen übernommen werden sollen, ist zu
entscheiden.

**Blocker-Potenzial:** mittel

---

## Sandbox: `sbx env`, Kit und Lebenszyklus

### S1 – sbx-env ohne Agent-Start

**Frage:** Lässt sich eine Sandbox aus der sbx-env erstellen, ohne dass ein Agent
startet?

**Ergebnis:**

- `agent` ist in `sbxenv.yaml` Pflicht. `sbx env create` startet ihn aber nicht,
  das tut erst `run` bzw. ein Attach.
- Es gibt auch den Agent `shell` ohne Agent und ohne Credentials.
- Das Schema hat zudem `lifecycle` (`initialize`, `postCreate`, `preRemove`, alle
  auf dem Host), `ports`, `secrets`, `bindings` und `sandboxOptions` (Speicher,
  CPU, Disk).

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### S2 – Worktree als Klon-Quelle

**Frage:** Kann `sbx env create --clone` aus einem Git-Worktree heraus arbeiten
(Wunschablauf Schritt 2 → 4)?

**Ergebnis:** Nein.

- Doku: „Clone mode is rejected from inside a Git worktree other than the main
  one.“
- Im Binary von v0.54.1 steht die Meldung „clone is not supported when run from a
  Git worktree (%s); run from the main repository instead“.
- Der Spike hat das in der Praxis bestätigt und deshalb mit einem eigenständigen
  Klon gearbeitet (`sbx/README.md` Z. 71–74).
- Ein eingebundener Worktree ohne `--clone` hilft auch nicht: Dessen `.git`-Datei
  zeigt in den Haupt-Checkout, Git funktioniert in der Sandbox dann nicht.

Mögliche Auswege, alle ungetestet:

| Ausweg | Ablauf | Haken |
|---|---|---|
| a | Klon aus dem Haupt-Repo, danach in der Sandbox den Branch auschecken | Unklar, ob der Klon alle lokalen Branches enthält. Das Remote `sandbox-<name>` landet im Haupt-Repo. |
| b | Kein `--clone`; die Sandbox klont selbst von `origin` (Kit oder `postCreate`) | Erfüllt „kein Mount“. Der Branch muss gepusht sein, und Git-Credentials müssen in der Sandbox vorhanden sein. |
| c | Auf dem Host statt eines Worktrees einen eigenständigen lokalen Klon anlegen und daraus mit `--clone` erstellen | Kostet Plattenplatz, und die Remote-URL muss stimmen (H2). |

**Nachtrag (2026-11-25):** Das Design folgt jetzt Ausweg a: Das Plugin checkt den
Ziel-Branch im Haupt-Checkout aus, erstellt daraus die Sandbox mit `--clone` und
stellt danach den vorherigen Branch wieder her. Bei uncommitteten Änderungen oder
wenn der Branch schon in einem anderen Worktree ausgecheckt ist, bricht es ab.
`sbx env create` hat keinen Parameter für den Branch (`sbx env create --help`,
v0.54.1). Damit ist die Frage, ob der Klon alle Branches enthält, für das Anlegen
nicht mehr wichtig. Offen bleibt, ob Ausweg a in der Praxis trägt, einschließlich
des Rückwegs der Commits.

**Spike 1 (2026-11-26):** Ausweg a trägt. Getestet mit sbx v0.54.1, dem Agenten
`shell` und einem Wegwerf-Repo mit lokalem `origin`:

- **Ablauf:** Ziel-Branch im Haupt-Checkout auschecken,
  `sbx env create . --clone --force --name …` ausführen, danach den vorherigen
  Branch wiederherstellen. `create` dauerte rund 19 Sekunden, einschließlich des
  ersten Image-Downloads (215 MB), und lässt die Sandbox laufend zurück.
- **Zeitpunkt des Klons:** Der Klon entsteht während `create`. Der Branch auf dem
  Host kann direkt danach zurückgesetzt werden. Die Sandbox behält den Ziel-Branch,
  auch nach Stop und Start. Commits und uncommittete Dateien in der Sandbox
  überstehen Stop und Start, es wird nicht neu geklont.
- **Inhalt des Klons:** Der Ziel-Branch ist ausgecheckt und steht auf dem
  erwarteten Commit. Alle lokalen Branches des Hosts sind als `origin/*` sichtbar,
  auch nicht gepushte. Uncommittete Änderungen auf dem Host kommen nicht mit.
- **`origin` in der Sandbox** zeigt auf die Klon-Quelle `/run/sandbox/source`,
  nicht auf das echte Remote. Das hat Folgen für H2 und S9.
- **Rückweg:** `git fetch sandbox-<name>` auf dem Host holt die Commits nach
  `refs/remotes/sandbox-<name>/*` und spiegelt sie nach `refs/sandboxes/<name>/*`.
  Danach lässt sich der Branch per Fast-Forward übernehmen.
- **Gestoppte Sandbox:** `sbx stop` entfernt das Remote `sandbox-<name>` vom Host,
  beim nächsten Start stellt `sbx` es wieder her. Ein Fetch schlägt in der
  Zwischenzeit fehl und startet die Sandbox nicht. Erhalten bleiben die Refs unter
  `refs/sandboxes/<name>/*` mit dem Stand des letzten Fetch.
- **Mehrere Sandboxes** aus demselben Repo funktionieren nebeneinander, jede mit
  eigenem Remote.
- **Entfernen** (`sbx rm` und `sbx env rm`): Das Remote verschwindet,
  `refs/sandboxes/<name>/*` bleibt im Host-Repo zurück. Nicht geholte Commits gehen
  verloren. `sbx` warnt davor, löscht mit `--force` aber trotzdem.
- **Abbruchfälle:** Ist der Branch schon in einem anderen Worktree ausgecheckt,
  verweigert Git den Checkout. Bei uncommitteten Änderungen verweigert Git ihn nur,
  wenn sich die betroffenen Dateien zwischen den Branches unterscheiden. Sonst
  nimmt `checkout` die Änderungen still mit. Das Plugin muss deshalb selbst prüfen
  (z. B. mit `git status --porcelain`).

Folgerungen für die Umsetzung. Beides ist **nur eine Idee** und muss vor der
Umsetzung genau geprüft werden:

- Nach dem Anlegen `origin` in der Sandbox auf die echte Remote-URL des Hosts
  umstellen, z. B. per `sbx exec <name> git remote set-url origin <url>`. Die
  Klon-Quelle könnte unter einem anderen Namen erhalten bleiben. Damit wären die
  Bedingung aus H2 und der Push aus S9 erfüllt.
- Vor dem Entfernen der Sandbox `git fetch sandbox-<name>` ausführen (die Sandbox
  muss dafür laufen), damit keine Commits verloren gehen. Die Refs unter
  `refs/sandboxes/<name>/*` danach gezielt aufräumen oder bewusst als Sicherung
  behalten.

**Nachtrag (2026-12-03, Abnahme M14):** Die erste Idee entfällt. `sbx` übernimmt
beim Klonen den echten `origin` des Haupt-Checkouts, siehe H2. Der Rückweg über
`git fetch sandbox-<name>` ist in der Abnahme von M14 bestätigt.

**Bewertung:** **erledigt**. Ausweg a ist durch Spike 1 bestätigt.

**Blocker-Potenzial:** niedrig

### S3 – Klon-Modus ohne Host-Mount

**Frage:** Bindet `--clone` wirklich kein Host-Verzeichnis ein?

**Ergebnis:** Doch. Das Host-Repo wird **schreibgeschützt** unter
`/run/sandbox/source` eingebunden (`sbx inspect` einer bestehenden Sandbox, Doku
„architecture“). Standardmäßig kommt außerdem der Skills-Store schreibgeschützt
dazu (abschaltbar mit `sandboxOptions.skills: off`).

Der Arbeitsordner, in dem der Agent arbeitet, ist trotzdem kein Mount, sondern
ein privater Klon im Container. Er liegt unter demselben Pfad wie auf dem Mac
(siehe P2).

**Entscheidung:** Der schreibgeschützte Mount unter `/run/sandbox/source` ist in
Ordnung. Gemeint war im Design nur, dass der Arbeitsordner nicht per Mount in die
Sandbox kommt, und das erfüllt der Klon-Modus. Ausweg b aus S2 ist dafür nicht
nötig.

**Bewertung:** erledigt (Bedenken widerlegt)

**Blocker-Potenzial:** niedrig

### S4 – Freigabe bei `sbx env create`

**Frage:** Wie läuft die Freigabe ab, und geht sie auch nicht-interaktiv?

**Ergebnis:**

- `sbx env create` zeigt einen Plan und verlangt eine Bestätigung. Ohne TTY
  schlägt das fehl (Exit 1).
- Host-Befehle (Hooks, `command`-Secrets) brauchen **bei jedem** `create` und
  `run` eine Freigabe. Ausnahme: `env.rememberHostCommands` ist gesetzt.
- `--force` genehmigt alles ohne Prüfung und ohne die Zustimmung zu speichern.
- `--no-input` lässt Rückfragen fehlschlagen.
- Die interaktive Variante im Terminal (P5) entsprach dem ursprünglichen Design.
  `--force` allein würde bedeuten, dass das Plugin Repo-Inhalte ungeprüft als
  Host-Shell ausführt.
- **Nachtrag:** `sbx env plan [PATH] --clone --name …` gibt alles aus, was `create`
  anlegen würde: Host-Befehle, Credentials und Bindings, MCP-Server, Verzeichnisse,
  Ports und die Sandbox selbst. Dabei wird nichts angewendet, genehmigt oder
  gespeichert (`sbx env plan --help`, v0.54.1). Es gibt nur eine Textausgabe, kein
  JSON. Das Plugin kann den Plan anzeigen und nach Bestätigung
  `create --force` aufrufen. Ein Restrisiko bleibt: Ändert sich die `sbxenv.yaml`
  zwischen `plan` und `create`, wird etwas anderes angewendet als gezeigt.
- **Nachtrag (2026-12-02, M11):** Ergebnisse aus der Umsetzung von
  `sbx env plan --clone --no-input --name <name>` (sbx v0.54.0 bis v0.55.0):
  - `--clone` verlangt einen `workspace:`-Eintrag in der `sbxenv.yaml`, ohne
    `schemaVersion` schlägt der Aufruf ebenfalls fehl. Beides endet mit Exit 1 und
    `error: …` auf stderr, darunter ein `try: …`-Hinweis. Das Plugin zeigt die
    Meldung ohne die `try:`-Zeile.
  - Ohne TTY ist die Ausgabe reiner Text ohne ANSI-Farben, mit den Abschnitten
    `ENVIRONMENT`, `SANDBOX`, `WORKSPACES`, `GIT REMOTE` und einer
    Zusammenfassung („2 to add · 0 to change · 0 to destroy · 1 needs approval“).
    Das Modal zeigt diese Zeile und die volle Ausgabe auf Wunsch.
  - Das Repo bleibt unverändert: `git status` leer, keine neuen Dateien.
  - Das Plugin ruft `plan` im Haupt-Checkout ohne PATH-Argument auf. Ein
    expliziter PATH überspringt laut `sbx env plan --help` (v0.55.0) die Defaults
    aus `~/.sbxenv.yaml`.

**Nachtrag (2026-12-02):** Das Design verwendet `plan` und `create --force` nicht
mehr. `sbx env create --clone --name …` läuft ohne `--force` und ohne `--no-input`
in einem Terminal-Tab (P5). Die Freigabe holt `sbx` selbst ein. Damit entfallen das
Restrisiko zwischen `plan` und `create` und der Fingerprint des Plans aus M12.
`create` läuft weiterhin im Haupt-Checkout ohne PATH-Argument, damit die Defaults
aus `~/.sbxenv.yaml` gelten.

**Bewertung:** erledigt

**Blocker-Potenzial:** niedrig

### S5 – Paseo-Daemon dauerhaft in der Sandbox

**Frage:** Läuft ein Daemon dauerhaft, ohne dass eine Agent-Session aktiv ist?

**Ergebnis:**

- Ohne weitere Vorkehrung stoppt eine Sandbox etwa 30 s nach der letzten Session.
- Mit der Kit-Capability `long-running@1` bleibt sie aktiv. Ein Startbefehl mit
  `background: true` startet den Daemon bei **jedem** Boot.
- Der Spike nutzt genau das (`sbx/kits/paseo/paseo.yaml`).
- Wichtig: Ein Startbefehl sieht nur die Umgebungsvariablen, die er deklariert.
  Proxy- und CA-Variablen müssen ausdrücklich gelistet sein.
- Es gibt keinen Supervisor. Stürzt der Daemon ab, startet ihn nichts neu.

**Bewertung:** geklärt, im Spike belegt

**Blocker-Potenzial:** niedrig (Absturz: mittel)

### S6 – Sandbox nach Neustart wieder starten

**Frage:** Wie kommt die Sandbox nach einem Neustart des Rechners wieder hoch
(Lebenszyklus „Paseo wird gestartet“)?

**Ergebnis:**

- Es gibt kein `sbx start` und keinen Autostart. Der sbx-Daemon markiert nach einem
  Neustart alle Sandboxes als beendet.
- Wieder gestartet wird eine Sandbox durch `sbx run -d --name X`, `sbx exec` oder
  eine SSH-Verbindung auf `<name>.sbx`.
- Der Spike verlässt sich auf Letzteres: Paseo verbindet sich neu, das startet die
  Sandbox, der Startbefehl startet den Daemon, und Paseo verbindet sich erneut.
- Das Plugin muss dafür also eventuell gar nichts tun.
- Kehrseite: siehe H3 (Sandboxes lassen sich nicht gestoppt halten).

**Nachtrag (2026-12-06, Abnahme M15):** Der Mechanismus trägt mit den aktuellen
Versionen. Nach Beenden und Neustart von Paseo, nach `sbx stop <name>` und nach
einem Neustart des Macs ist der SBX-Workspace ohne Handgriff wieder nutzbar,
uncommittete Änderungen bleiben erhalten. Das Plugin muss dafür nichts tun.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### S7 – Sandbox beim Archivieren entfernen

**Frage:** Lässt sich die Sandbox beim Archivieren sauber entfernen?

**Ergebnis:**

- `sbx env rm` führt `preRemove` aus und braucht **dieselbe `sbxenv.yaml` und
  denselben `--name`**. Bei Klon-Workspaces warnt es vor Datenverlust und braucht
  `--force`.
- Ist die Datei nicht mehr verfügbar, bleibt `sbx rm --force <name>`. Das
  überspringt aber `preRemove`.
- `volume@1`-Volumes eines Kits **überleben das Entfernen** und lassen sich lokal
  nur über `sbx reset` löschen (docker/sbx-releases#842). Das Paseo-Kit im Spike
  legt ein 2-GB-Volume für `~/.paseo` an. Bei einer Sandbox pro Workspace würden
  diese Volumes sich ansammeln.

**Nachtrag (2026-12-02, Terminal-Spike, sbx v0.55.0):** Verhalten von `create` im
Terminal bei Abbruch:

- Plan abgelehnt: Exit 1, es entsteht nichts.
- Tab während der Rückfrage geschlossen: Es entsteht nichts.
- Tab während `create` geschlossen, nachdem die Sandbox schon in `sbx ls` stand:
  `sbx` bekommt SIGHUP und räumt **nicht** auf. Eine gestoppte Sandbox bleibt
  zurück, dazu `refs/sandboxes/<name>/*` im Haupt-Checkout. In `sbx ls --json`
  unterscheidet sie sich nicht von einer fertigen Sandbox. (Ein Abbruch per
  `terminateProcess` aus dem Plugin räumt dagegen auf, siehe M12-Plan V4.)

**Entscheidung (2026-12-02):** Das Plugin enthält dafür keine eigene Logik. Paseo
warnt vor dem Schließen eines laufenden Terminals. Bleibt trotzdem eine Sandbox
zurück, entfernt die Nutzerin sie selbst mit `sbx rm --force <name>`.

**Nachtrag (2026-12-19, sbx v0.56.0, Task 1 im Plan zu M17):**
`sbx env rm --force --name <name> </dev/null` im Haupt-Checkout zeigt den Plan
und die Warnung zu nicht geholten Commits, fragt aber nicht nach und endet mit
Exit 0. Ohne Terminal aus dem Plugin aufrufbar.

**Bewertung:** geklärt. Ein Kit für paseo-sbx sollte auf Volumes verzichten.

**Blocker-Potenzial:** mittel

### S8 – Agent-Credentials in der Sandbox

**Frage:** Funktionieren die Credentials für Claude Code und Codex auch für Agenten,
die der Paseo-Daemon startet?

**Ergebnis:**

- sbx schreibt Platzhalter-Tokens in die Sandbox. Der Host-Proxy tauscht sie pro
  Request und Domain gegen echte Tokens. Das ist nicht an einen Prozess gebunden.
- Ein von Paseo gestarteter `claude` sollte also funktionieren, wenn er als
  Benutzer `agent` läuft und Proxy- bzw. CA-Variablen erbt.
- Im Spike liefen Agenten über Paseo. Die README hält aber ausdrücklich fest:
  „Not verified yet: whether Paseo's Claude provider works with the claude kit's
  proxy-managed credentials.“

**Nachtrag:** Inzwischen geklärt. Agenten, die der Paseo-Daemon in der Sandbox
startet, nutzen die vom Proxy verwalteten Credentials; das funktioniert.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### S9 – Git-Push/Pull aus der Sandbox

**Frage:** Kann man aus der Sandbox pushen und pullen (G4, optional)?

**Ergebnis:**

- Die Standard-Policy erlaubt `github.com:443`. Port 22 ist gesperrt, also nur
  HTTPS.
- Ein GitHub-Secret kann per Proxy injiziert werden.
- Der Spike pusht erfolgreich gegen Azure DevOps (per Credential-Injection), hat
  aber keine GitHub-Credentials.
- Zurück auf den Host kommt der Code über das Remote `sandbox-<name>`. Seit
  v0.54.0 geht das nur bei laufender Sandbox.

**Nachtrag:** Inzwischen geklärt. Push und Pull aus der Sandbox funktionieren,
sofern in der sbx-env ein passendes Secret für das Git-Remote konfiguriert ist.
Ohne Secret bleibt nur der Rückweg über `sandbox-<name>`.

**Nachtrag (Spike 1, 2026-11-26):** Im Klon zeigt `origin` auf die Klon-Quelle
`/run/sandbox/source`, nicht auf das echte Remote. Für Push und Pull gegen das
echte Remote muss `origin` zuerst umgestellt werden (siehe S2 und H2).
**Korrigiert (2026-12-03, Abnahme M14):** Nicht nötig, `sbx` übernimmt den echten
`origin` beim Klonen (H2).

**Bewertung:** geklärt (Voraussetzung: konfiguriertes Secret)

**Blocker-Potenzial:** niedrig (G4 ist optional)

### S10 – Ressourcenbedarf mehrerer Sandboxes

**Frage:** Wie viele SBX-Workspaces sind parallel realistisch?

**Ergebnis:**

- Jede Sandbox ist eine eigene MicroVM mit eigenem Docker-Daemon. Images und
  Layer werden nicht geteilt.
- RAM-Default: 50 % des Host-Speichers. CPU-Default: alle CPUs. Beides lässt sich
  über `sandboxOptions` begrenzen.
- Die Sandbox des Spikes belegt etwa 3,4 GB Image und 0,6 GB Layer.
- Lokale Kits brauchen zusätzlich eine Builder-Sandbox.
- Eine belastbare Zahl für „wie viele parallel“ gibt es nicht.

**Entscheidung:** Kein Spike. Der Ressourcenbedarf wird als Risiko akzeptiert.
Wie viele SBX-Workspaces parallel tragen, zeigt sich im Betrieb; begrenzen lässt
sich der Bedarf je Sandbox über `sandboxOptions`.

**Bewertung:** Risiko akzeptiert, kein Spike

**Blocker-Potenzial:** mittel

### S11 – Stabilität von `sbx env`, `kit`, `ssh`

**Frage:** Wie stabil sind die Teile von sbx, auf denen das Projekt aufbaut?

**Ergebnis:**

- `env`, `kit`, `setup` und `ssh` sind als „EXPERIMENTAL: may change or be
  removed“ markiert.
- Stabile Releases erscheinen etwa wöchentlich, meist mit Breaking Changes:
  - v0.48: Flags umbenannt
  - v0.53: `exec --detach` entfernt
  - v0.54: SSH-Config muss neu erzeugt werden, das Klon-Remote läuft über einen
    neuen Transport
- `env create`, `env run` und `env rm` haben keine JSON-Ausgabe.
- Nachtrag M2 (2026-11-27): `sbx kit validate` scheitert auf einem
  GitHub-Runner ohne Docker-Anmeldung mit „not signed in to Docker“ (sbx
  v0.54.1). Die CI ruft es deshalb nicht auf; Kit-Build und
  `kit-tck validate` decken die Prüfung dort ab.

**Bewertung:** geklärt

**Blocker-Potenzial:** mittel (sbx-Version pinnen, Pflegeaufwand)

### S12 – Governance für lokale Kits

**Frage:** Kann eine Organisation das mitgelieferte Kit blockieren?

**Ergebnis:** Ja. `kit.allowLocalKits` (Default `true`) und `kit.allowedSources`
(Default docker.io und dhi.io) können per Organisations-Governance eingeschränkt
werden. Auf dem Entwicklungsrechner ist nichts eingeschränkt.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

---

## Konnektivität und Editor

### K1 – SSH vom Mac in die Sandbox

**Frage:** Wie erreicht Paseo den Daemon in der Sandbox per SSH?

**Ergebnis:**

- `sbx setup ssh` erzeugt eine SSH-Config, die in `~/.ssh/config` eingebunden wird
  (auf dem Entwicklungsrechner bereits vorhanden).
- `ssh <name>.sbx` läuft über `ProxyCommand sbx ssh proxy %n` zum sbx-Daemon:
  - kein sshd in der Sandbox
  - keine Schlüssel
  - Host-Keys über `KnownHostsCommand`
- Weiterleitungen sind zu Loopback-Zielen in der Sandbox erlaubt. Genau das
  braucht Paseo mit `-W 127.0.0.1:6767`.
- Der Spike nutzt diesen Weg erfolgreich (`paseo host add ssh://<name>.sbx`).
- Einschränkungen:
  - Das Feature ist experimentell.
  - Es braucht einen aktiven Docker-Login. Läuft er ab, fallen die Hosts aus
    (vermutet).
- Ein Gegentest mit `-W` unter v0.54.1 steht aus.

**Bewertung:** geklärt

**Blocker-Potenzial:** niedrig

### K2 – VS Code in der Sandbox öffnen

**Frage:** Lässt sich der SBX-Workspace in VS Code öffnen (E1)?

**Ergebnis:**

- **VS Code Remote-SSH auf `<name>.sbx`** ist von Docker offiziell dokumentiert.
  Das Image ist Debian (glibc).
- Fallstricke:
  - `ldconfig` fehlt, das Spike-Kit behebt das.
  - Auf macOS gibt es eine Reconnect-Schleife; Workaround
    `remote.SSH.useLocalServer: false`.
  - Extension-Downloads aus der Sandbox sind teils von der Policy blockiert.
- Programmatisch öffnet man es mit `code --remote ssh-remote+<name>.sbx <pfad>`.
  Der Pfad in der Sandbox ist derselbe wie auf dem Host.
- **Paseos eingebautes „Open in Editor“ ist für Remote-Hosts deaktiviert.** Die
  Editor-Ziele werden nur bei lokalem Daemon angeboten
  (`paseo:packages/app/src/workspace/open-in-editor/planner.ts:74`), und eine
  vscode-remote-URI kennt Paseo nicht.
- Das Plugin muss eine eigene Aktion bauen, etwa über `addHeaderButton` oder
  `addCommandCenterItem`.
- **M19, Task 0 (2026-12-20):** `code --remote …` und
  `vscode://vscode-remote/ssh-remote+<name>.sbx<pfad>` öffnen beide den Ordner in
  der Sandbox; welcher Weg geht, hängt vom Rechner ab. Eine gestoppte Sandbox
  startet beim Verbinden. Header-Buttons, Command-Center-Einträge, Badges und
  Panels zeigt die App nur von Plugins auf dem Host des Workspaces
  (`buttonMatches` in `paseo:packages/app/src/plugins/buttons/model.ts`). Ein
  Button im Header eines SBX-Workspaces braucht also ein Plugin in der Sandbox; es
  erreicht das Mac-Plugin über `globalThis` in der App, weil alle Plugin-Clients
  in einem JS-Kontext laufen (nicht dokumentiert). Übersicht:
  [Funktionsgrafik](plans/2026-12-19-in-vscode-oeffnen-flaechen.svg).
- Ein Dev-Container-Attach scheidet aus, weil Sandboxes MicroVMs sind und für
  Docker Desktop nicht sichtbar.

- **M19, Abnahme 3 (2026-12-20):** Die getesteten Extensions laufen alle in
  der Sandbox. Der Button kommt von einem Plugin in der Sandbox; die App fragt
  dafür je neuer Sandbox einmal nach der Freigabe.

**Bewertung:** teilweise, Spike nötig (eigene Aktion, Extensions)

**Blocker-Potenzial:** mittel

### K3 – Andere Editoren

**Frage:** Welche Editoren außer VS Code lassen sich anbinden (E2, optional)?

**Ergebnis:**

- Docker nennt Cursor und weitere Tools mit SSH-Remote. In M19 nicht geprüft
  (nicht relevant); die Aktion hat schon ein Feld `editor` für weitere Editoren.
- Bei Zed (`zed ssh://<name>.sbx/<pfad>`) und JetBrains Gateway wird vermutet,
  dass es geht.
- Finder, Xcode und Android Studio scheiden praktisch aus.

**Bewertung:** teilweise

**Blocker-Potenzial:** niedrig (optional)

### K4 – Ports von Workspace-Skripten

**Frage:** Wie erreicht man Dev-Server aus Workspace-Skripten in der Sandbox (T2)?

**Ergebnis:**

- Ports vergibt der Daemon in der Sandbox.
- Die App baut Links auf `localhost`, die bei SSH-Hosts auf dem Mac landen
  (`paseo:packages/app/src/utils/workspace-script-links.ts:39-59`). Eine
  Weiterleitung gibt es nicht.
- Bausteine, die es gibt:
  - `sbx port publish`: Der Dienst muss auf `0.0.0.0` lauschen, Port-Kollisionen
    verwaltet das Plugin.
  - `ssh -L` über `<name>.sbx`
  - Paseos eingebauter Service-Proxy, der alle Skripte über einen Port bedient
    (`PASEO_SERVICE_PROXY_PUBLIC_BASE_URL`)

**Entscheidung:** Optional. Workspace-Skripte mit dauerhaftem Port (z. B.
Dev-Server) sind ein Nice-to-have. Skripte ohne Port, etwa Build oder Tests,
betrifft das nicht.

**Bewertung:** optional, Spike nötig, falls umgesetzt

**Blocker-Potenzial:** niedrig

---

## Feature-Abdeckung

Abgleich der Pflicht-Features aus der [Feature-Aufstellung](DESIGN.md#feature-aufstellung)
mit den Ergebnissen. Grundregel (belegt): Fast alle Features sind RPCs an den
Daemon, dem der Workspace gehört, und laufen damit in der Sandbox. Nur einzelne
Desktop-Funktionen sperrt die App bei Remote-Hosts.

| # | Feature | Stand | Lücke bzw. offener Punkt |
|---|---|---|---|
| W4 | Workspace-Setup | teilweise | `worktree.setup` läuft auf dem Daemon, der den Worktree anlegt. Ein Workspace ohne Worktree braucht `paseo workspace setup`. `worktree-include` kopiert nur auf demselben Host. Ignorierte Dateien wie `.env` fehlen im Klon und müssten vom Plugin übertragen werden. |
| W5 | Workspace verwalten | teilweise | Umbenennen und Archivieren funktionieren als RPC. Das Archivieren auf dem Sandbox-Host erreicht das Plugin aber nicht (P3). |
| A1–A3 | Agent starten, Chat, Berechtigungen | im Spike belegt | Provider-CLIs müssen in der Sandbox sein; die Credentials über den Proxy funktionieren (S8). |
| A4 | Rewind und Fork | teilweise | „Fork in neuen Workspace“ legt einen Worktree **in derselben Sandbox** an statt einer neuen Sandbox. Das widerspricht „eine Sandbox pro Workspace“. |
| A5 | Subagenten | laut Code ok | – |
| A6 | Session-Import | laut Code ok | Es sind nur Sessions sichtbar, die in der Sandbox entstanden sind. |
| A7 | Profile und Skills | teilweise | Host-weite Konfiguration (H7) |
| A8 | Agent-Hooks | laut Code ok | Bleiben lokal in der Sandbox und brauchen `paseo` im PATH. |
| G1–G3 | Status/Diff, Review, Branches | laut Code ok | Laufen in der Sandbox. Im Spike nicht ausdrücklich getestet. |
| E1 | In VS Code öffnen | Lücke | Eingebaute Funktion bei Remote-Hosts deaktiviert, das Plugin muss eine eigene Aktion bauen (K2). |
| E3–E5 | Explorer, Datei-Links, Upload | laut Code ok | Upload auf Remote-Hosts ist ausdrücklich unterstützt. |
| T1 | Terminals | im Spike belegt | Workaround für `SHELL=/bin/sh` nötig. Terminal-Profile sind host-weit. |
| T2 | Workspace-Skripte | Lücke (optional) | Ports sind vom Mac aus nicht erreichbar (K4). Skripte mit dauerhaftem Port sind ein Nice-to-have. |
| X1 | Einstellungen | teilweise | Viele Einstellungen gelten pro Host (H7). |
| X2 | Sprachmodus und Diktat | Spike nötig | Läuft im Sandbox-Daemon (vermutet). Jede Sandbox würde Sprachmodelle laden; Alternative OpenAI-Backend oder Abschalten. |
| X3 | Benachrichtigungen | laut Code ok | Kommen über die Host-Verbindung. |
| X4a | Remote-Zugriff per SSH | geklärt | Ist der Mechanismus selbst (H1, K1). |
| X5 | Nutzungsanzeige | teilweise | Liest die Credentials des Hosts des aktiven Workspaces. Bei Credentials, die der Proxy verwaltet, bleibt die Anzeige evtl. leer. |

---

## Abweichungen vom Wunschablauf

Gegenüber dem [Wunschablauf](DESIGN.md#ablauf-beim-anlegen-eines-sbx-workspaces)
ergeben sich diese Punkte:

1. **Einstieg (Schritt 1).** *Entschieden:* eine Action „In Sandbox erstellen“ im
   Dialog „Neuer Workspace“, mit Vorprüfung und Auschecken in einem Modal (P1).
2. **Worktree und Klon (Schritte 2 und 4).** Diese Kombination ist nicht möglich.
   *Entschieden:* Ziel-Branch im Haupt-Checkout auschecken und daraus klonen
   (Ausweg a aus S2). Der schreibgeschützte Mount der Klon-Quelle ist
   akzeptiert (S3).
3. **Umleiten (Schritt 7).** *Entschieden:* Das Plugin legt den Workspace direkt
   auf dem Sandbox-Host an. Ein lokaler Workspace im Haupt-Checkout trägt nur das
   Terminal für das Erstellen der Sandbox (P2, Nachtrag 2026-12-02).
4. **Archivieren.** Der Auslöser liegt auf dem Sandbox-Daemon, nicht beim Plugin
   auf dem Mac. Es braucht eine Beobachtung über Daemon-Grenzen hinweg (P3).
   *Entschieden:* So akzeptiert. Wie die Beobachtung genau aussieht, wird bei der
   Umsetzung betrachtet (Kandidat: Lösungsidee aus P3).
5. **Paseo-Start.** Das übernimmt voraussichtlich Paseos Wiederverbinden über SSH
   ohne eigenes Zutun des Plugins (S6). Im Gegenzug bleibt keine Sandbox gestoppt,
   solange ihr Host aktiv ist (H3). *Entschieden:* So akzeptiert. Die Details
   werden bei der Umsetzung betrachtet.
6. **Freigabe-Terminal (Schritt 4).** *Entschieden (2026-12-02, ersetzt die
   Entscheidung vom 2026-11-25):* Die Freigabe läuft in einem Terminal-Tab im
   Workspace des Haupt-Checkouts. `sbx env create` läuft dort interaktiv ohne
   `--force`, das Plugin wartet auf den Exit-Code (P5, S4).

Alle Punkte sind entschieden. Die Punkte 4 und 5 sind als Abweichung akzeptiert
und werden bei der Umsetzung genauer betrachtet.

## Spike-Kandidaten

Was nur durch Ausprobieren klärbar ist, nach Blocker-Potenzial sortiert. Die
Planung der Spikes erfolgt gemeinsam.

| Priorität | Spike | Klärt |
|---|---|---|
| 1 | ~~**Klon-Strategie**: Trägt Ausweg a aus S2 (Branch im Haupt-Checkout auschecken, mit `--clone` erstellen, Branch zurücksetzen) mit sbx v0.54.1, inklusive Rückweg der Commits über `sandbox-<name>`?~~ **Erledigt (2026-11-26):** Ausweg a trägt, Ergebnisse in S2 | S2, H2 |
| 2 | ~~**Workspace auf dem Sandbox-Host per Plugin anlegen**: Action im Dialog, `hosts.add` und `hosts.client(id).workspaces.create` aus dem Plugin; Darstellung in der App (Gruppierung, Host-Badge); gibt es einen Weg, direkt in den neuen Workspace zu springen?~~ **Erledigt (2026-12-06):** in M13, M14 und M14.5 umgesetzt, Ergebnisse in P2, P6, P7 und H2 | P2, P6, H2 |
| 3 | **Lebenszyklus über Daemon-Grenzen**: ~~Archivieren auf dem Sandbox-Host beobachten~~ **erledigt (2026-12-06):** Abgleich der Registry per SSH, Ergebnisse in P3. Offen: Sandbox entfernen, Host austragen; Routine-Check für Offline-Hosts (siehe H3); verschwinden die Einträge toter Hosts aus der App? | P3, H3, S7 |
| 4 | ~~**Freigabe über den Plan**: `sbx env plan` ohne TTY aus dem Plugin, Anzeige im Modal, `create --force` danach; Fortschritt per Subscription~~ **Ersetzt (2026-12-02):** Freigabe im Terminal, Ergebnisse des Terminal-Spikes in P2, P5 und S7 | P5, S4 |
| 5 | **Durchstich mit aktuellen Versionen**: Paseo 0.17.4 im Kit, sbx 0.54.1, `ssh -W` über `<name>.sbx`, Verhalten nach Neustart, Versionsabweichung | K1, S5, S6, H5 |
| 6 | **Agenten-Umgebung**: Nutzungsanzeige, Sprachmodus, Übernahme von Einstellungen | X2, X5, H7 |
| 7 | **VS Code aus dem Plugin**: eigene Aktion mit `code --remote ssh-remote+…`, Verhalten von Extensions | K2 |
| 8 | **Skript-Ports** (optional): Weiterleitung vom Mac in die Sandbox | K4 |

## Bereits durch den Spike bewiesen

Aus der BM AI Software Factory lässt sich übernehmen:

- Paseo-Daemon als V3-Mixin-Kit: Installation per npm, Start bei jedem Boot über
  einen Startbefehl im Hintergrund, `long-running@1`
- Host-Registrierung per `paseo host add ssh://<name>.sbx` mit Metadaten, Upsert
  und Austragen im `preRemove`-Hook
- SSH über `sbx setup ssh` als Transport. Eine Verbindung startet eine gestoppte
  Sandbox.
- Agenten, Worktrees, Terminals und Projekte des Daemons in der Sandbox,
  einschließlich der nötigen Workarounds (`SHELL`, Umgebungsvariablen, npm-Wrapper)
- `sbx env create` mit interaktivem Plan, Host-Hooks und Klon-Modus mit Rückweg
  über `sandbox-<name>`
- Credential-Injection über den Proxy und Netzwerk-Policies im Kit

Eine Sandbox pro Paseo-Workspace, die Plugin-API und Paseo 0.17.4 deckt der Spike
nicht ab. Er nutzt eine Sandbox pro Repository mit mehreren Worktrees darin.
