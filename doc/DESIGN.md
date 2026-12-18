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

Im Dialog „Neuer Workspace“ wählt man wie gewohnt Projekt und Branch. Neben den
üblichen Feldern bietet das Plugin eine eigene Action an:

```
Neuer Workspace
  Projekt: my-app   Host: Mac   Branch: feature/x   [In Sandbox erstellen]  ◄── neu
                                                                  [Erstellen]
```

Statt „Erstellen“ klickt man auf „In Sandbox erstellen“. Danach übernimmt das
Plugin und richtet Sandbox und Workspace ein. Die Freigabe der Sandbox und ihren
Aufbau verfolgt man in einem Terminal-Tab im Workspace des Haupt-Checkouts. Gibt es
diesen Workspace noch nicht, legt das Plugin ihn einmalig an. Am Ende steht ein
Workspace, der in einer Sandbox läuft und in der App unter demselben Projekt
erscheint.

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

1. **SBX-Workspaces aus dem gewohnten Dialog.** Im Dialog „Neuer Workspace“ gibt
   es eine Action **In Sandbox erstellen**. Jeder SBX-Workspace läuft in einer eigenen
   Sandbox. Lokale und Worktree-Workspaces bleiben unverändert und laufen weiterhin
   ohne Sandbox.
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
  sbx-env im Root-Verzeichnis mit. Für einen SBX-Workspace gilt die Fassung des
  Ziel-Branches, weil das Plugin diesen vor dem Erstellen im Haupt-Checkout
  auscheckt.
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
- **Alle PRs laufen über `pr.yml`.** Es ist der einzige Workflow auf
  `pull_request`. Er ruft die CI von Kit, Plugin und Workflows als aufrufbare
  Workflows auf und wählt sie am Namen des Renovate-Branches aus. Alle anderen
  PRs prüfen alle drei. Ein `renovate/*`-Branch ohne Eintrag in `pr.yml` lässt
  die Auswahl scheitern. Als einziger Job mergt `pr.yml` Renovate-PRs, sobald
  alle aufgerufenen Prüfungen grün sind, und startet sie danach auf `main`. Eine
  neue Renovate-Gruppe braucht deshalb immer auch einen Eintrag in `pr.yml`.

## Grobes Zielbild

```
Paseo-App
 ├─ Host „Mac“ (lokaler Daemon mit paseo-sbx-Plugin)
 │   └─ Projekt (Haupt-Checkout, sbxenv.yaml im Root)
 │       ├─ Workspace „lokal“      ──► ohne Sandbox; im Haupt-Checkout,
 │       │                             trägt das Terminal für sbx env create
 │       └─ Workspace „Worktree“   ──► ohne Sandbox (unverändert)
 ├─ Host „sbx A“ (Paseo-Daemon in Sandbox A)
 │   └─ Workspace „SBX“ A          ──► Klon des Projekts in Sandbox A
 └─ Host „sbx B“ (Paseo-Daemon in Sandbox B)
     └─ Workspace „SBX“ B          ──► Klon des Projekts in Sandbox B

paseo-sbx
 ├─ Paseo-Plugin        – legt Sandboxes, Hosts und SBX-Workspaces an
 └─ sbx-Kit (V3, opt.)  – stellt in der Sandbox bereit, was das Plugin dort braucht
```

Jeder SBX-Workspace gehört technisch zu einem eigenen Paseo-Host. Die App zeigt ihn
trotzdem unter demselben Projekt an, weil sie Projekte über Hosts hinweg anhand der
Git-Remote-URL zusammenfasst.

Wie die Arbeit zwischen Plugin und Kit aufgeteilt wird, ist noch offen.

## Technischer Ansatz (Wunschablauf)

