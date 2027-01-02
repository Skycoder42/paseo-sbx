# paseo-sbx – Meilensteine

> Schneidet die Umsetzung von [DESIGN.md](DESIGN.md) in kleine, prüfbare Schritte.
> Grundlage sind die Ergebnisse der [Machbarkeitsprüfung](FEASIBILITY.md).

Stand: 2026-12-22

## Regeln für jeden Meilenstein

1. **Abgeschlossen.** Jeder Meilenstein endet mit einem Inkrement, das sich für sich
   allein ausprobieren lässt. Es baut nur auf früheren Meilensteinen auf, nie auf
   späteren.
2. **Minimal.** Ein Meilenstein enthält nur, was für sein Inkrement nötig ist.
   Alles andere steht unter **Nicht enthalten** und kommt später.
3. **Prüfbar.** Die **Abnahme** besteht aus konkreten Prüfschritten mit erwartetem
   Ergebnis. Ein Meilenstein ist fertig, wenn alle Schritte bestanden sind.
   Was sich automatisieren lässt, wird automatisiert (Unit-Tests, Testskript unter
   `test/` oder CI). Der Rest wird als Checkliste von Hand geprüft.
4. **Risiko zuerst.** Die Reihenfolge folgt dem Blocker-Potenzial aus der
   Machbarkeitsprüfung. Was ein Ziel aus dem Design gefährden kann, kommt früh.

Schlägt eine Abnahme fehl, weil eine Annahme aus der Machbarkeitsprüfung nicht
hält, wird das dort nachgetragen, und der Meilenstein wird neu geschnitten.

## Gemeinsame Testumgebung

Alle Abnahmen nutzen dieselbe Umgebung, damit Ergebnisse vergleichbar bleiben.

| Baustein | Festlegung |
|---|---|
| Versionen | Die im Kit gepinnte Paseo-Version (zu Beginn 0.17.4, ab M4 0.18.1), App und Mac-Daemon auf derselben Version. `sbx` v0.54.1 bzw. die in `tool/sbx/install-sbx.sh` gepinnte Version. Abweichungen werden in der Abnahme notiert. |
| Mac-Daemon | `"pluginsEnabled": true` in `~/.paseo/config.json` (P8), `sbx setup ssh` eingerichtet (K1). |
| Test-Repo | Ein kleines Wegwerf-Repository, das in M1 entsteht. `origin` zeigt auf eine echte GitHub-URL, damit die Projektgruppierung (H2) prüfbar ist. Im Root liegt eine `sbxenv.yaml`, die das Kit aus M1 einbindet, als lokalen Pfad oder ab M2 aus der Registry. Agent `shell`, sofern ein Meilenstein nichts anderes sagt. |
| Aufräumen | Nach jeder Abnahme: Test-Sandboxes mit `sbx rm --force` entfernen, Test-Hosts mit `paseo host rm` austragen. |

## Übersicht

| # | Meilenstein | Inkrement in einem Satz | Klärt |
|---|---|---|---|
| **Phase A – Kit und Infrastruktur (ohne Plugin)** ||||
| M1 ✅ | Basis-Kit mit Paseo-Daemon | Eine aus der sbx-env erstellte Sandbox lässt sich von Hand als Paseo-Host einbinden. | H4, K1, S5, S6, S7 |
| M2 ✅ | CI für das Kit | Kit-Änderungen werden in GitHub Actions validiert; auf `main` wird das Kit signiert und veröffentlicht. | S11, S12 |
| M3 ✅ | Dependency-Updates | Renovate hält Paseo-Version, Images und Werkzeuge des Kits per PR aktuell. | H5, S11 |
| **Phase B – Plugin-Grundlagen** ||||
| M4 ✅ | Technisches Grundgerüst | Ein „Hello World“-Plugin lässt sich aus dem Repo installieren und läuft im Mac-Daemon. | P4, P8 |
| M5 ✅ | Dev-Tooling | Skripte installieren, laden und entfernen das Plugin; eine Änderung ist ohne Daemon-Neustart sichtbar. | – |
| M6 ✅ | Linting, Formatting, Testing | Ein Befehl prüft Typen, Lint, Format und Tests; jeder Verstoß macht ihn rot. | – |
| M7 ✅ | CI für das Plugin | GitHub Actions validieren, testen und paketieren das Plugin; das Paket lässt sich installieren. | – |
| M8 ✅ | Renovate für das Plugin | npm-Abhängigkeiten werden per PR aktuell gehalten; Paseo-Versionen von Kit und Plugin ziehen gemeinsam nach. | H5 |
| **Phase C – SBX-Workspace anlegen** ||||
| M9 ✅ | Durchstich im Dialog | Die Action „In Sandbox erstellen“ erscheint im Dialog und öffnet ein Modal mit den Dialogwerten. | P1, P4 |
| M10 ✅ | Vorprüfung | Das Modal zeigt „bereit“ oder einen konkreten Abbruchgrund, ohne etwas zu verändern. | S2 |
| M11 ✅ | Plan und Freigabe | Das Modal zeigt den Plan von `sbx env plan`; nach „Abbrechen“ bleibt der Ziel-Branch ausgecheckt, die Sandbox bleibt unberührt. | P5, S4 |
| M11.5 ✅ | Rückbau Plan im Modal | Plan-Anzeige und `create` im Modal (M11, erster Entwurf von M12) sind entfernt; nach „Weiter“ endet der Ablauf mit dem Auschecken. | P5, S4 |
| M12 ✅ | Sandbox im Terminal erstellen | Nach „Weiter“ gibt die Nutzerin den Plan in einem Terminal-Tab frei; danach existiert eine Sandbox mit dem Ziel-Branch. | P2, P5, S4, S7 |
| M13 ✅ | Host einbinden | Der Daemon der neuen Sandbox erscheint automatisch als Host in der App. | P6, H1 |
| M14 ✅ | Workspace anlegen | Der SBX-Workspace erscheint unter dem richtigen Projekt und ist benutzbar. **Erster nutzbarer Stand.** | P2, H2 |
| M14.5 ✅ | Status in der Sidebar | Eine Zeile unten in der Sidebar zeigt jederzeit, was das Plugin gerade tut, und führt per Klick zum passenden Ort. | – |
| **Phase D – Lebenszyklus** ||||
| M15 ✅ | Neustart | Nach einem Neustart von Mac oder Paseo ist der SBX-Workspace ohne Handgriff wieder nutzbar. | S6, H3 |
| M16 ✅ | Archivieren erkennen | Das Plugin auf dem Mac bemerkt, dass ein SBX-Workspace archiviert wurde, und protokolliert es. | P3 |
| M17 ✅ | Sandbox entfernen | Beim Archivieren werden Commits gesichert, Sandbox und Host entfernt. | P3, S7, H3 |
| M18 ✅ | Verwaiste Hosts aufräumen | Hosts, deren Sandbox nicht mehr existiert, verschwinden automatisch. | H3 |
| **Phase E – Pflicht-Features** ||||
| M19 ✅ | In VS Code öffnen | Eine Aktion öffnet den SBX-Workspace in VS Code. | K2 |
| M20 | Versionsabgleich | Passt die Paseo-Version des Kits nicht, bricht das Anlegen mit klarer Meldung ab. | H5 |
| M21 | Workspace-Setup | Setup-Befehle laufen nach dem Anlegen in der Sandbox. | W4 |
| M22 | Einstellungen übernehmen | Festgelegte Paseo-Einstellungen gelten auch im SBX-Workspace. | H7 |
| M22.5 | Änderungen zurückspielen | Ein Button neben „Pull“ bringt die Commits einer Sandbox auf den Branch des Workspaces, unverändert oder neu signiert. | G6 |
| M23 | Abnahme der Pflicht-Features | Alle Pflicht-Features aus dem Design sind geprüft; Lücken sind als neue Meilensteine erfasst. | X2, X5 |

Nach **M3** gibt es ein gepflegtes, veröffentlichtes Kit, das sich von Hand nutzen
lässt. Nach **M8** steht die Entwicklungsumgebung des Plugins mit CI und
Dependency-Updates, aber noch ohne Funktion. Nach **M14** lässt sich ein SBX-Workspace anlegen und benutzen, aufräumen
muss man noch von Hand. Nach **M18** ist der Lebenszyklus aus Ziel 4 vollständig.
Nach **M23** sind die Ziele aus dem Design erfüllt.

---

## Phase A – Kit und Infrastruktur (ohne Plugin)

