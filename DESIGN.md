# paseo-sbx – Design

> Übergeordnetes Design-Dokument. Es hält Ziele, Abgrenzungen und Rahmenbedingungen
> des Projekts fest und dient als Grundlage für die Planung. Feature-Details gehören
> in eigene Dokumente.

## Zweck

paseo-sbx ist ein Plugin für [Paseo](https://paseo.sh), das Workspaces automatisch
in Docker-Sandboxes (`sbx`) laufen lässt. Statt direkt auf dem Host arbeiten die
Agenten eines Workspaces in einer eigenen, isolierten Sandbox. Paseo soll sich
dabei so weit wie möglich wie gewohnt bedienen lassen.

## Begriffe

| Begriff | Bedeutung |
|---|---|
| **Projekt** | Ein Paseo-Projekt (in der Regel ein Repository). Ein Projekt kann mehrere Workspaces haben. |
| **Workspace** | Ein Paseo-Workspace innerhalb eines Projekts, entweder das lokale Verzeichnis selbst oder ein Git-Worktree. |
| **Sandbox** | Eine Docker-Sandbox, verwaltet über die `sbx`-CLI. |
| **sbx-env** | Eine deklarative Umgebungsdatei (`sbxenv.yaml`), die `sbx env` auswertet. Sie legt Agent, Kits, Workspace-Mounts, Umgebungsvariablen, Secrets und Credential-Bindings einer Sandbox fest. |
| **Kit** | Ein deklaratives `sbx`-Artefakt, das Sandboxes um Credentials, Netzwerk-Policies, Umgebungsvariablen, Startbefehle und Dateien erweitert. Es gibt Kits der Version 2 und 3. |

## Vision

Grober Entwurf, wie sich paseo-sbx aus Sicht der Nutzerin oder des Nutzers anfühlen
soll. Was dabei im Hintergrund passiert, ist hier bewusst offen gelassen.

### 1. Projekt anlegen

Das Projekt wird ganz normal in Paseo angelegt: als lokaler Ordner, per Checkout
oder per Clone. SBX spielt dabei noch keine Rolle.

### 2. SBX-Workspace anlegen

Beim Anlegen eines neuen Workspaces steht im Dropdown neben „Lokal“ und „Worktree“
eine dritte Option:

```
Neuer Workspace
  ┌──────────────┐
  │ Lokal        │
  │ Worktree     │
  │ SBX-Sandbox  │  ◄── neu
  └──────────────┘
```

Wird „SBX-Sandbox“ gewählt, übernimmt das Plugin und richtet Workspace und Sandbox
ein. Am Ende steht ein Workspace, der in einer Sandbox läuft.

### 3. Mit dem Workspace arbeiten

Im SBX-Workspace stehen die normalen Paseo-Funktionen zur Verfügung: einen Chat mit
einem Agenten öffnen, ein Terminal öffnen, eine externe IDE öffnen, Dateien ansehen,
Git nutzen und so weiter. Aus Sicht der Nutzerin oder des Nutzers fühlt sich der
Workspace an wie jeder andere. Was genau funktionieren muss, legt die
[Feature-Aufstellung](#feature-aufstellung) fest.

### 4. Lebenszyklus der Sandbox

Die Sandbox lebt so lange wie der Workspace:

| Ereignis | Was mit der Sandbox passiert |
|---|---|
| Workspace wird angelegt | Sandbox wird erstellt und gestartet. |
| Paseo wird beendet | Sandbox läuft weiter. |
| Paseo wird gestartet | Läuft die Sandbox nicht (z. B. nach einem Neustart des Rechners), wird sie automatisch gestartet. |
| Workspace wird archiviert | Sandbox wird automatisch zerstört. |

## Ziele

1. **SBX als eigene Workspace-Art.** Beim Anlegen eines Workspaces gibt es neben
   „Lokal“ und „Worktree“ eine dritte Option **SBX-Sandbox**. Jeder SBX-Workspace läuft in
   einer eigenen Sandbox. Lokale und Worktree-Workspaces bleiben unverändert und
   laufen weiterhin ohne Sandbox.
2. **Die Kern-Features von Paseo funktionieren normal.** Nicht jedes Feature muss
   funktionieren, die Kern-Features aber schon. Dazu gehören vor allem:
   - die Git-Informationen des Workspaces sehen,
   - den Workspace in VS Code öffnen,
   - die gewohnten Einstellungen vornehmen (mehr oder weniger alles, was Paseo
     ohne Sandbox einstellen lässt).

   Welche Features im Einzelnen Pflicht sind, legt die
   [Feature-Aufstellung](#feature-aufstellung) fest.
3. **Keine Sonderregeln für Agenten-Features.** Das Plugin verbindet Workspace und
   Sandbox so, dass Paseo seine Agenten-Features selbst abdeckt. Es baut keine
   eigene Logik für einzelne dieser Features nach.
4. **Die Sandbox lebt so lange wie der Workspace.** Sie wird mit dem Workspace
   erstellt, beim Start von Paseo bei Bedarf wieder gestartet und beim Archivieren
   des Workspaces zerstört (siehe [Lebenszyklus](#4-lebenszyklus-der-sandbox)).
5. **Die sbx-env steuert die Sandbox.** Wie die Sandbox eines Workspaces aufgebaut
   wird, legt allein dessen sbx-env fest. Das Plugin erfindet kein eigenes
   Konfigurationsformat daneben.

## Nicht-Ziele

- **Vollständige Feature-Parität mit Paseo ohne Sandbox.** Features außerhalb des
  Kerns dürfen in der Sandbox eingeschränkt sein oder fehlen.

- **Pull-Request-Features in SBX-Workspaces** (G5). Funktionieren sie, ist das in
  Ordnung, aber das Projekt tut nichts dafür.
- **Eingebetteter Browser und Browser-Tools in SBX-Workspaces** (T3). Wie bei G5.
- **Mobil-App und Pairing für SBX-Workspaces** (X4b). Wie bei G5.
- **Andere Paseo-Plugins in SBX-Workspaces** (X6). Komplett außerhalb des Scopes.

Weitere Nicht-Ziele werden bei Bedarf ergänzt. Die Feature-Aufstellung führt
Nicht-Ziele einzelner Features mit der Einstufung „Nicht-Ziel“.

## Rahmenbedingungen

- **Projekte entstehen ohne SBX.** Ein Projekt wird wie gewohnt in Paseo angelegt.
  Ein lokaler Klon des Repositories ist Voraussetzung, und das ist auch so gewollt,
  weil `sbx` mit einem lokalen Repository arbeitet.
- **Grundlage ist `sbx env`.** Das Plugin baut auf dem sbx-env-Mechanismus auf und
  nicht auf eigenen, direkten `sbx create`/`sbx run`-Aufrufen mit selbst
  zusammengestellten Parametern.
- **Die sbx-env liegt im Root des Repositories.** Jedes Repository bringt seine
  sbx-env im Root-Verzeichnis mit. Bei Worktree-Workspaces gilt damit die Datei
  im jeweiligen Worktree, also die Fassung des ausgecheckten Branches.
- **Ausschließlich V3-Kits.** Das Projekt arbeitet nur mit Kits der Version 3.
  V2-Kits werden nicht unterstützt.
- **Plugin und Kit sind beide erlaubt.** Das Projekt darf aus zwei Bestandteilen
  bestehen:
  1. dem **Paseo-Plugin**,
  2. einem **sbx-Kit (V3)**, das das Plugin mitbringt.

  Ob tatsächlich beide gebraucht werden, ist offen und stellt sich im Laufe des
  Projekts heraus.
- **Ein mitgeliefertes Kit ist Pflichtbestandteil der sbx-env.** Liefert das Projekt
  ein Kit, muss die sbx-env eines Workspaces es einbinden, damit das Zusammenspiel
  funktioniert. Eine sbx-env ohne dieses Kit wird dann nicht unterstützt.

## Grobes Zielbild

```
Paseo (Host)
 └─ Projekt (lokaler Klon, sbxenv.yaml im Root)
     ├─ Workspace „lokal“      ──► ohne Sandbox (unverändert)
     ├─ Workspace „Worktree“   ──► ohne Sandbox (unverändert)
     ├─ Workspace „SBX“ A      ──► sbx-env ──► Sandbox A
     └─ Workspace „SBX“ B      ──► sbx-env ──► Sandbox B

paseo-sbx
 ├─ Paseo-Plugin        – verbindet Paseo-Workspaces mit ihren Sandboxes
 └─ sbx-Kit (V3, opt.)  – stellt in der Sandbox bereit, was das Plugin dort braucht
```

Wie die Arbeit zwischen Plugin und Kit aufgeteilt wird, ist noch offen.

## Technischer Ansatz (Wunschablauf)

Erster Entwurf, wie sich die [Vision](#vision) technisch umsetzen lässt. Er beruht
auf bisherigen Erfahrungen mit `sbx` und ist noch nicht verifiziert.

### Kernidee

Der SBX-Workspace läuft nicht auf dem lokalen Paseo-Daemon. In der Sandbox läuft
ein **eigener Paseo-Daemon**, den das Plugin per SSH als weiteren Paseo-Host
einbindet. Paseo spricht mit diesem Daemon wie mit jedem anderen entfernten Host.
Deshalb funktionieren Agenten, Terminals, Dateien und Git dort ohne Sonderlogik
(vgl. Ziel 3).

### Ablauf beim Anlegen eines SBX-Workspaces

1. **Option wählen.** Im Dialog für einen neuen Workspace wird „SBX-Sandbox“
   gewählt, zusammen mit dem gewünschten Branch. Ab hier übernimmt das Plugin.
2. **Worktree anlegen.** Für den Branch wird auf dem Host ein Git-Worktree erstellt.
3. **sbx-env prüfen.** Das Plugin prüft, ob im Root des Worktrees eine
   `sbxenv.yaml` liegt.
   - Fehlt sie, wird abgebrochen.
   - Liegt sie vor, geht es weiter.
4. **Sandbox erstellen.** Aus dieser sbx-env wird eine neue Sandbox erstellt:
   - **immer im Klon-Modus** (`sbx env create --clone`), **nie** mit eingebundenem
     Host-Verzeichnis,
   - nur **erstellt** (`create`), nicht gestartet mit `run`. Es wird also noch
     kein Agent gestartet.

   Währenddessen zeigt Paseo eine Terminal-Ansicht. Dort sieht man den Fortschritt
   und bestätigt die Freigabe, die `sbx env` vor dem Erstellen verlangt.
5. **Paseo-Daemon in der Sandbox starten.** In der Sandbox wird ein Paseo-Daemon
   gestartet.
6. **Daemon als Host einbinden.** Das Plugin hinterlegt diesen Daemon automatisch
   per SSH als neuen Paseo-Host.
7. **Workspace umleiten.** Der neue Workspace wird auf diesen Host umgelenkt und
   startet dort.

Ab diesem Punkt arbeitet man im SBX-Workspace wie in jedem anderen Workspace.

```
Paseo-App
   │  „SBX-Sandbox“ + Branch
   ▼
paseo-sbx-Plugin (Host)
   ├─ 1. git worktree add <branch>
   ├─ 2. sbxenv.yaml vorhanden?  ── nein ──► Abbruch
   ├─ 3. sbx env create --clone   (Freigabe im Terminal)
   ├─ 4. Paseo-Daemon in der Sandbox starten
   ├─ 5. Daemon per SSH als Paseo-Host hinterlegen
   └─ 6. Workspace auf diesen Host umleiten
                 │
                 ▼
        Sandbox (Klon des Worktrees)
          └─ Paseo-Daemon ◄── SSH ── Paseo-App
```

### Lebenszyklus, technisch gesehen

Abgeleitet aus dem [Lebenszyklus der Vision](#4-lebenszyklus-der-sandbox), noch
nicht im Detail besprochen:

| Ereignis | Technisch |
|---|---|
| Paseo wird gestartet | Sandbox bei Bedarf starten, danach den Paseo-Daemon darin, sodass der Host wieder erreichbar ist. |
| Workspace wird archiviert | Sandbox mit `sbx env rm` entfernen und den Paseo-Host austragen. Was mit dem Worktree auf dem Host passiert, ist noch offen. |

### Was aus dem Ansatz folgt

Beobachtungen zum Wunschablauf, keine Entscheidungen:

- **Ein Kit liegt nahe.** Der Paseo-Daemon und ein SSH-Zugang müssen in jeder
  Sandbox verfügbar sein. Das wäre eine typische Aufgabe für das mitgelieferte
  V3-Kit.
- **Code-Änderungen leben in der Sandbox.** Im Klon-Modus arbeitet der Agent auf
  einer Kopie im Container. Der Worktree auf dem Host bleibt unverändert. Commits
  aus der Sandbox sind auf dem Host über das Git-Remote `sandbox-<name>`
  erreichbar.
- **Ein Name pro Workspace.** Jede Sandbox braucht einen eindeutigen Namen
  (`sbx env create --name …`), über den das Plugin sie später wiederfindet.
- **SSH muss vom Host aus erreichbar sein**, z. B. über einen veröffentlichten Port
  der Sandbox.

### Vorarbeiten und Informationsquellen

Im Projekt **BM AI Software Factory** (lokal unter
`/Library/Repos/INT/BM_AI_Software_Factory`) gibt es bereits einen Spike mit `sbx`.
Er enthält:

- eine sbx-env-YAML-Datei,
- einen sbx-Ordner, darin unter anderem ein **Paseo-Kit**.

Der Spike setzt einen ähnlichen Ablauf schon um, allerdings ohne Plugin: Die
Sandbox wird von Hand gestartet, beim Start registriert sie einen neuen
Paseo-Daemon, und mit diesem verbindet man sich anschließend in Paseo.

paseo-sbx führt diese Idee weiter. Das Plugin übernimmt das komplette Management
der Sandbox, so wie im [Wunschablauf](#ablauf-beim-anlegen-eines-sbx-workspaces)
beschrieben.

Der Spike ist hier nur als Informationsquelle festgehalten und noch nicht
ausgewertet.

## Feature-Aufstellung

Grundlage ist Paseo 0.17.4 (CLI und Desktop-App). Die Spalte **Einstufung** gibt
an, was für SBX-Workspaces gilt:

- **Pflicht:** muss in SBX-Workspaces funktionieren,
- **Pflicht (implizit):** muss funktionieren, und zwar ohne eigene Logik im Plugin,
  allein dadurch, dass Paseo es abdeckt,
- **Optional:** schön, wenn es funktioniert,
- **Nicht-Ziel:** wir tun nichts dafür, dass es funktioniert; funktioniert es
  trotzdem, ist das in Ordnung,
- **Außerhalb des Scopes:** spielt für das Projekt keine Rolle und wird nicht betrachtet,
- **Nicht betroffen:** läuft ohne SBX und bleibt unverändert.

### Projekte und Workspaces

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| W1 | Projekt registrieren | Lokales Verzeichnis als Projekt anlegen oder ein GitHub-Repo klonen. | Nicht betroffen: Projekte entstehen ohne SBX, ein lokaler Klon ist Voraussetzung. |
| W2 | Lokaler Workspace | Workspace direkt im Projektverzeichnis. | Nicht betroffen: bleibt eine eigene Option ohne Sandbox. SBX kommt als dritte Option hinzu. |
| W3 | Worktree-Workspace | Workspace als Git-Worktree: neuer Branch, bestehender Branch oder Checkout eines PRs/MRs. | Nicht betroffen: wie W2. |
| W4 | Workspace-Setup | Setup-Befehle beim Anlegen eines Workspaces, inkl. Übernahme ignorierter Dateien in Worktrees (`worktree-include`). | Pflicht |
| W5 | Workspace verwalten | Umbenennen, archivieren, Hintergrund-Workspaces, gemergte PR-Workspaces automatisch archivieren. | Pflicht |

### Agenten

Die Agenten-Features sollen in SBX-Workspaces **implizit** funktionieren: Paseo
deckt sie selbst ab, und das Plugin enthält keine Sonderbehandlung für einzelne
dieser Features. Funktioniert eines davon nicht, ist das ein Hinweis darauf, dass
die Anbindung der Sandbox an Paseo an grundsätzlicher Stelle nicht stimmt.

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| A1 | Agent starten | Agent mit Provider (Claude Code, Codex, …), Modell, Thinking-Stufe und Modus starten. | Pflicht (implizit) |
| A2 | Chat | Nachrichten senden, unterbrechen, einreihen; Bilder, Dateien sowie Issues/PRs anhängen. | Pflicht (implizit) |
| A3 | Berechtigungen | Berechtigungsanfragen des Agenten erlauben oder ablehnen, Standard-Berechtigungen, Plan- und Auto-Modus. | Pflicht (implizit) |
| A4 | Rewind und Fork | Agent auf einen früheren Stand zurücksetzen; Chat in neuem Tab oder neuem Workspace abzweigen. | Pflicht (implizit) |
| A5 | Subagenten | Vom Agenten gestartete Subagenten anzeigen, ablösen, archivieren. | Pflicht (implizit) |
| A6 | Session-Import | Eine bestehende Provider-Session als Paseo-Agent übernehmen. | Pflicht (implizit) |
| A7 | Agent-Profile und Skills | Vordefinierte Agent-Profile und Skills auswählen und verwalten. | Pflicht (implizit) |
| A8 | Agent-Hooks | Hook-Ereignisse des Agenten an Paseo melden (Status, Aktivität). | Pflicht (implizit) |

### Git

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| G1 | Git-Status und Diff | Änderungen des Workspaces sehen (unified/side-by-side), Diff-Statistik. | Pflicht (gesetzt) |
| G2 | Review-Kommentare | Kommentare im Diff anlegen und an den Agenten geben. | Pflicht |
| G3 | Branches | Branch anzeigen, wechseln (inkl. Stash), Basis-Branch ändern. | Pflicht |
| G4 | Commit, Pull, Push | Änderungen committen, pullen und pushen; Commit-Historie ansehen. | Optional: hängt davon ab, ob die sbx-env der Sandbox das erlaubt. |
| G5 | Pull Requests | PR/MR-Status und Checks sehen, mergen, lokal mergen, Basis-Branch einmergen. | Nicht-Ziel |

### Dateien und Editor

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| E1 | In Editor öffnen | Workspace in VS Code öffnen. | Pflicht (gesetzt). Voraussichtlich über SSH gelöst. |
| E2 | Andere Editoren | Öffnen in Cursor, Zed, WebStorm, Xcode, Android Studio oder Finder. | Optional: keiner davon ist Pflicht. Editoren, die sich leicht anbinden lassen (z. B. weil sie wie VS Code SSH können), werden unterstützt. Welche das sind, wird bei der Umsetzung von E1 entschieden. |
| E3 | Datei-Explorer | Dateien des Workspaces durchsuchen und in der Vorschau ansehen. | Pflicht |
| E4 | Datei-Links | Dateien aus Chat oder Diff heraus öffnen. | Pflicht |
| E5 | Datei-Upload | Dateien in den Workspace hochladen. | Pflicht |

### Terminals, Skripte und Browser

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| T1 | Terminals | Terminals im Workspace öffnen, inkl. Terminal-Profilen. | Pflicht |
| T2 | Workspace-Skripte | Konfigurierte Skripte (z. B. Dev-Server) starten und stoppen, inkl. Port-Zuweisung. | Pflicht |
| T3 | Browser | Eingebetteter Browser-Tab, z. B. für die laufende App; Browser-Tools für den Agenten. | Nicht-Ziel |

### Automatisierung

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| S1 | Schedules | Wiederkehrende Agent-Läufe nach Zeitplan. | Optional |
| S2 | Heartbeats | Wiederkehrende Prompts an einen laufenden Agenten. | Optional |
| S3 | Hub-Trigger | Durch Paseo Hub ausgelöste Läufe. | Optional |

### Einstellungen und Sonstiges

| # | Feature | Beschreibung | Einstufung |
|---|---|---|---|
| X1 | Einstellungen | Die gewohnten Einstellungen von Paseo vornehmen. | Pflicht (gesetzt) |
| X2 | Sprachmodus und Diktat | Sprachsteuerung und Diktat im Chat. | Pflicht |
| X3 | Benachrichtigungen | Hinweise, wenn ein Agent fertig ist oder eine Berechtigung braucht. | Pflicht |
| X4a | Remote-Zugriff per SSH | Zugriff auf Paseo über weitere Hosts per SSH. | Pflicht |
| X4b | Mobil-App und Pairing | Zugriff über die Mobil-App bzw. per Pairing-Link. | Nicht-Ziel |
| X5 | Nutzungsanzeige | Verbrauch der Provider anzeigen. | Pflicht |
| X6 | Andere Plugins | Weitere Paseo-Plugins funktionieren im Sandbox-Workspace. | Außerhalb des Scopes |

## Beobachtungen aus der Umgebung

Stand 2026-11-25 auf dem Entwicklungsrechner:

- Paseo 0.17.4. Plugins bestehen aus einem Manifest (`paseo-plugin.json`) sowie
  einem Server- und einem Client-Teil (`index.server.ts`, `index.client.tsx`) und
  laufen laut CLI als „trusted, unsandboxed plugins“.
- `sbx` v0.54.1. `sbx env` und `sbx kit` sind dort als **experimentell**
  markiert und können sich noch ändern. Das ist ein Risiko für das Projekt.
- `sbx create` kennt zwei Arten, das Repository in die Sandbox zu bringen: das
  Host-Verzeichnis einbinden (Standard) oder mit `--clone` einen privaten Klon im
  Container anlegen. Im zweiten Fall sind die Commits des Agenten auf dem Host über
  das Git-Remote `sandbox-<name>` erreichbar.
- `sbx env` führt Lifecycle-Befehle, befehlsbasierte Secrets und befehlsbasierte
  MCP-Server auf dem Host aus und verlangt dafür eine Freigabe (abschaltbar mit
  `--force`).

## Offene Fragen

- Braucht es neben dem Plugin auch ein Kit, und wie teilen sich beide die Arbeit?
  (Der [Wunschablauf](#technischer-ansatz-wunschablauf) spricht für ein Kit.)
- Erlaubt die Plugin-Schnittstelle von Paseo, eine eigene Option im
  Workspace-Dropdown anzubieten und einen Workspace auf einen anderen Host
  umzuleiten?
- Was passiert beim Archivieren mit dem Worktree auf dem Host?