Entwurf, wie sich die [Vision](#vision) technisch umsetzen lässt. Einstieg und
Anlegen des Workspaces sind gegen die Plugin-API von Paseo geprüft (siehe
[Machbarkeitsprüfung](FEASIBILITY.md), P1 und P2). Schritte 1 bis 7 sind
umgesetzt bzw. im Terminal-Spike vom 2026-12-02 belegt (P5). Der Rest beruht auf
bisherigen Erfahrungen mit `sbx` und ist noch nicht verifiziert.

### Kernidee

Der SBX-Workspace läuft nicht auf dem lokalen Paseo-Daemon. In der Sandbox läuft
ein **eigener Paseo-Daemon**, den das Plugin per SSH als weiteren Paseo-Host
einbindet. Paseo spricht mit diesem Daemon wie mit jedem anderen entfernten Host.
Deshalb funktionieren Agenten, Terminals, Dateien und Git dort ohne Sonderlogik
(vgl. Ziel 3).

### Ablauf beim Anlegen eines SBX-Workspaces

1. **Action auslösen.** Im Dialog „Neuer Workspace“ wählt man Projekt und Branch
   und klickt auf „In Sandbox erstellen“. Die Action liest Projekt, Host und Branch
   aus dem Dialog. Ab hier übernimmt das Plugin. Vorprüfung und Auschecken zeigt es
   in einem eigenen Modal. Der normale Erstellen-Weg des Dialogs wird nicht genutzt.
2. **Repository finden.** Das Plugin ermittelt das Verzeichnis des Projekts auf dem
   aktuellen Host, also den Haupt-Checkout auf dem Mac.
3. **Ziel-Branch auschecken.** Im Haupt-Checkout wird der gewählte Branch
   ausgecheckt bzw. neu angelegt.
   - Hat der Haupt-Checkout uncommittete Änderungen oder ist der Branch schon in
     einem anderen Worktree ausgecheckt, bricht das Plugin ab.
   - Das Plugin stellt den vorherigen Branch nicht wieder her. Der Haupt-Checkout
     bleibt auf dem Ziel-Branch, auch bei Abbruch oder Fehler. Das Modal weist
     vorher darauf hin und warnt, wenn ein Workspace der App im Haupt-Checkout
     arbeitet (festgelegt 2026-11-29).
4. **sbx-env prüfen.** Das Plugin prüft, ob im Root des Haupt-Checkouts eine
   `sbxenv.yaml` liegt.
   - Fehlt sie, wird abgebrochen.
   - Liegt sie vor, geht es weiter.
5. **Workspace des Haupt-Checkouts bereitstellen.** Das Plugin sucht unter den
   Workspaces des Projekts einen, dessen Verzeichnis der Haupt-Checkout ist. Gibt
   es keinen, legt es einen an (`workspaces.create` mit Quelle `directory`, ergibt
   einen `local_checkout`). Ein vorhandener Workspace wird unverändert genutzt.
   Einen neu angelegten Workspace markiert das Plugin in seinen Metadaten
   (`paseo-sbx: { role: "terminal" }`). Ist die Sandbox fertig, archiviert das
   Plugin diesen markierten Workspace, wenn er sonst leer ist: kein Terminal,
   kein Agent, keine Änderungen im Haupt-Checkout, kein anderer laufender
   Vorgang. Sonst bleibt er und dient beim nächsten SBX-Workspace wieder als Ort
   für das Terminal. Löschen kann Paseo Workspaces nicht, nur archivieren; die
   Dateien im Haupt-Checkout bleiben unberührt. Einen Workspace ohne Markierung
   fasst das Plugin nie an (festgelegt 2026-12-02, Aufräumen 2026-12-06).
6. **Sandbox im Terminal erstellen.** Das Plugin öffnet in diesem Workspace einen
   Terminal-Tab, wechselt dorthin und schließt das Modal. Im Terminal läuft
   `sbx env create --clone --name …`:
   - **ohne `--force`**: `sbx` zeigt den Plan selbst an (Host-Befehle,
     Credentials, Mounts, Ports) und fragt nach der Freigabe. Die Nutzerin
     bestätigt oder lehnt dort ab,
   - **immer im Klon-Modus**,
   - nur **erstellt** (`create`), nicht gestartet mit `run`. Es wird also noch
     kein Agent gestartet.

   Den Fortschritt zeigt `sbx` im Terminal. Der Arbeitsordner ist ein privater
   Klon im Container, kein Mount. Das Host-Repository wird nur als
   schreibgeschützte Klon-Quelle unter `/run/sandbox/source` eingebunden; das ist
   akzeptiert (Machbarkeitsprüfung S3).
7. **Ende von `create` abwarten.** Das Plugin wartet im Hintergrund auf den
   Exit-Code von `create`. Nur bei Erfolg geht es weiter.
   - Lehnt die Nutzerin den Plan ab oder schlägt `create` fehl, endet der Ablauf.
     Die Meldung steht im Terminal.
   - Schließt die Nutzerin den Tab während `create`, kann eine halb erstellte
     Sandbox zurückbleiben. Paseo warnt vor dem Schließen eines laufenden
     Terminals. Was übrig bleibt, räumt die Nutzerin selbst auf
     (`sbx rm --force <name>`). Das Plugin enthält dafür **keine eigene Logik**
     (festgelegt 2026-12-02).
8. **Paseo-Daemon in der Sandbox starten.** In der Sandbox startet ein Paseo-Daemon.
   Das Plugin wartet bis zu 120 s, bis er antwortet
   (`sbx exec <name> paseo daemon status --json`). Antwortet er nicht, meldet es
   einen Fehler mit dem Befehl zum Entfernen (`sbx rm --force <name>`) und
   entfernt die Sandbox nicht selbst.
9. **Daemon als Host einbinden.** Das Plugin hinterlegt diesen Daemon automatisch
   per SSH als neuen Paseo-Host (`ssh://<name>.sbx`, Metadaten
   `sbx-sandbox: <name>`) über `hosts.add` aus dem SDK und wartet, bis er online
   ist.
10. **Workspace auf dem Sandbox-Host anlegen.** Über diesen Host legt das Plugin
    einen Workspace für das Repository in der Sandbox an
    (`hosts.client(<id>).workspaces.create`, Quelle `directory`, Metadaten
    `paseo-sbx: { role: "sandbox", sandbox: <name> }`). Der Klon liegt dort unter
    demselben Pfad wie auf dem Mac. `sbx` übernimmt beim Klonen den echten
    `origin`, deshalb zeigt die App den Workspace ohne weiteres Zutun unter
    demselben Projekt wie die übrigen Workspaces, mit Host-Badge. Den Abschluss
    melden Terminal, Benachrichtigung und Sidebar-Zeile. Ein Klick auf die Zeile
    öffnet den Workspace; die Benachrichtigung kann das nicht, weil ihr `open`
    keinen Host kennt (festgelegt 2026-12-06, M14).

Ab diesem Punkt arbeitet man im SBX-Workspace wie in jedem anderen Workspace.

**Fortschritt nach dem Modal (festgelegt 2026-12-03, M13):** beides, Terminal und
Benachrichtigung.

- Nach Exit-Code 0 schreibt das Wrapper-Skript im Terminal „Waiting for the Paseo
  daemon in the sandbox…“ und wartet bis zu 240 s auf das Ergebnis des Plugins.
  Dann gibt es das Ergebnis aus, etwa „… is connected as a Paseo host.“ oder die
  Fehlermeldung mit `sbx rm --force <name>`. Ist der Workspace auf dem
  Sandbox-Host angelegt, schließt sich das Terminal danach von selbst; in jedem
  anderen Fall wartet es auf Enter, damit die Meldung lesbar bleibt (festgelegt
  2026-12-06).
- Zusätzlich schickt das Plugin eine Benachrichtigung bei Erfolg und bei Fehler
  (`server.notifications`). Bei abgelehntem oder fehlgeschlagenem `create` kommt
  keine, denn die Meldung steht schon im Terminal.
- Als dritter Kanal zeigt eine Zeile ganz unten in der Sidebar die Phase des
  Vorgangs: „Checking out <branch>“, „Creating <name>“, „Connecting <name>“,
  dann „<name> ready“ oder „<name> failed“, ohne Vorgang „SBX ready“
  (festgelegt 2026-12-04, M14.5). Ein Klick springt zum Terminal, öffnet den
  fertigen Workspace oder quittiert einen Fehler. Sie zeigt auch abgelehnte und
  fehlgeschlagene `create`-Läufe als `failed`. Nach einem Neustart des Plugins
  fällt sie auf „SBX ready“ zurück. Nach „Continue“ springt die Zeile außerdem
  einmal von selbst zum Terminal, nur im selben Client; erst das wählt den Tab
  aus (festgelegt 2026-12-06).

```
Paseo-App, Dialog „Neuer Workspace“
   │  [In Sandbox erstellen]  (Projekt, Branch)
   ▼
paseo-sbx-Plugin (Mac)
   ├─ 2. Haupt-Checkout des Projekts ermitteln                 Modal
   ├─ 3. git checkout <branch>     ── nicht sauber ──► Abbruch
   ├─ 4. sbxenv.yaml vorhanden?    ── nein ──────────► Abbruch
   ├─ 5. Workspace im Haupt-Checkout suchen, sonst anlegen
   ├─ 6. Terminal-Tab öffnen, in seinen Workspace wechseln, Modal schließen
   │       └─ sbx env create --clone ────────► Plan, Freigabe,     Terminal
   │                                           Fortschritt
   ├─ 7. Exit-Code abwarten        ── ≠ 0 ───────────► Ende (Meldung im Terminal)
   ├─ 8. warten, bis der Paseo-Daemon in der Sandbox antwortet     Hintergrund,
   ├─ 9. Daemon per SSH als Paseo-Host hinterlegen ──► Ergebnis    Terminal und
   │                                                               Benachrichtigung
   └─ 10. Workspace auf diesem Host anlegen ─────────► fertig, Klick
   │                                                    in der Sidebar
   │                                                    öffnet ihn
                 │
                 ▼
        Sandbox (Klon des Haupt-Checkouts)
          └─ Paseo-Daemon ◄── SSH ── Paseo-App
```

### Lebenszyklus, technisch gesehen

Abgeleitet aus dem [Lebenszyklus der Vision](#4-lebenszyklus-der-sandbox), noch
nicht im Detail besprochen:

| Ereignis | Technisch |
|---|---|
| Paseo wird gestartet | Sandbox bei Bedarf starten, danach den Paseo-Daemon darin, sodass der Host wieder erreichbar ist. |
| Workspace wird archiviert | Sandbox mit `sbx env rm` entfernen und den Paseo-Host austragen. Das Archivieren geschieht auf dem Sandbox-Host, das Plugin auf dem Mac muss davon erst erfahren (Machbarkeitsprüfung P3). |

### Was aus dem Ansatz folgt

Beobachtungen zum Wunschablauf, keine Entscheidungen:

- **Ein Kit liegt nahe.** Der Paseo-Daemon und ein SSH-Zugang müssen in jeder
  Sandbox verfügbar sein. Das wäre eine typische Aufgabe für das mitgelieferte
  V3-Kit.
- **Code-Änderungen leben in der Sandbox.** Im Klon-Modus arbeitet der Agent auf
  einer Kopie im Container. Der Haupt-Checkout auf dem Host bleibt unverändert. Commits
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
| W2 | Lokaler Workspace | Workspace direkt im Projektverzeichnis. | Nicht betroffen: bleibt eine eigene Option ohne Sandbox. SBX kommt als eigene Action im Dialog hinzu. |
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
| G4 | Commit, Pull, Push | Änderungen committen, pullen und pushen; Commit-Historie ansehen. | Optional: Push und Pull funktionieren, wenn die sbx-env ein Secret für das Git-Remote konfiguriert. |
| G5 | Pull Requests | PR/MR-Status und Checks sehen, mergen, lokal mergen, Basis-Branch einmergen. | Nicht-Ziel |
| G6 | Änderungen zurückspielen | Per Button die Änderungen aus einer Sandbox auf den Branch des Workspaces bringen, wahlweise mit unveränderten oder neu signierten Commits. Eigenes Feature des Plugins, kein Paseo-Feature. | Pflicht. Details in den [offenen Fragen](#offene-fragen). |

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
| T2 | Workspace-Skripte | Konfigurierte Skripte (z. B. Dev-Server) starten und stoppen, inkl. Port-Zuweisung. | Pflicht; Skripte mit dauerhaftem Port optional (Nice-to-have) |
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
- Jede Sandbox ist eine eigene MicroVM mit eigenem Docker-Daemon. Der
  Ressourcenbedarf mehrerer paralleler SBX-Workspaces ist nicht gemessen und wird
  als Risiko akzeptiert (Machbarkeitsprüfung S10).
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
- Was passiert beim Archivieren mit Commits in der Sandbox, die weder gepusht noch
  über `sandbox-<name>` geholt wurden? `sbx rm` löscht sie nach einer Warnung.
  Geholte Branches bleiben unter `refs/sandboxes/<name>/*` im Host-Repo erhalten
  (Machbarkeitsprüfung S2, Spike 1).
- Was genau tut der Button „Änderungen zurückspielen“ (G6)? Fest steht nur:
  - Er sitzt oben rechts neben „Pull“, dort, wo auch „Merge locally“ und
    ähnliche Aktionen erscheinen.
  - Er erscheint im SBX-Workspace selbst und in allen Workspaces auf dem Host
    (lokal und Worktree), sobald es mindestens eine Sandbox gibt.
  - Er bringt „die Änderungen aus der Sandbox auf den Branch des Workspaces“.
  - Es gibt mindestens zwei Modi: Commits unverändert übernehmen, oder Commits
    dabei neu signieren.

  Offen und vor der Umsetzung auszuarbeiten, unter anderem:
  - Welcher Branch ist das Ziel? Im SBX-Workspace vermutlich der gleichnamige
    Branch auf dem Host, in einem Host-Workspace dessen ausgecheckter Branch.
  - Wie wird im Host-Workspace die Sandbox gewählt, wenn es mehrere gibt?
  - Was heißt „übernehmen“: nur Fast-Forward, Merge, Rebase oder Cherry-Pick?
    Was passiert bei Divergenz oder Konflikten?
  - Wie wird neu signiert (z. B. `git rebase --exec 'git commit --amend
    --no-edit -S'` oder `git cherry-pick -S`), und mit welchem Schlüssel?
    Ändern sich dabei Autor oder Committer?
  - Umgang mit uncommitteten Änderungen auf dem Host und in der Sandbox, mit
    einem Ziel-Branch, der in einem anderen Worktree ausgecheckt ist, und mit
    einer gestoppten Sandbox (kein Remote `sandbox-<name>`, siehe
    Machbarkeitsprüfung S2).
  - Muss die Sandbox danach auf den neuen Stand gebracht werden, wenn die
    Commits neu signiert wurden und sich ihre Hashes ändern?