Aufbau und Werkzeuge folgen dem Vorbild
[Skycoder42/dart_test_tools](https://github.com/Skycoder42/dart_test_tools):
Kit unter `sbx-kit/src/<kit>.yaml`, Tests unter `sbx-kit/test/`, Hilfsskripte unter
`tool/sbx/`, Workflow `sbx-kits.yml` (im Vorbild zusätzlich `sbx-kits-validate.yml`).

### M1 – Basis-Kit mit Paseo-Daemon ✅

**Ziel:** Belegen, dass die Kernidee mit den aktuellen Versionen und einer Sandbox
pro Workspace trägt, bevor Plugin-Code oder Infrastruktur entsteht.

**Inkrement:**

- Ein V3-Mixin-Kit unter `sbx-kit/src/` (`paseo.yaml`, `paseo.dockerfile`,
  `README.md`), abgeleitet vom Paseo-Kit des Spikes:
  - installiert den Paseo-Daemon in der Version 0.17.4,
  - startet ihn bei jedem Boot im Hintergrund (`long-running@1`),
  - verzichtet auf `volume@1` (S7).
- Alle Versionen sind so gepinnt, dass Renovate sie später lesen kann (M3):
  - BuildKit-Frontend per Digest (`# syntax=docker/sandbox-kit:3@sha256:…`),
  - Basis-Images per Digest (`ARG …=node:…@sha256:…`),
  - Paseo-Version als Default eines Kit-Arguments.
- Das Test-Repo mit einer `sbxenv.yaml`, die das Kit per
  lokalem Pfad einbindet.
- Eine kurze Anleitung in `sbx-kit/src/README.md`, wie man die Sandbox von Hand
  erstellt und als Host einbindet.

**Abnahme:**

1. `sbx env create --clone --force --name m1-test` im Test-Repo läuft durch.
2. `sbx exec m1-test paseo --version` meldet 0.17.4.
3. `ssh m1-test.sbx true` gelingt ohne Rückfrage.
4. `paseo host add ssh://m1-test.sbx` → der Host erscheint in der App als online.
5. In der App lässt sich auf diesem Host ein Workspace für den Klon anlegen, ein
   Terminal öffnen und `git status` ausführen.
6. `sbx stop m1-test`, danach `ssh m1-test.sbx true` → die Sandbox startet, der
   Host ist nach kurzer Zeit wieder online (S6).
7. `sbx rm --force m1-test` hinterlässt kein Kit-Volume (`sbx` zeigt keins mehr an).

**Nicht enthalten:** CI, Veröffentlichung, Renovate, Plugin, automatische
Host-Registrierung, Umstellen von `origin`, Agent-Credentials.

### M2 – CI für das Kit ✅

**Status:** erledigt am 2026-11-27.

**Ziel:** Jede Änderung am Kit wird automatisch geprüft, und Nutzerinnen beziehen
ein signiertes, nachvollziehbar gebautes Kit aus einer Registry statt aus einem
lokalen Pfad.

**Inkrement:**

- Hilfsskripte unter `tool/sbx/`, wie im Vorbild:
  - `kit-version.sh`: Version des Kits, auch wenn sie auf ein Kit-Argument
    verweist,
  - `install-kit-tck.sh`: `kit-tck` mit gepinntem Tag und geprüfter Checksumme,
  - `install-sbx.sh`: `sbx` in gepinnter Version aus Docker's apt-Repository.

  Die Versionen stehen in diesen Skripten und nicht in den Workflows, damit
  Renovate sie mit dem `GITHUB_TOKEN` ändern darf (M3).
- `.github/workflows/sbx-kits.yml`:
  - startet per Pfadfilter nur bei Änderungen am Kit oder am Workflow,
  - auf Branches: baut das Kit für `linux/amd64` und `linux/arm64` als
    OCI-Layout mit Provenance und SBOM, prüft es mit `kit-tck validate` und
    führt die Kit-Tests aus,
  - auf `main`: baut und pusht das Kit nur per Digest, validiert es, signiert es
    mit `sbx kit sign`, erzeugt eine Build-Provenance-Attestierung, verifiziert
    Signatur und Attestierung und setzt erst danach die Tags `<version>`,
    `<version>-<sha>` und `latest`. Abschließend wird geprüft, dass jeder Tag auf
    genau den geprüften Digest zeigt.
- Registry ist Docker Hub (`docker.io/skycoder42/sbx-kit-paseo`), Zugangsdaten im
  GitHub-Environment `docker-hub`. Docker Hub liegt in der Default-Liste von
  `kit.allowedSources` (S12).
- Alle Actions sind per Commit-SHA gepinnt, Workflow-Berechtigungen sind minimal
  (`permissions: {}` als Default).
- Das Test-Repo bekommt eine Variante der `sbxenv.yaml`, die das veröffentlichte
  Kit einbindet.

**Abnahme:**

1. PR mit einer Änderung am Kit → die Validierung läuft für beide Plattformen und
   ist grün.
2. PR ohne Kit-Änderung → der Workflow startet nicht.
3. PR mit absichtlich ungültigem Kit (z. B. Pflichtfeld entfernt) → die
   Validierung ist rot.
4. Merge nach `main` → die Veröffentlichung ist grün. `sbx kit inspect
   docker.io/skycoder42/sbx-kit-paseo:<version>` zeigt das Kit, und alle drei Tags
   zeigen auf denselben Digest.
5. Lokal gelingen `sbx kit verify … --certificate-identity …
   --certificate-oidc-issuer …` und `gh attestation verify oci://… --bundle-from-oci
   …` für den veröffentlichten Digest.
6. Mit der Registry-Variante der `sbxenv.yaml` bestehen die Schritte 1–4 aus der
   Abnahme von M1 erneut (auf dem Mac also mit dem `arm64`-Build).

**Nicht enthalten:** Renovate, CI für das Plugin (kommt mit M7), Release-Prozess
für das Plugin.

### M3 – Dependency-Updates ✅

**Ziel:** Kit und Werkzeuge bleiben ohne Handarbeit aktuell. Insbesondere folgt die
Paseo-Version im Kit den Paseo-Releases, damit App und Sandbox-Daemon nicht
auseinanderlaufen (H5).

**Inkrement:**

- `renovate.json` mit Custom-Managern (`regex`) für:
  - die Paseo-Version im Kit (npm-Datasource, Paket `@getpaseo/cli`),
  - digest-gepinnte BuildKit-Frontends und Basis-Images in `sbx/*/*.yaml` und
    `sbx/*/*.dockerfile`,
  - `kit-tck` in `install-kit-tck.sh` (Tag und Checksumme zusammen,
    `github-release-attachments`),
  - `sbx` in `install-sbx.sh` (GitHub-Releases von `docker/sbx-releases`, damit
    die Abfrage nicht an der Ubuntu-Version des Runners hängt).
- Regeln, angelehnt an das Vorbild:
  - alle Updates unter `sbx/**` in einer eigenen PR-Gruppe, sodass genau diese PRs
    die Kit-Validierung auslösen,
  - `minimumReleaseAge` (z. B. 3 Tage) als Default für alles außer Paseo:
    Paseo veröffentlicht oft, und App und Mac-Daemon aktualisieren sich sofort
    (H5),
  - neue Versionen der Frontends (`docker/sandbox-kit`, `docker/dockerfile`) nur
    nach Freigabe im Dependency Dashboard, weil sie eine Migration brauchen
    können.
- Dependency Dashboard ist aktiv.
- Renovate läuft als eigener GitHub-Actions-Workflow mit dem `GITHUB_TOKEN`
  (`.github/workflows/renovate.yml`), aufgebaut wie `renovate.yml` im Vorbild,
  aber eigenständig: keine Workflows und keine Presets aus dart_test_tools.
  - Renovate ist als npm-Paket mit Lockfile im Repo gepinnt (z. B. unter
    `tool/renovate/`) und wird selbst von Renovate aktualisiert, mit
    `minimumReleaseAge`.
  - Der Workflow läuft zeitgesteuert, per `workflow_dispatch` und bei
    Änderungen am Dependency Dashboard. Er nutzt den Repository-Cache von
    Renovate.
  - Die gesamte Konfiguration steht in `renovate.json`. Es wird kein Preset
    erweitert.
- Weil der `GITHUB_TOKEN` keine Workflow-Dateien ändern darf, hält Dependabot die
  GitHub Actions aktuell (`.github/dependabot.yml`, wöchentlich), wie im Vorbild.
- Die CI prüft `renovate.json` mit `renovate-config-validator`.
- Renovate-PRs werden automatisch gemergt, sobald die Kit-Validierung grün ist
  (`renovate-finish.yml` aus dem Vorbild als Job in `sbx-kits.yml`). Weil ein
  Merge mit dem `GITHUB_TOKEN` keinen `push` auslöst, startet der Job danach
  `sbx-kits.yml` per `workflow_dispatch` auf `main`. Ist die Validierung rot,
  bekommt der Owner einen Kommentar im PR. Die Gruppen sind disjunkt bezüglich
  der ausgelösten Workflows (siehe Rahmenbedingungen im Design). PRs, die keinen
  Workflow mit Merge-Job auslösen (z. B. Renovate selbst), werden von Hand
  gemergt.
  Seit M8 übernimmt das `pr.yml` für alle Gruppen.

**Abnahme:**

1. `renovate-config-validator` ist lokal und in der CI grün.
2. Nach dem ersten Lauf listet das Dependency Dashboard: Paseo, BuildKit-Frontend,
   Basis-Image(s), `kit-tck` und `sbx`.
3. Ein bewusst veralteter Pin (z. B. `kit-tck` eine Version zurück) → Renovate
   öffnet einen PR in der Gruppe der Kits, die Kit-Validierung läuft darauf und
   ist grün.
4. Eine veraltete Action → Dependabot öffnet einen PR.
5. Ein Renovate-PR mit einer neuen Paseo-Version wird nach grüner
   Kit-Validierung automatisch gemergt → die Veröffentlichung aus M2 erzeugt
   eine neue Kit-Version, und
   `sbx exec <name> paseo --version` meldet in einer neuen Sandbox die neue
   Version.

**Nicht enthalten:** npm-Abhängigkeiten des Plugins und gemeinsames Anheben mit
der Paseo-Version des Plugins (beides M8).

---

## Phase B – Plugin-Grundlagen

Diese Phase baut die Entwicklungsumgebung des Plugins auf, bevor es fachliche
Logik bekommt. Ausgangspunkt ist das Gerüst von `paseo plugin init`: npm als
Paketverwaltung, TypeScript-Quellen ohne eigenen Build-Schritt (Paseo lädt sie
direkt), `@getpaseo/plugin` exakt auf die Paseo-Version gepinnt.

### M4 – Technisches Grundgerüst ✅

**Ziel:** Ein Plugin, das sich aus dem Repo installieren lässt und im Mac-Daemon
läuft, mit Client- und Server-Teil, aber noch ohne fachliche Funktion.

**Inkrement:**

- Plugin unter `plugin/`, erzeugt mit `paseo plugin init plugin --id paseo-sbx`
  und auf das Nötige reduziert:
  - Manifest `paseo-plugin.json` mit ID, Anzeigename und `requirements.paseo`,
  - `package.json` mit `package-lock.json`, festgelegter Node-Version (passend zur
    Node-Version, mit der Paseo Plugins ausführt, P4) und `files`-Liste,
  - `@getpaseo/plugin` exakt auf die Paseo-Version des Kits gepinnt,
  - TypeScript im strikten Modus mit getrennten Konfigurationen für Client und
    Server, `npm run typecheck`.
- Ein „Hello World“: ein Eintrag im Command Center öffnet einen Plugin-Screen.
  Der Screen ruft einen RPC im Server-Teil auf und zeigt dessen Antwort an, etwa
  „Hallo von paseo-sbx“ mit der Node-Version des Plugin-Prozesses. Damit ist der
  Weg Client → Server → Client einmal durchlaufen.
- Kurze Anleitung in `plugin/README.md`: Voraussetzungen (`pluginsEnabled`, P8),
  Installation per `paseo plugin install ./plugin`.

**Abnahme:**

1. In einem frischen Klon laufen `npm ci` und `npm run typecheck` in `plugin/`
   ohne Fehler.
2. `paseo plugin install ./plugin` → `paseo plugin ls` zeigt `paseo-sbx` als
   aktiv.
3. In der App erscheint der „Hello World“-Beitrag; ein Klick zeigt die Antwort
   des Server-Teils.
4. `paseo plugin logs paseo-sbx` zeigt den Start des Server-Teils ohne Fehler.
5. `paseo plugin remove paseo-sbx` entfernt das Plugin, der Beitrag verschwindet
   aus der App.

**Nicht enthalten:** Dev-Skripte, Linting, Tests, CI, Renovate, jede
sbx-Funktion.

### M5 – Dev-Tooling und Hilfsskripte ✅

**Ziel:** Der Entwicklungszyklus „ändern, laden, ausprobieren“ geht mit je einem
Befehl und ohne Neustart von Daemon oder App.

**Inkrement:** npm-Skripte in `plugin/`, umgesetzt als Shell-Skripte unter
`plugin/scripts/`:

- `dev:install`: prüft die Typen und installiert das Plugin aus dem Arbeitsstand
  in den lokalen Daemon. Ist es von dort schon installiert, lädt es neu.
- `dev:reload`: prüft die Typen und lädt das Plugin neu
  (`paseo plugin reload`). Bei einem Typfehler wird nicht geladen.
- `dev:uninstall`: entfernt das Plugin, sofern es installiert ist.

Alle drei lassen sich wiederholen und sind in `plugin/README.md` beschrieben.

**Abnahme:**

1. `dev:install` zweimal hintereinander → beide Male kein Fehler, das Plugin
   läuft.
2. Den Text des „Hello World“ im Server-Teil ändern → nach `dev:reload` ist die
   Änderung in der App sichtbar, ohne den Daemon neu zu starten.
3. Dasselbe mit einer Änderung im Client-Teil. Ob die App dafür neu laden muss,
   ist festgehalten.
4. Ein Typfehler → `dev:reload` bricht vor dem Reload ab, das Plugin läuft
   unverändert weiter.
5. `dev:uninstall` zweimal → beide Male kein Fehler, das Plugin ist entfernt.

**Nicht enthalten:** Linting, Tests, CI. Ebenso ein Watch-Modus, Log-Hilfen,
eine Prüfung der Voraussetzungen, ein Test-Repo und Aufräum-Skripte für
Sandboxes und Hosts. Wird eines davon gebraucht, bekommt es einen eigenen
Meilenstein.

### M6 – Linting, Formatting, Testing ✅

**Ziel:** Codequalität wird mit einem einzigen Befehl lokal geprüft, bevor CI
dazukommt.

**Inkrement:**

- Linting mit oxlint (Regeln für TypeScript und React Hooks), Formatierung mit
  oxfmt, wie Paseo selbst. TypeScript bleibt im strikten Modus.
- Unit-Tests mit Vitest für Server-Teil und gemeinsamen Code, mit
  Abdeckungsbericht. Die Tests liegen in `__tests__`-Ordnern und gehören nicht
  zum Paket. Der RPC des „Hello World“ bekommt einen ersten Test.
- npm-Skripte `lint`, `format`, `format:check`, `test` und `check`. `check`
  bündelt Typprüfung, Lint, Formatprüfung und Tests.

**Abnahme:**

1. `npm run check` ist auf dem aktuellen Stand grün.
2. Je ein absichtlich eingebauter Fehler macht `check` rot, mit verständlicher
   Meldung: Typfehler, Lint-Verstoß, falsche Formatierung, fehlschlagender Test.
3. `npm run format` behebt die falsche Formatierung aus 2, danach ist `check`
   wieder grün.
4. Der Abdeckungsbericht wird erzeugt und weist den Test des „Hello World“ aus.

**Nicht enthalten:** CI, Git-Hooks (z. B. pre-commit), Tests für den Client-Teil.
Ob und wie der Client-Teil getestet wird, wird entschieden, sobald er Logik
bekommt. Shell-Skripte unter `tool/` und `plugin/scripts/` werden nicht geprüft,
sie sind selbst Entwicklungswerkzeuge.

### M7 – CI für das Plugin ✅

**Ziel:** Jede Änderung am Plugin wird in GitHub Actions geprüft und als
installierbares Paket gebaut. Es gibt keinen Release-Ablauf.

**Inkrement:**

- Ein Workflow (z. B. `.github/workflows/plugin.yml`) auf Branches und PRs, nur bei
  Änderungen am Plugin oder an seinen Werkzeugen:
  - **Validieren und Testen:** `npm ci` und die Prüfungen aus M6, je als
    eigener Step.
  - **Paketieren:** `npm pack` erzeugt `paseo-sbx-<version>.tgz`, das als
    Workflow-Artefakt hochgeladen wird.
  - **Installationstest:** In der CI wird ein headless Paseo-Daemon in der
    gepinnten Version gestartet (H4), das entpackte Paket mit
    `paseo plugin install` installiert und geprüft, dass `paseo plugin ls` es als
    aktiv zeigt. Die Logs des Plugins werden ausgegeben. Erst danach wird das
    Paket hochgeladen. Derselbe Test läuft lokal als `npm run test:install`.
- `actionlint` prüft in einem eigenen Workflow alle Workflows, auch die des Kits
  aus M2.
- Wie in M2: Actions per Commit-SHA gepinnt, minimale Berechtigungen, Versionen
  von Werkzeugen außerhalb der Workflow-Dateien, damit Renovate sie ändern darf.

**Abnahme:**

1. PR mit einer Änderung am Plugin → der Workflow ist grün, das Artefakt lässt sich
   herunterladen.
2. Das heruntergeladene Artefakt lässt sich lokal entpacken und mit
   `paseo plugin install` installieren; der „Hello World“ funktioniert.
3. PR mit fehlschlagendem Test → der Workflow ist rot, es wird kein Artefakt
   erzeugt.
4. Ein Paket, dem eine benötigte Datei fehlt (z. B. aus `files` entfernt) → der
   Installationstest ist rot.
5. Ein Workflow mit Syntaxfehler → `actionlint` ist rot.
6. PR, der nur das Kit ändert → der Plugin-Workflow läuft nicht. Seit M8 gilt
   das nur noch für `push` auf `main`, PRs laufen über `pr.yml`.

**Nicht enthalten:** Release, Versionierung, Veröffentlichung des Pakets,
Branch-Schutzregeln.

### M8 – Renovate für das Plugin ✅

**Ziel:** Die Abhängigkeiten des Plugins bleiben aktuell, und die Paseo-Version
bewegt sich in Kit und Plugin immer gemeinsam (H5).

**Inkrement:**

- Erweiterung der `renovate.json` aus M3 um diese Gruppen:
  - `paseo`: Paseo-Version im Kit, `@getpaseo/plugin`, `requirements.paseo` im
    Manifest (Custom-Manager `regex`) und die Peer-Abhängigkeiten, die Paseo zur
    Laufzeit stellt (`react`, `react-native`, `@types/react`, `zod`,
    `@tanstack/react-query`). Die Peer-Abhängigkeiten bewegen sich nur innerhalb
    der Peer-Bereiche von `@getpaseo/plugin`, größere Sprünge von Hand.
  - `sbx`: wie in M3, auch Node-Minors des Basis-Images.
  - `plugin`: alle übrigen Abhängigkeiten des Plugins, auch Node-Minors.
  - `workflows`: `actionlint` (Custom-Manager) und Renovate selbst.
  - `node`: Node-Majors in Kit und Plugin, nur nach Freigabe im Dependency
    Dashboard.
  - Lockfile-Pflege für alle Lockfiles in einer PR.
- `minimumReleaseAge` wie in M3, außer für die Paseo-Pakete.
- Ein neuer Workflow `pr.yml` ist der einzige Einstieg für PRs. Er ruft die CI
  von Kit, Plugin und Workflows (`workflow_call`) passend zum Renovate-Branch
  auf, alle anderen PRs prüfen alle drei. Er mergt Renovate-PRs, sobald alle
  aufgerufenen Prüfungen grün sind, und startet sie danach auf `main`. Ein
  unbekannter `renovate/*`-Branch lässt ihn scheitern.
- Die drei Workflows verlieren ihren PR-Trigger und den Merge-Job.
  `workflows.yml` prüft zusätzlich `renovate.json`.

**Abnahme:**

1. `renovate-config-validator` und `actionlint` sind grün.
2. Das Dependency Dashboard listet die Gruppen, darunter die npm-Abhängigkeiten
   des Plugins und `actionlint`.
3. Eine bewusst veraltete Dev-Abhängigkeit (z. B. oxlint eine Minor-Version
   zurück) → PR auf `renovate/plugin`, nur die Plugin-CI läuft, die PR wird
   gemergt.
4. Kit und Plugin bewusst eine Paseo-Version zurücksetzen → **eine** PR, die
   Paseo-Version im Kit, `@getpaseo/plugin` und `requirements.paseo` gemeinsam
   anhebt. Darauf laufen die Kit-Validierung (M2) und die Plugin-CI (M7), danach
   wird sie gemergt.
5. Ein roter Test auf einer Renovate-PR → die PR bleibt offen, der Owner bekommt
   einen Kommentar.
6. Eigene PRs und Dependabot-PRs → alle drei Prüfungen laufen, kein
   automatischer Merge.
7. Ein Renovate-Branch ohne Eintrag in `pr.yml` → `pr.yml` ist rot.

**Nicht enthalten:** automatische Anpassung der Peer-Abhängigkeiten an die
Versionen der App, Branch-Schutzregeln, automatischer Merge von
Dependabot-PRs.

---

## Phase C – SBX-Workspace anlegen

Jeder Meilenstein dieser Phase verlängert den Ablauf aus dem Design
([Schritte 1–10](DESIGN.md#ablauf-beim-anlegen-eines-sbx-workspaces)) um ein Stück.
Bis zum Auschecken zeigt das Modal, wie weit der Ablauf gekommen ist. Ab M12
übernimmt ein Terminal-Tab im Haupt-Checkout, danach läuft der Ablauf im
Hintergrund weiter (M13, M14).

**Umplanung (2026-12-02):** Ursprünglich sollte das Modal den Plan von
`sbx env plan` zeigen und nach der Bestätigung `sbx env create --force` mit
Fortschritt ausführen (M11, erster Entwurf von M12). Der Server-Teil dieses
ersten M12-Entwurfs ist schon umgesetzt (Commit `1035016`), der Meilenstein war
aber nicht abgehakt. Nach dem Terminal-Spike (FEASIBILITY P5) läuft die Freigabe
stattdessen interaktiv in einem Terminal. M11 bleibt als erledigter Meilenstein
unverändert stehen. M11.5 baut zurück, was M11 und der erste M12-Entwurf für den
Plan im Modal gebaut haben; M12 ist neu geschnitten.

### M9 – Durchstich im Dialog ✅

**Ziel:** Das Plugin ist an der richtigen Stelle in der App sichtbar und kann auf
dem Mac Befehle ausführen.

**Inkrement:**

- Action „In Sandbox erstellen“ im Dialog „Neuer Workspace“ (`addNewWorkspaceItem`).
- Ein Modal, das Host, Projekt, `rootPath`, `baseRef` und Branch aus dem Dialog
  anzeigt.
- Ein RPC im Server-Teil, der `sbx version` und `git --version` auf dem Mac
  ausführt; das Modal zeigt das Ergebnis.
- Der „Hello World“-Beitrag aus M4 entfällt.

**Abnahme:**

1. Im Dialog „Neuer Workspace“ erscheint die Action. Der normale Button
   „Erstellen“ funktioniert unverändert.
2. Ein Klick öffnet das Modal mit den Werten aus dem Dialog. Nach einem Wechsel von
   Projekt oder Branch im Dialog zeigt das Modal die neuen Werte.
3. Das Modal zeigt die Versionen von `sbx` und `git`. Fehlt `sbx` im `PATH`, zeigt
   es eine verständliche Meldung statt eines Absturzes.
4. Der neue RPC hat Unit-Tests; `npm run check` und die CI sind grün.

**Nicht enthalten:** jede Prüfung oder Änderung am Repository.

### M10 – Vorprüfung ✅

**Ziel:** Alle Abbruchgründe erkennen, bevor irgendetwas verändert wird.

**Inkrement:** Das Modal führt eine reine Leseprüfung aus und zeigt „bereit“ oder
den ersten Abbruchgrund im Klartext:

- Der Haupt-Checkout des Projekts wird gefunden (kein Worktree).
- Der Haupt-Checkout ist sauber (`git status --porcelain` leer, S2).
- Der Ziel-Branch ist nicht in einem anderen Worktree ausgecheckt.
- Im Ziel-Stand (bestehender Branch bzw. `baseRef` bei neuem Branch) liegt eine
  `sbxenv.yaml` im Root.
- Nachtrag: Bindet weder diese `sbxenv.yaml` noch `~/.sbxenv.yaml` das Paseo-Kit
  (`docker.io/skycoder42/sbx-kit-paseo`) ein, zeigt das Modal „bereit“ mit einer
  Warnung. Das ist kein Abbruch, weil das Kit auch aus einem lokalen Pfad oder einem
  Fork kommen kann, den die Prüfung nicht erkennt.

**Abnahme:**

1. Unit-Tests gegen temporäre Git-Repos decken jeden Abbruchgrund und den Fall
   „bereit“ ab.
2. Von Hand im Test-Repo, jeweils mit erwarteter Meldung im Modal:
   - sauberer Checkout, bestehender Branch → „bereit“,
   - sauberer Checkout, neuer Branch → „bereit“,
   - eine geänderte Datei → Abbruch „uncommittete Änderungen“,
   - Branch in einem Worktree ausgecheckt → Abbruch mit Pfad des Worktrees,
   - Branch ohne `sbxenv.yaml` → Abbruch „keine sbxenv.yaml“,
   - `sbxenv.yaml` ohne Paseo-Kit → „bereit“ mit Warnung „Paseo kit fehlt“.
3. Nach jedem Fall sind `git status`, aktueller Branch und `git worktree list`
   unverändert.

**Nicht enthalten:** Auschecken, `sbx`-Aufrufe.

### M11 – Plan und Freigabe ✅

**Ziel:** Die Nutzerin sieht vor jeder Änderung an der Sandbox, was die sbx-env
auf dem Mac ausführen würde.

**Inkrement:**

- Die Vorprüfung warnt, wenn ein Workspace der App im Haupt-Checkout arbeitet:
  Er wird durch das Auschecken verändert.
- Ein grauer Hinweis über „Weiter“ sagt, dass das Plugin den Haupt-Checkout auf
  den Ziel-Branch umstellt und nicht zurückwechselt.
- Nach „Weiter“ checkt das Plugin den Ziel-Branch im Haupt-Checkout aus bzw.
  legt ihn an und spult ihn bei Bedarf vor (M10).
- Es ruft `sbx env plan --clone --name <name>` auf und zeigt die Ausgabe im Modal.
- Buttons „Bestätigen“ (in diesem Meilenstein noch ohne Wirkung) und „Abbrechen“.
- Kein Rückweg: Nach dem Auschecken bleibt der Haupt-Checkout, wie er ist, auch
  bei „Abbrechen“, bei einem Fehler und beim Schließen des Modals (festgelegt
  2026-11-29).
- Festlegung des Namensschemas für Sandboxes (eindeutig pro Workspace).

**Abnahme:**

1. Im Test-Repo zeigt das Modal den Plan, inklusive Host-Befehlen und Kits aus der
   `sbxenv.yaml`.
2. Eine Test-`sbxenv.yaml` mit `lifecycle`-Hook → der Hook steht sichtbar im Plan.
3. Nach „Abbrechen“: Der Ziel-Branch ist ausgecheckt, `git status` ist sauber,
   `sbx ls` ist unverändert.
4. Mit einer ungültigen `sbxenv.yaml` zeigt das Modal die Fehlermeldung von `sbx`.
5. Ein lokaler Workspace der App im Haupt-Checkout → Warnung in der Vorprüfung
   mit seinem Namen. Ohne einen solchen Workspace keine Warnung.

**Nicht enthalten:** `sbx env create`.

### M11.5 – Rückbau Plan im Modal ✅

**Ziel:** Der Code enthält nichts mehr, was nur der Plan im Modal und `create` im
Modal gebraucht haben. Der neue M12 setzt auf einem schlanken Stand auf.

**Inkrement:**

- **Bleibt** (wird von M12 weiter gebraucht): Vorprüfung aus M10; aus M11 der
  Hinweis über „Weiter“, die Warnung „ein Workspace arbeitet im Haupt-Checkout“,
  das Auschecken samt Fingerprint der Vorprüfung (`sandbox.checkout`) und das
  Namensschema für Sandboxes.
- **Entfällt im Client:** der Abschnitt „Plan“ mit Zusammenfassung, voller
  Ausgabe, „Run plan again“ und den Buttons „Confirm“/„Cancel“
  (`plan-section.tsx`, `shared/plan-summary.ts`) sowie Styles, die nur er nutzt.
  Nach „Weiter“ zeigt das Modal nur noch das Ergebnis des Auscheckens (Branch,
  Sandbox-Name oder Fehler) und einen Button zum Schließen.
- **Entfällt im Server:** `sandbox.plan` (`plan.ts`), `sandbox.create`
  (`create.ts`), `stream-command.ts`, `sandboxes.ts`, der Fingerprint des Plans
  (`planFingerprint`) und Hilfsfunktionen in `run-command.ts`, die danach niemand
  mehr nutzt (z. B. `sbxMessage`, Befehle ohne Timeout), jeweils mit ihren Tests.
- **Entfällt außerdem:** der Spike-Code des Terminal-Spikes (`spike.ts` in
  `client`, `server` und `shared` sowie seine Einbindung).
- `plugin/README.md`: Usage-Absatz ohne Plan und „Confirm“.
- Die Doku-Nachträge zum Plan (FEASIBILITY S4, M11 hier) bleiben als Nachweis
  stehen.

**Abnahme:**

1. `npm run check` und die CI sind grün.
2. Im Plugin-Code kommen `sandbox.plan`, `sandbox.create`, `sbx env plan`,
   `--force` und `spike` nicht mehr vor (Suche im Quellcode, ohne Doku).
3. Von Hand im Test-Repo: Vorprüfung und Auschecken verhalten sich wie in M11
   (Abnahme 3 und 5 dort). Nach „Weiter“ zeigt das Modal Ziel-Branch und
   Sandbox-Namen, `sbx ls` ist unverändert, es läuft kein `sbx`-Befehl außer der
   Versionsabfrage aus M9.
4. Ein veränderter Repository-Stand zwischen Vorprüfung und „Weiter“ führt wie
   bisher zur Aufforderung, erneut zu prüfen.

**Nicht enthalten:** Workspace im Haupt-Checkout, Terminal, `sbx env create`
(M12).

### M12 – Sandbox im Terminal erstellen ✅

**Ziel:** Nach „Weiter“ entsteht die Sandbox in einem Terminal-Tab. Die Nutzerin
sieht den Plan dort und gibt ihn frei oder lehnt ihn ab.

**Inkrement:**

- Nach dem Auschecken (M11) sucht das Plugin den Workspace des Projekts, dessen
  Verzeichnis der Haupt-Checkout ist. Gibt es keinen, legt es ihn mit
  `workspaces.create({ source: { kind: "directory", … } })` an (P2).
- Es öffnet in diesem Workspace einen Terminal-Tab. Darin läuft ein
  Wrapper-Skript, das `sbx env create --clone --name <name>` im Haupt-Checkout
  aufruft, ohne `--force` und ohne `--no-input`, und den Exit-Code von `sbx` in
  eine Datei schreibt (P5).
- Das Modal wechselt per `terminals.ref(...).focus()` in den Workspace des
  Terminals und schließt sich. Den Tab wählt die App dabei nicht aus; er heißt
  `[sbx-create] <name>`, ebenso ein vom Plugin angelegter Workspace (P5,
  hingenommen 2026-12-03).
- Das Plugin wartet im Hintergrund auf den Exit-Code und protokolliert ihn. Das
  ist der Einstieg für M13.
- Keine eigene Aufräumlogik: Bleibt nach einem Abbruch eine Sandbox zurück,
  entfernt die Nutzerin sie selbst (S7, Entscheidung 2026-12-02).
- Die Warnung aus M11 („ein Workspace arbeitet im Haupt-Checkout“) entfällt für
  einen Workspace, den das Plugin selbst angelegt hat. Es markiert ihn dazu in
  seinen Workspace-Metadaten (P7). Ein Workspace der Nutzerin bleibt unmarkiert,
  für ihn gilt die Warnung weiter (festgelegt 2026-12-02).

**Abnahme:**

1. Projekt ohne Workspace im Haupt-Checkout → nach „Weiter“ legt das Plugin einen
   `local_checkout` an, ohne Setup-Befehle. Mit vorhandenem Workspace entsteht
   kein neuer. Eine erneute Vorprüfung warnt nicht vor dem vom Plugin angelegten
   Workspace, wohl aber vor einem eigenen Workspace der Nutzerin.
2. Nach „Weiter“ wechselt die App in den Workspace mit dem Terminal-Tab
   „[sbx-create] <name>“, das Modal ist geschlossen.
   Das Terminal zeigt den Plan von `sbx` und fragt nach der Freigabe.
3. Freigabe mit `y` → `sbx ls` zeigt die Sandbox mit dem erwarteten Namen. Das
   Plugin-Log zeigt Exit-Code 0.
4. `sbx exec <name> git -C <pfad> branch --show-current` zeigt den Ziel-Branch;
   `<pfad>` ist derselbe Pfad wie auf dem Mac.
5. Auf dem Mac ist weiter der Ziel-Branch ausgecheckt, `git status` ist sauber.
6. Ablehnen mit `N` → Exit-Code 1 im Plugin-Log, keine Sandbox in `sbx ls`.
7. Ein erzwungener Fehler (z. B. ein Kit, das sich nicht bauen lässt) → Meldung im
   Terminal, Exit-Code ≠ 0 im Plugin-Log, das Plugin unternimmt nichts weiter.
8. Zwei Sandboxes aus demselben Repo nacheinander → zwei Einträge in `sbx ls`,
   beide über denselben Workspace im Haupt-Checkout.
9. `npm run check` und die CI sind grün.

**Nicht enthalten:** Host, Workspace auf dem Sandbox-Host, Aufräumen nach einem
Abbruch (bewusst nie), Fortsetzen nach einem Plugin-Reload oder Daemon-Neustart
während `create`.

### M13 – Host einbinden ✅

**Ziel:** Der Daemon in der Sandbox wird automatisch zum Paseo-Host.

**Inkrement:**

- Endet `create` mit Exit-Code 0 (M12), wartet das Plugin mit Timeout, bis der
  Daemon in der Sandbox antwortet.
- Es trägt den Host `ssh://<name>.sbx` mit der Metadaten-Markierung der Sandbox
  ein, zuerst über `hosts.add` aus dem SDK, mit der CLI als Rückfallweg (P6).
- Festlegung, wie Fortschritt und Fehler sichtbar werden, nachdem das Modal
  geschlossen ist. Kandidaten: weitere Ausgaben im selben Terminal (das
  Wrapper-Skript wartet auf das Plugin) oder Benachrichtigungen des Plugins
  (`server.notifications`). Die Entscheidung wird im Design nachgetragen.
- Meldet sich der Daemon nicht rechtzeitig, meldet das Plugin einen Fehler mit
  dem Befehl zum Entfernen (`sbx rm --force <name>`). Wie bei M12 entfernt es die
  Sandbox nicht selbst.

**Abnahme:**

1. Nach dem Anlegen erscheint der Host in der App und wird online. Der Fortschritt
   ist an der festgelegten Stelle sichtbar.
2. `paseo host ls --json` zeigt den Host mit der Metadaten-Markierung.
3. Im Ergebnis ist festgehalten, ob `hosts.add` aus dem Plugin funktioniert oder
   die CLI nötig war (P6 in der Machbarkeitsprüfung nachtragen).
4. Ein Kit ohne Daemon-Start (Testvariante) → Timeout-Meldung mit dem Befehl zum
   Entfernen, kein Host in `paseo host ls`.
5. `create` abgelehnt oder fehlgeschlagen (Exit-Code ≠ 0) → das Plugin wartet
   nicht auf einen Daemon und trägt keinen Host ein.

**Ergebnis (2026-12-03):** Abnahme 1–5 bestanden. `hosts.add` aus dem Plugin
reicht, die CLI als Rückfallweg ist deshalb nicht eingebaut (P6). Fortschritt
und Fehler erscheinen im Terminal und als Benachrichtigung (Design, Schritte
8–9).

**Nicht enthalten:** Workspace auf dem Host.

### M14 – Workspace anlegen ✅

**Ziel:** Der Ablauf aus dem Design ist vollständig. Ein SBX-Workspace lässt sich
anlegen und benutzen.

**Inkrement:**

- Es legt über `hosts.client(<id>).workspaces.create` einen Workspace für den Klon
  auf dem Sandbox-Host an und speichert die Zuordnung zur Sandbox in den
  Workspace-Metadaten (P7).
- Der Abschluss wird an der Stelle gemeldet, die M13 festlegt.
- Nebenbei prüfen: Gibt es einen Weg, direkt in den neuen Workspace zu springen
  (P2)? Das Modal ist zu diesem Zeitpunkt schon geschlossen. Das Ergebnis wird
  festgehalten, umgesetzt wird es nur, wenn es einfach ist.

**Abnahme:**

1. Der Workspace erscheint in der Sidebar **unter demselben Projekt** wie die
   lokalen Workspaces, mit Host-Badge.
2. `sbx exec <name> git -C <pfad> remote -v` zeigt als `origin` die URL des
   Haupt-Checkouts.
3. Im Workspace funktionieren (Stichprobe):
   - ein Terminal öffnen und Befehle ausführen (T1),
   - eine Datei ändern und den Diff sehen (G1),
   - den Datei-Explorer öffnen (E3),
   - mit einem Agenten chatten. Dafür bindet die `sbxenv.yaml` des Test-Repos
     den Claude-Agenten ein (A1, A2).
4. Außer dem Workspace im Haupt-Checkout (M12) ist auf dem Mac kein lokaler
   Workspace entstanden.
5. Ein Commit in der Sandbox lässt sich auf dem Mac mit
   `git fetch sandbox-<name>` holen.

**Ergebnis (2026-12-06):** Abnahme 1–5 bestanden (1–3 am 2026-12-03, 4 und 5
am 2026-12-06).

- `sbx` übernimmt beim Klonen den echten `origin` des Haupt-Checkouts. Der
  Workspace erscheint ohne weiteres Zutun unter dem richtigen Projekt. Das
  zunächst geplante Umstellen von `origin` (H2, S2) entfällt.
- `hosts.client(<id>).workspaces.create` mit Quelle `directory` legt Projekt und
  Workspace auf dem Sandbox-Host an. Die Markierung in den Workspace-Metadaten
  ist `paseo-sbx: { role: "sandbox", sandbox: <name> }` (P7).
- Der Abschluss steht im Terminal und in einer Benachrichtigung (M13).
- Sprung in den neuen Workspace (P2): `open` einer Benachrichtigung kennt keinen
  Host, die App zeigt dann „Workspace not available“. Die Benachrichtigung
  springt deshalb nicht. Den Workspace öffnet seit M14.5 ein Klick auf die
  Sidebar-Zeile.

**Nicht enthalten:** Aufräumen beim Archivieren, VS Code, Setup-Befehle.

### M14.5 – Status in der Sidebar ✅

**Ziel:** Der Fortschritt beim Anlegen ist jederzeit sichtbar, auch nachdem das
Modal geschlossen ist. Die Zeile ist zugleich der spätere Einstieg in eine
Verwaltungsseite für Sandboxes.

**Inkrement:**

- Eine Zeile `SidebarRow` ganz unten in der linken Sidebar
  (`addSidebarFooterItem`). Das Icon ist dasselbe wie bei der Action im Dialog
  und ändert sich nicht. Ohne laufenden Vorgang heißt die Zeile „SBX ready“.
- Der Server-Teil führt eine Liste der laufenden und abgeschlossenen Vorgänge.
  Der Client abonniert sie mit **einer** Subscription für alle Vorgänge.
- Die Zeile zeigt die Phase des Vorgangs: Checkout, Sandbox anlegen, Host
  verbinden, fertig, Fehler. Rechts sitzt ein Spinner, solange etwas läuft,
  danach ein Icon für Erfolg oder Fehler.
- Ein Klick führt je nach Phase zum Terminal mit `sbx`, öffnet den fertigen
  Workspace oder quittiert einen Fehler.
- Mehrere Sandboxes gleichzeitig: „fertig“ und „Fehler“ gehen vor. Sonst zeigt
  die Zeile den zuletzt geänderten Vorgang.
- Nach „Continue“ springt die Zeile einmal von selbst zum Terminal und wählt den
  Tab aus, nur im Client, in dem „Continue“ gedrückt wurde.
- Bei Erfolg schließt sich das Terminal ohne Enter. Der markierte Workspace des
  Plugins im Haupt-Checkout wird archiviert, wenn er sonst leer ist.

**Abnahme:** siehe
[Umsetzungsplan](plans/2026-12-04-status-in-der-sidebar.md#abnahme).

**Ergebnis Spike (2026-12-04):** Ein Wegwerf-Stand hat sechs Varianten der
`SidebarRow` im Footer gezeigt (Text, Zähler, Spinner, Fortschrittsbalken,
Button, eine Zeile je Vorgang), dazu Popover und eigenen Screen. Alle haben
funktioniert. Gewählt ist eine Zeile mit Spinner rechts.

**Ergebnis (2026-12-06):** Abnahme 1–9 bestanden. Navigation aus der
Footer-Zeile (Task 1 des Plans): `terminals.ref(ref).focus()` springt zum
Terminal, ein unsichtbarer Sprung-Screen `open-workspace` öffnet den Workspace
auf dem Sandbox-Host. Paseo baut die Subscription nach einem Plugin-Reload und
nach einem Neuladen der App selbst neu auf (FEASIBILITY, P2). Der Speicher der
Vorgänge lebt nur im Prozess (Ansatz A): Nach einem Plugin-Reload zeigt die
Zeile „SBX ready“, ein unterbrochener Vorgang verschwindet ohne Hinweis. Das
Speichern (Ansatz B) steht bei den optionalen Meilensteinen.

**Ergebnis Nachtrag (2026-12-06):** Abnahme von Task 6 des Plans bestanden.
Der Sprung aus der Zeile wählt den Tab aus, wenn er verzögert kommt (1000 ms).
Paseo kann Workspaces nicht löschen; das Plugin archiviert seinen leeren
Terminal-Workspace stattdessen.

**Nicht enthalten:** Verwaltungsseite und Aktionen auf Sandboxes, Inhalt der
Zeile im Ruhezustand über „SBX ready“ hinaus, Fortsetzen eines Vorgangs nach
einem Neustart des Plugins.

---

## Phase D – Lebenszyklus

### M15 – Neustart ✅

**Ziel:** Die Zeile „Paseo wird gestartet“ aus dem
[Lebenszyklus](DESIGN.md#4-lebenszyklus-der-sandbox) gilt.

**Inkrement:** Laut Machbarkeitsprüfung übernimmt Paseos Wiederverbinden über SSH
das Starten der Sandbox (S6). Das Inkrement ist deshalb zuerst ein
wiederholbares Testprotokoll unter `test/`. Nur wenn es fehlschlägt, kommt ein
Abgleich beim Start des Plugins dazu (Sandbox und Daemon starten, Host
aktivieren).

**Abnahme:**

1. Paseo beenden: Die Sandbox läuft weiter (`sbx ls`).
2. Paseo starten: Der SBX-Workspace ist ohne Handgriff nutzbar.
3. `sbx stop <name>` bei laufendem Paseo: Der Host ist nach kurzer Zeit wieder
   online, der Workspace nutzbar, uncommittete Änderungen sind noch da.
4. Neustart des Macs, danach Paseo starten: wie 2.
5. Gemessene Zeit bis „wieder nutzbar“ ist im Protokoll notiert.

**Ergebnis (2026-12-06):** Abnahme 1–4 bestanden. Paseos Wiederverbinden über
SSH startet Sandbox und Daemon von selbst (S6). Ein Abgleich beim Start des
Plugins ist nicht nötig, das Plugin bleibt für diesen Meilenstein unverändert.

**Nicht enthalten:** Versionsprüfung des Daemons nach dem Neustart.

### M16 – Archivieren erkennen ✅

**Ziel:** Das Plugin auf dem Mac erfährt zuverlässig, dass ein SBX-Workspace
archiviert wurde. Es zerstört noch nichts.

**Inkrement:**

- Mechanismus (ausgewählte Lösung, Spike 2026-12-06): Das Mac-Plugin liest per
  `ssh <name>.sbx` die Workspace-Registry des Daemons in der Sandbox
  (`~/.paseo/projects/workspaces.json`). Ein Eintrag mit der Markierung
  `paseo-sbx` und gesetztem `archivedAt` heißt „archiviert“. Ablauf und Belege
  in der [Machbarkeitsprüfung, P3](FEASIBILITY.md#entscheidung-spike-m16-2026-12-06-abgleich-der-registry-per-ssh).
- Ein Abgleich im Mac-Plugin, sobald die App verbunden ist, und danach
  regelmäßig. Die Host-Liste kommt aus dem SDK (`paseo.hosts.list()` im Kontext
  der Subscription der Seitenleiste), nicht über die CLI. Er unterscheidet
  „archiviert“ eindeutig von „aktiv“, „gestoppt“, „nicht erreichbar“ und
  „Daemon-Zustand verloren“. Gestoppte Sandboxes fragt er nicht ab, weil SSH sie
  wecken würde.
- Das Ergebnis wird protokolliert und ist im Log sichtbar, ohne weitere Aktion.

**Abnahme:**

1. SBX-Workspace in der App archivieren → innerhalb des Abgleich-Intervalls
   protokolliert das Plugin „archiviert“ für genau diese Sandbox.
2. sbx-Daemon stoppen (`sbx daemon stop`) → kein „archiviert“, sondern
   „gestoppt“. `sbx ls` startet den sbx-Daemon dabei neu, die Sandboxes bleiben
   gestoppt. Schlägt `sbx ls` fehl (Unit-Test) → „nicht erreichbar“.
3. Mac-Daemon zum Zeitpunkt des Archivierens gestoppt, danach mit der App
   gestartet → das Archivieren wird beim ersten Abgleich erkannt (kein
   verlorenes Ereignis).
4. Ein zweiter, nicht archivierter SBX-Workspace wird nicht gemeldet.
5. Unit-Tests für die Entscheidungslogik (archiviert / aktiv / unklar).

**Ergebnis Spike (2026-12-06):** Verglichen wurden Abgleich über das SDK,
zweites Plugin in der Sandbox, Erkennung im Client-Teil und Abfrage der Registry
per SSH. Nur die Registry unterscheidet „archiviert“ von „gelöscht“ und
„Zustand verloren“. Der Spike hat sie mit zwei SBX-Workspaces bestätigt,
einschließlich Archivieren bei gestopptem Mac-Daemon und fehlender Registry.
Umsetzung: [Plan](plans/2026-12-06-archivieren-erkennen.md).

**Ergebnis (2026-12-19):** Abnahme 1–5 bestanden. Der Abgleich hängt an der
Subscription der Seitenleiste und läuft alle 60 s. Ein Archivieren in der App
stand nach rund 10 s im Log, ein Archivieren bei gestopptem Mac-Daemon im ersten
Durchlauf nach dem Start. Eine neue Sandbox stand im Log als `creating`, danach
`active`, nie `state-lost`. Beobachtungen:

- Paseo lässt beim Archivieren Host und Sandbox stehen, `sbx ls` zeigt die
  Sandbox weiter als `running`. Das Entfernen bleibt M17.
- Nach dem Start von Mac-Daemon und App hat das Plugin alle Sandboxes nach 7 s
  per SSH erreicht, Paseo hat die Hosts erst nach über einer Minute wieder
  verbunden. Die Verzögerung liegt beim Wiederverbinden in Paseo, nicht beim
  Start der Sandboxes.
- Einzelne Durchläufe melden kurz `unreachable` (SSH antwortet nicht in 10 s),
  der nächste wieder den alten Zustand. M17 darf auf `unreachable` nicht handeln.

**Nicht enthalten:** Entfernen der Sandbox.

### M17 – Sandbox entfernen ✅

**Ziel:** Die Zeile „Workspace wird archiviert“ aus dem Lebenszyklus gilt, ohne
dass Commits verloren gehen.

**Inkrement:** Erkennt M16 ein Archivieren, dann:

1. `git fetch sandbox-<name>` auf dem Mac, damit die Commits unter
   `refs/sandboxes/<name>/*` erhalten bleiben (S2),
2. Sandbox entfernen (`sbx env rm`, Rückfallweg `sbx rm --force`, S7),
3. Host austragen.

Schlägt Schritt 1 fehl, bleibt die Sandbox stehen, und das Plugin meldet das.

Umsetzung: [Plan](plans/2026-12-19-sandbox-entfernen.md).

**Abnahme:**

1. Commit in der Sandbox anlegen, nicht pushen, Workspace archivieren → nach dem
   Abgleich ist der Commit unter `refs/sandboxes/<name>/*` auf dem Mac vorhanden.
2. `sbx ls` zeigt die Sandbox nicht mehr, `paseo host ls` den Host nicht mehr.
3. Der Workspace-Eintrag verschwindet aus der App, kein Eintrag mit Dauer-Spinner
   bleibt zurück (H3). Falls doch: Befund in der Machbarkeitsprüfung nachtragen.
4. Andere SBX-Workspaces sind nicht betroffen.
5. Sandbox, deren Fetch fehlschlägt (Testvariante) → Sandbox bleibt, Meldung ist
   sichtbar.

**Ergebnis (2026-12-19):** Abnahme 1–5 bestanden, 3 mit Einschränkung. Nach dem
Archivieren holt das Plugin die Commits nach `refs/sandboxes/<name>/*`, prüft,
dass der Commit von `HEAD` angekommen ist, entfernt die Sandbox mit
`sbx env rm --force` ohne Rückfallweg und trägt den Host aus. Als Testvariante
für 5 diente eine uncommittete Änderung: `kept (uncommitted changes)` mit
Benachrichtigung, nach dem Commit im nächsten Durchlauf `removed`. Beobachtungen:

- Zu 3: Die App behält einen Host, den der Daemon austrägt, samt
  Workspace-Eintrag, auch nach einem Neustart (Paseo-Bug
  [#8862](https://github.com/getpaseo/paseo/issues/8862), Fix in PR #8863
  offen). Kein Weg des Plugins erreicht die Host-Liste der App (H3). Bis zum Fix
  meldet das Plugin den Host per Benachrichtigung und als Warnzeile in der
  Seitenleiste; ein Klick öffnet Settings → Hosts, wo die Nutzerin ihn
  entfernt. Danach verschwinden Host, Workspace-Eintrag und Warnzeile
  dauerhaft.
- Die Seite eines einzelnen Hosts kann ein Plugin nicht öffnen, nur die
  Host-Liste (`paseo://settings/hosts`).

**Nicht enthalten:** Aufräumen von Hosts ohne Archivieren.

### M18 – Verwaiste Hosts aufräumen ✅

**Ziel:** Hosts, die zu keiner Sandbox mehr gehören, bleiben nicht als tote
Einträge in der App.

**Inkrement:** Erweiterung des Abgleichs aus M16 (Lösungsidee in H3): Ein offline
Host mit Sandbox-Markierung, dessen Sandbox laut erfolgreichem `sbx ls` nicht mehr
existiert, wird ausgetragen. Sandboxes, die das Plugin gerade erstellt, sind
ausgenommen.

Umsetzung: [Plan](plans/2026-12-19-verwaiste-hosts.md).

**Abnahme:**

1. `sbx rm --force <name>` von Hand → der Host verschwindet nach dem nächsten
   Abgleich aus der App.
2. sbx-Daemon gestoppt (`sbx ls` schlägt fehl) → kein Host wird ausgetragen.
3. Während M12–M14 laufen, wird der neue Host nicht ausgetragen.
4. Hosts ohne Sandbox-Markierung werden nie angefasst.
5. Unit-Tests für die Entscheidungslogik.

**Ergebnis (2026-12-19):** Abnahme 1–5 bestanden, 1 mit derselben Einschränkung
wie M17. Ist ein offline Host in zwei Durchläufen hintereinander `gone`, trägt das
Plugin ihn aus. Vor `sbx ls` prüft der Abgleich `sbx daemon status --json`; läuft
der sbx-Daemon nicht, entfällt `sbx ls`, und alle Hosts sind `unreachable`.
Beobachtungen:

- Zu 1: Die App behält den ausgetragenen Host (Paseo-Bug #8862, siehe M17). Das
  Plugin meldet ihn wie in M17 per Benachrichtigung „Sandbox host removed“ und
  Warnzeile; ein Klick öffnet Settings → Hosts.
- Zu 2: `sbx ls` startet einen gestoppten sbx-Daemon selbst, `sbx daemon status`
  nicht. Seit M18 bleibt der sbx-Daemon deshalb gestoppt, statt dass der
  Abgleich ihn startet (vorher M16, Abnahme 2). `sbx` hängt nicht von Docker
  Desktop ab.

**Nicht enthalten:** Sonderfall „offline, aber Sandbox vorhanden“. Er wird nur
protokolliert.

---

## Phase E – Pflicht-Features

### M19 – In VS Code öffnen ✅

**Ziel:** E1 („In Editor öffnen“, Pflicht) für SBX-Workspaces.

**Inkrement:** Ein Header-Button „Open in VS Code“ in jedem Workspace eines
Sandbox-Hosts, der `code --remote ssh-remote+<name>.sbx <pfad>` auf dem Mac
ausführt (ohne `code` über die `vscode://`-URL). Header-Buttons zeigt Paseo nur von
Plugins auf dem Host des Workspaces. Deshalb zwei Plugins: Das Kit installiert und
aktiviert in jeder Sandbox ein minimales Plugin `paseo-sbx-sandbox`, das nur den
Button zeigt und beim Klick eine Aktion über eine Brücke in der App an
`paseo-sbx` auf dem Mac gibt. Der Mac prüft und führt sie aus. Bekannte
Fallstricke aus K2 sind in der Anleitung dokumentiert.

Umsetzung: [Plan](plans/2026-12-19-in-vscode-oeffnen.md).

**Abnahme:**

1. Bei einem SBX-Workspace öffnet die Aktion VS Code im richtigen Ordner der
   Sandbox; das integrierte Terminal läuft in der Sandbox.
2. Bei lokalen Workspaces erscheint die Aktion nicht.
3. Ergebnis zu Extensions (welche laufen, welche blockiert sind) ist festgehalten.
4. Festgehalten ist, welche weiteren Editoren sich auf demselben Weg anbinden
   lassen (E2, optional).

**Ergebnis (2026-12-20):** Abnahme 1–3 bestanden, 4 nicht getestet (nicht
relevant). Der Header-Button „Open in VS Code“ kommt von einem zweiten Plugin
`paseo-sbx-sandbox`, das das Kit in jeder Sandbox installiert und bei jedem Start
aktiviert; Paseo zeigt Header-Buttons nur von Plugins auf dem Host des
Workspaces. Der Button gibt die Aktion über `globalThis` in der App an
`paseo-sbx` auf dem Mac, der den Workspace selbst auf den Sandbox-Hosts sucht und
`code --remote …` startet, ohne `code` die `vscode://`-URL. Beobachtungen:

- Zu 1: Für jede neue Sandbox fragt die App einmal „Allow plugin in this app?“
  für `paseo-sbx-sandbox`; Paseo speichert die Freigabe je Host und Plugin.
  Abschalten nur global (Settings → General → Run plugins without asking).
- Zu 3: Alle getesteten Extensions laufen in der Sandbox (K2).
- URL-Fallback, Fehlermeldung bei deaktiviertem Mac-Plugin und Aktivierung nach
  einem Neustart der Sandbox geprüft (Plan, Abnahme 5–7).

### M19.5 – VS Code: Profil je Repo

**Ziel:** VS Code ist in einer neuen Sandbox ohne Handarbeit nutzbar: Ein Repo
legt das VS-Code-Profil fest, und es ist geklärt, welche Einstellungen
Extensions automatisch in die Sandbox bringen.

**Inkrement:**

- Kleinschrittige Tests der VS-Code-Einstellungen (`remote.*`, Empfehlungen,
  Profile), je nach Ort der Einstellung und mit und ohne Profil.
- `paseo.json` → `paseo-sbx.vscode.profile`; „Open in VS Code“ ruft dann
  `code --profile <name> --remote …` auf.

Umsetzung: [Plan](plans/2026-12-24-vscode-profil.md).

**Abnahme:** siehe Plan.

### M20 – Versionsabgleich

**Ziel:** App und Sandbox-Daemon laufen nicht unbemerkt auseinander (H5). Renovate
(M3, M8) hält Kit und Plugin gemeinsam aktuell; dieser Meilenstein fängt die Fälle ab, in denen App
oder sbx-env eines Repos nicht mitziehen.

**Inkrement:**

- Festlegung, was „passt“ heißt (z. B. gleiche Minor-Version).
- Das Plugin liest die Paseo-Version des Kits aus der sbx-env
  (`sbx kit inspect`) und vergleicht sie mit der des Mac-Daemons, direkt nach der
  Vorprüfung (M10).
- Passt sie nicht, bricht es mit einer Meldung ab, die beide Versionen nennt.

**Abnahme:**

1. Kit mit passender Version → Ablauf geht weiter wie bisher.
2. Kit mit unpassender Version → Abbruch vor dem Plan, Meldung mit beiden
   Versionen, nichts verändert.
3. Unit-Tests für die Vergleichsregel.

**Nicht enthalten:** Reparatur-Agent aus der Lösungsidee zu H5, Prüfung
bestehender Sandboxes.

### M21 – Workspace-Setup

**Ziel:** W4 (Pflicht): Setup-Befehle laufen auch in SBX-Workspaces.

**Inkrement:** Nach dem Anlegen des Workspaces stößt das Plugin das Setup auf dem
Sandbox-Host an (`paseo workspace setup` oder das SDK-Gegenstück). Ob und wie
ignorierte Dateien (`worktree-include`, z. B. `.env`) übertragen werden, wird zu
Beginn entschieden und hier ergänzt.

**Abnahme:**

1. Test-Repo mit Setup-Befehl, der eine Markierungsdatei schreibt → die Datei
   existiert nach dem Anlegen in der Sandbox.
2. Setup-Ausgabe bzw. Fehler sind in der App sichtbar wie bei lokalen Workspaces.
3. Ein fehlschlagender Setup-Befehl bricht das Anlegen nicht ab, wird aber
   gemeldet.

### M22 – Einstellungen übernehmen

**Ziel:** X1 (Pflicht): Die gewohnten Einstellungen gelten auch im SBX-Workspace
(H7).

**Inkrement:**

- Festgelegte Liste, welche Host-Einstellungen vom Mac übernommen werden
  (Kandidaten: Provider, Agent- und Terminal-Profile, `appendSystemPrompt`).
- Das Plugin überträgt sie beim Anlegen in den Sandbox-Daemon.

**Abnahme:**

1. Ein Agent-Profil und ein Terminal-Profil auf dem Mac anlegen → beide stehen
   in einem neu angelegten SBX-Workspace zur Auswahl.
2. Eine Einstellung, die nicht auf der Liste steht, wird nicht übertragen.
3. Bestehende SBX-Workspaces bleiben unverändert (dokumentiertes Verhalten).

### M22.5 – Änderungen zurückspielen

**Ziel:** G6 (Pflicht): Die Änderungen aus einer Sandbox lassen sich per Button
auf den Branch des Workspaces bringen, ohne Git-Befehle von Hand.

**Vorab auszuarbeiten:** Was der Button genau tut, ist bewusst offen. Vor der
Umsetzung wird das Verhalten festgelegt (Fragenliste in den
[offenen Fragen des Designs](DESIGN.md#offene-fragen)) und dieser Meilenstein
danach mit konkreter Abnahme neu geschnitten.

**Inkrement (Rahmen):**

- Ein Button oben rechts neben „Pull“, dort, wo auch „Merge locally“ und
  ähnliche Aktionen erscheinen.
- Er erscheint im SBX-Workspace selbst und in allen Workspaces auf dem Host
  (lokal und Worktree), sobald es mindestens eine Sandbox gibt. Sonst erscheint
  er nicht.
- Er holt die Commits über `sandbox-<name>` (S2) und bringt sie auf den Branch
  des Workspaces.
- Mindestens zwei Modi:
  1. **Übernehmen:** Die Commits kommen unverändert, mit denselben Hashes.
  2. **Neu signieren:** Die Commits werden beim Übernehmen mit dem Schlüssel des
     Hosts neu signiert.

**Abnahme (vorläufig):**

1. Ohne Sandbox erscheint der Button in keinem Workspace.
2. Mit mindestens einer Sandbox erscheint er im SBX-Workspace und in den
   Host-Workspaces.
3. Commit in der Sandbox, Modus „Übernehmen“ → derselbe Commit (gleicher Hash)
   liegt auf dem Ziel-Branch.
4. Commit in der Sandbox, Modus „Neu signieren“ → der Commit liegt mit gültiger
   Signatur des Host-Schlüssels auf dem Ziel-Branch (`git log --show-signature`).
5. Abbruchfälle (z. B. gestoppte Sandbox, uncommittete Änderungen, Konflikt)
   brechen mit klarer Meldung ab und verändern nichts.

### M23 – Abnahme der Pflicht-Features

**Ziel:** Nachweis, dass Ziel 2 und Ziel 3 aus dem Design erfüllt sind.

**Inkrement:** Eine Checkliste unter `test/`, die jedes Feature mit Einstufung
„Pflicht“ aus der [Feature-Aufstellung](DESIGN.md#feature-aufstellung) in einem
SBX-Workspace durchspielt, einschließlich Sprachmodus (X2) und Nutzungsanzeige
(X5). Pro Feature: Prüfschritt, Ergebnis, Datum, Versionen.

**Abnahme:**

1. Die Checkliste ist für alle Pflicht-Features einmal vollständig durchlaufen.
2. Jedes nicht bestandene Feature ist entweder als neuer Meilenstein erfasst
   oder in DESIGN.md mit Begründung neu eingestuft.
3. Für Agenten-Features (A1–A8) gilt: Ein Fehler wird nicht mit Sonderlogik
   behoben, sondern an der Anbindung (Ziel 3).

---

## Optionale Meilensteine

Nicht nötig für die Ziele aus dem Design. Werden bei Bedarf eingeplant und nach
denselben Regeln geschnitten.

| Thema | Bezug | Inkrement (Skizze) |
|---|---|---|
| Push und Pull aus der Sandbox | G4, S9 | Dokumentierte sbx-env mit Git-Secret; Push aus dem SBX-Workspace gelingt. |
| Weitere Editoren | E2, K3 | Aktion aus M19 für die in M19 als machbar festgehaltenen Editoren. |
| Skripte mit dauerhaftem Port | T2, K4 | Ein Dev-Server-Skript in der Sandbox ist vom Mac aus über den Link in der App erreichbar. |
| Reparatur bei Versionsabweichung | H5 | Aus der Meldung in M20 heraus startet ein Agent in einem lokalen Worktree, der die sbx-env anhebt. |
| Rückbau Workaround #8862 | H3 | Sobald Paseo [#8862](https://github.com/getpaseo/paseo/issues/8862) behebt (PR #8863): Host-Hinweis in den Benachrichtigungen, Warnzeile, Screen `host-settings` und Merkliste aus M17 entfernen; die App trägt ausgetragene Hosts dann selbst aus. |
| Automatischer Sprung in den neuen Workspace | P2 | Nach dem Anlegen öffnet die App den SBX-Workspace ohne Klick. Mit einem Klick auf die Sidebar-Zeile geht es seit M14.5; offen ist nur der automatische Sprung, z. B. über den Sprung-Screen aus M14.5, solange die Nutzerin noch im Workspace mit dem Terminal ist. |
| Status übersteht Plugin-Neustart | M14.5 | Die Vorgänge der Sidebar-Zeile landen in einer Datei (Ansatz B) oder in Workspace-Metadaten (B′). Nach einem Plugin-Reload zeigt die Zeile einen unterbrochenen Vorgang als `failed` mit dem Weg zum Aufräumen. Ansätze: [Plan, Neustart und verlorener Zustand](plans/2026-12-04-status-in-der-sidebar.md#neustart-und-verlorener-zustand). |

---

## Ideen für später
- "--force" mode fürs Terminal
- Erkennung, dass ein Input offen ist => symbal im tray
- Indicator (auch) am sbx create worktree
- namen der sandboxes verkürzen