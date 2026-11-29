# M11 – Plan und Freigabe: Umsetzungsplan

> Grundlage: [MILESTONES.md, M11](../MILESTONES.md#m11--plan-und-freigabe),
> [DESIGN.md, Schritte 3–5](../DESIGN.md#ablauf-beim-anlegen-eines-sbx-workspaces),
> [FEASIBILITY.md, S2/S4/P1](../FEASIBILITY.md).

**Goal:** Nach bestandener Vorprüfung und einem Klick auf **Continue** checkt das
Plugin den Ziel-Branch im Haupt-Checkout aus, ruft `sbx env plan` auf und zeigt den
Plan im Modal. Die Vorprüfung warnt vorher, wenn ein Workspace der App im
Haupt-Checkout arbeitet.

**Architecture:** Zwei neue RPCs im Server-Teil, beide ohne Zustand:

1. `sandbox.checkout`: wiederholt die Vorprüfung (der Stand kann sich seit der
   Anzeige geändert haben), checkt den Ziel-Branch aus und liefert den
   Sandbox-Namen.
2. `sandbox.plan`: prüft, dass der Haupt-Checkout noch auf dem Ziel-Branch steht
   und sauber ist, und ruft `sbx env plan` auf. Lässt sich wiederholen, z. B.
   nachdem die Nutzerin die `sbxenv.yaml` korrigiert und committet hat.

Dazu erweitert Task 1 die bestehende Vorprüfung um die Workspace-Warnung.

**Kein Rückweg (festgelegt mit dem Nutzer, 2026-11-29):** Nach dem Auschecken
bleibt der Haupt-Checkout, wie Git ihn hinterlassen hat. Kein Zurückwechseln, kein
Löschen eines neuen Branches, keine Rücknahme eines Fast-Forwards, auch nicht bei
„Cancel“, Fehlern oder beim Schließen des Modals. Ein grauer Hinweis über
**Continue** sagt das vorher. Deshalb braucht es keine Subscription, keine Sperre
und kein Aufräumen über `signal`. Die Subscription kommt erst in M12 für den
Fortschritt von `create`.

**Global Constraints:**

- Code und UI-Texte auf Englisch, Doku auf Deutsch.
- Keine Commits und keine Branch-Wechsel im Arbeits-Repo durch den Agenten.
- Git-Aufrufe über `git()`/`tryGit()` aus `server/git.ts`. Schreibende Aufrufe
  ohne `--no-optional-locks`.
- Nichts wird erzwungen: kein `--force`, kein `reset --hard`, kein `checkout -f`.
- `npm run check` grün, Lint-Regeln wie in M10 (`jsx-no-new-*-as-prop`).
  `no-await-in-loop` darf per Kommentar abgeschaltet werden, wo eine Schleife
  lesbarer ist (festgelegt mit dem Nutzer, 2026-11-29).

## Vorab geprüft (2026-11-29)

**`sbx env plan --clone --name …`** (sbx v0.54.0, Wegwerf-Repo):

- Die Ausgabe ist reiner Text ohne ANSI-Farben, wenn stdout kein TTY ist.
  Abschnitte: `ENVIRONMENT`, `SANDBOX`, `WORKSPACES`, `GIT REMOTE` und eine
  Zusammenfassung („2 to add · 0 to change · 0 to destroy · 1 needs approval“).
- Exit 0, das Repo bleibt unverändert (`git status` leer, keine neuen Dateien).
- `--clone` verlangt einen `workspace:`-Eintrag in der `sbxenv.yaml`, sonst
  Exit 1: „--clone requires a workspace to clone from; set 'workspace:' in …“.
  Ohne `schemaVersion` gibt es ebenfalls Exit 1.
- Fehler stehen als `error: …` auf stderr, darunter ein `try: …`-Hinweis.

**Workspaces der App** (SDK 0.18.1, nur Typen gelesen):

- Jeder Server-Handler bekommt `context.paseo`. Damit liefert
  `paseo.workspaces.list({ filter: { projectId } })` die Workspaces eines Projekts,
  seitenweise (`pageInfo.hasMore`, `nextCursor`).
- Jeder Eintrag hat `workspaceKind` (`directory`, `worktree`, `checkout`,
  `local_checkout`), `workspaceDirectory` (optional), `projectRootPath`, `name`,
  `title`, `status` und `archivingAt`.
- Offen: ob `workspaceDirectory` bei einem lokalen Workspace immer gesetzt ist und
  ob archivierte Workspaces in der Liste stehen. Task 1 prüft das mit einer
  Log-Zeile am echten Daemon, bevor die Regel festgezurrt wird.

## Entscheidungen

### Namensschema der Sandbox (festgelegt mit dem Nutzer, 2026-11-29)

`<repo>-<branch>-<suffix>`, zum Beispiel `paseo-sbx-feature-login-k3f9` oder für
`renovate/dotnet/net5` im Repo `my-app` → `my-app-renovate-dotnet-net5-k3f9`.

- `repo`: Name des Haupt-Checkout-Ordners, `branch`: Ziel-Branch.
- Beide werden kleingeschrieben. Alles außer `a-z0-9` wird zu `-`, mehrfache `-`
  werden zusammengefasst, `-` am Rand entfernt. `repo` wird auf 20 Zeichen
  gekürzt, `branch` auf 30. Ein leerer Teil entfällt samt Bindestrich.
- `suffix`: 4 zufällige Zeichen aus `a-z0-9`. Damit sind zwei Sandboxes aus
  demselben Branch möglich (M12, Abnahme 6).
- Keine Punkte. `sbx` erlaubt sie, aber der Name wird zum SSH-Host
  `<name>.sbx` (M13).
- Erlaubt sind laut `sbx create --help` 2–63 Zeichen aus Buchstaben, Ziffern,
  `-` und `.`, `default` ist reserviert. Das Schema bleibt mit maximal 56 Zeichen
  darunter.
- Der Name entsteht bei `sandbox.checkout` und gilt für das ganze Modal. M12 nutzt
  ihn für `create`.

### Auschecken

| Ziel (aus M10) | Befehl |
|---|---|
| bestehend, gleich oder voraus | `git switch x` |
| bestehend, zurück | `git switch x`, dann `git merge --ff-only <targetCommit>` |
| neu, Branch benannt | `git switch --no-track -c x <startPoint>` |
| neu, aus `<remote>/x` abgeleitet (`branch` leer) | `git switch --track -c x <startPoint>` |

- Steht der Haupt-Checkout schon auf x, entfällt `switch`.
- Schlägt ein Befehl fehl, bleibt der Zustand stehen, wie Git ihn hinterlässt. Die
  Antwort nennt den Befehl und die Meldung von Git.

### Workspace-Warnung

- Nutzt das bestehende Feld `warnings` der Vorprüfung (wie `no-paseo-kit`).
  `warningReasonSchema` bekommt zwei Gründe:
  - `workspace-on-checkout`: ein Warn-Callout mit allen betroffenen Workspaces,
    z. B. „Workspace “Fix login” works in this checkout. Continue changes its
    files.“ Bei mehreren Treffern stehen alle Namen in einer Meldung, damit der
    Grund eindeutig bleibt (der Client nutzt ihn als React-Key).
  - `workspaces-unknown`: die Abfrage ist fehlgeschlagen. Die Meldung sagt, dass
    offene Workspaces nicht geprüft werden konnten. Die Vorprüfung bleibt
    „ready“, der Fehler wird geloggt.
- Die Vorprüfung bekommt `projectId` als Eingabe.
- Ein Workspace zählt, wenn sein Verzeichnis nach `realpath` gleich dem
  Haupt-Checkout ist und er nicht archiviert wird. Angezeigt wird `name`; laut
  Protokoll enthält `name` schon den Titel, falls der Nutzer einen gesetzt hat.
  `workspaceDirectory` ist immer gesetzt (das Protokoll füllt es sonst mit
  `projectRootPath`), daher reicht der Pfadvergleich. Eine Eigenschaft wie „ist
  Haupt-Checkout“ gibt es nicht.
- Die Abfrage ist eine **Pflicht-Abhängigkeit** von `runPreflight`
  (`listWorkspaces`), keine optionale. Der Handler hat `context.paseo` immer, und
  die Tests übergeben eine Fake-Funktion. So kann kein Aufrufer die Prüfung
  versehentlich auslassen. Die Signatur wird
  `runPreflight(input, listWorkspaces, run = execCommand)`.

### Hinweis über Continue

Kleiner grauer Text (`styles.muted`, Schriftgröße 12), direkt über **Continue**,
nur bei „ready“. Text je nach Ziel:

- bestehend: „Continue switches `<main>` to `x` and leaves it there.“
- bestehend, zurück: „… switches `<main>` to `x`, fast-forwards it to
  `<remote>/x` and leaves it there.“
- neu: „Continue creates `x` from `<start>`, switches `<main>` to it and leaves
  it there.“

## Review Focus

1. Die Vorprüfung läuft in `sandbox.checkout` erneut, bevor etwas geschrieben
   wird.
2. Kein Befehl erzwingt etwas oder verwirft Daten.
3. Die Vorprüfungs-Anzeige friert nach **Continue** ein. Sonst zeigt sie nach dem
   Auschecken z. B. `branch-exists` für den gerade angelegten Branch.
4. `sandbox.plan` arbeitet nur, wenn HEAD auf dem Ziel-Branch steht und der
   Checkout sauber ist. Sonst eine klare Meldung statt eines Plans für den falschen
   Stand.
5. `sbx env plan` läuft mit `--no-input` und einem Timeout. Seine Ausgabe wird als
   Text gezeigt, nie interpretiert.
6. Das Namensschema hält die Regeln von `sbx` ein, auch bei leeren oder
   exotischen Branch-Namen (`renovate/dotnet/net5`, `feature/ä`, `---`, sehr
   lang).
7. Die Workspace-Warnung bricht die Vorprüfung nie ab, auch wenn die Abfrage
   wirft.

## File Structure

| Datei | Inhalt |
|---|---|
| `plugin/shared/preflight.ts` | Input `projectId`; Warn-Gründe `workspace-on-checkout`, `workspaces-unknown` |
| `plugin/server/workspaces.ts` (neu) | `findWorkspacesOnCheckout(list, projectId, mainCheckout)` |
| `plugin/server/preflight.ts` | `listWorkspaces` als Pflicht-Parameter, Warnungen ergänzen |
| `plugin/shared/sandbox.ts` (neu) | `checkoutRpc` (`sandbox.checkout`), `planRpc` (`sandbox.plan`) |
| `plugin/server/sandbox-name.ts` (neu) | `sandboxName(repo, branch, random?)` |
| `plugin/server/checkout.ts` (neu) | `runCheckout(input, run, …)` |
| `plugin/server/plan.ts` (neu) | `runPlan(input, run)` |
| `plugin/server/__tests__/…` | Tests zu allem oben |
| `plugin/index.server.ts` | drei Handler, `context.paseo` für die Vorprüfung |
| `plugin/client/preflight-section.tsx` | Workspace-Callout, Hinweis, **Continue**, Einfrieren |
| `plugin/client/plan-section.tsx` (neu) | Abschnitt „Plan“ |
| `plugin/client/sandbox-modal-content.tsx`, `sandbox-action.tsx` | Zustand „continued“, Cancel schließt das Modal |
| `plugin/README.md`, `doc/FEASIBILITY.md`, `doc/MILESTONES.md` | Task 4 |

## Task 1 – Workspace-Warnung in der Vorprüfung

- `findWorkspacesOnCheckout` holt alle Seiten in einer Schleife (mit
  Kommentar gegen `no-await-in-loop`), vergleicht kanonische Pfade und filtert
  archivierte.
- `runPreflight(input, listWorkspaces, run)`: Der Handler in `index.server.ts`
  reicht `context.paseo.workspaces.list` durch. Bestehende Tests übergeben eine
  Fake-Funktion ohne Workspaces.
- Zuerst eine vorläufige Log-Zeile mit `workspaceKind`, `workspaceDirectory`,
  `projectRootPath` und `archivingAt` der gelieferten Einträge. Der Nutzer prüft
  sie am echten Daemon mit einem lokalen Workspace und einem Worktree-Workspace.
  Danach wird die Regel festgezurrt und die Log-Zeile entfernt.
  **Ergebnis (2026-11-29):** Am echten Daemon geprüft. Der lokale Workspace kommt
  als `local_checkout` mit `workspaceDirectory` = Haupt-Checkout, der
  Worktree-Workspace als `worktree` mit eigenem Verzeichnis unter
  `~/.paseo/worktrees/…`. Archivierte Workspaces liefert die Abfrage gar nicht
  mehr; `archivingAt` war stets `null`. Die Regel bleibt beim Pfadvergleich, der
  Filter auf `archivingAt` bleibt als Absicherung. Log-Zeile entfernt.
- Client: `warnings` werden schon als Callouts gezeigt. Neu ist nur, dass die
  Vorprüfung `projectId` aus dem New-workspace-Dialog mitschickt.

**Tests:** Treffer, kein Treffer, Worktree-Workspace im selben Projekt zählt
nicht, Symlink-Pfad zählt, archivierter zählt nicht, mehrere Seiten, `list` wirft
→ Warnung `workspaces-unknown` und Vorprüfung trotzdem „ready“; mehrere
Treffer → genau eine Warnung mit allen Namen.

Übergabe an den Nutzer zur Sichtprüfung.

> **STOPP – nicht weitermachen.** Tasks 2–4 sind noch Entwurf. Sie werden mit dem
> Nutzer überarbeitet, nachdem Task 1 umgesetzt und getestet ist (festgelegt
> 2026-11-29). Vorher nicht mit Task 2 beginnen.

## Task 2 – Auschecken und Plan (Server)

- `sandboxName` nach dem Schema oben, `random` injizierbar.
- `sandbox.checkout`: Eingabe wie die Vorprüfung. Ruft `runPreflight` (mit
  `context.paseo.workspaces.list`) auf, Warnungen ignoriert es; bei
  „blocked“ dieselbe Antwort. Sonst Auschecken nach der Tabelle, Antwort
  `{ status: "done", mainCheckout, branch, sandboxName }` oder
  `{ status: "failed", message }`.
- `sandbox.plan`: Eingabe `{ mainCheckout, branch, sandboxName }`. Prüft
  `symbolic-ref --short HEAD == branch` und `status --porcelain` leer. Dann
  `sbx env plan <mainCheckout> --clone --no-input --name <name>`, `cwd`
  Haupt-Checkout, 60 s Timeout. Antwort `{ status: "ok", output }` oder
  `{ status: "failed", message }`. Die Meldung bei Exit ≠ 0 ist stderr ohne die
  `try:`-Zeile, sonst `describeFailure("sbx", …)`.
- Log-Zeilen wie bei der Vorprüfung:
  `paseo-sbx: sandbox.checkout <main> -> done|blocked/<reason>|failed`.

**Tests** gegen echte temporäre Repos, `sbx` über ein `run`, das `git`
durchreicht und `sbx` simuliert:

- Auschecken: bestehender Branch; schon ausgecheckt; neuer Branch benannt (ohne
  Upstream); neu aus `<remote>/x` (mit Upstream); x zurück → Fast-Forward auf den
  Remote-Commit; Repo zwischen Vorprüfung und Aufruf verändert → `blocked`, nichts
  ausgecheckt.
- Plan: Erfolg mit Ausgabe; Exit 1 → Meldung von `sbx` ohne `try:`; `ENOENT` →
  verständliche Meldung; falscher Branch → Meldung, `sbx` nicht aufgerufen;
  schmutziger Checkout → Meldung, `sbx` nicht aufgerufen; Argumente an `sbx`
  stimmen.
- `sandboxName`: Beispiele (u. a. `renovate/dotnet/net5`), Kürzung,
  Sonderzeichen, leere Teile, Länge ≤ 63, nur erlaubte Zeichen.

Übergabe an den Nutzer.

## Task 3 – Modal

- Vorprüfung „ready“ → grauer Hinweis und Button **Continue** am Ende des
  Abschnitts. Ein Klick friert die Vorprüfung ein (`enabled: false`, letzte Daten
  bleiben, „Check again“ entfällt) und ruft `sandbox.checkout` auf.
- Neuer Abschnitt **Plan** (`SectionHeader` mit Pill):
  - Fortschritt: „Checking out `x`…“, dann „Running sbx env plan…“,
  - Erfolg: Zeile „Sandbox“ mit dem Namen, darunter die Ausgabe in Monospace in
    einem umrandeten, horizontal scrollbaren Block (`ScrollView` aus
    `@getpaseo/plugin/client/ui`), Pill „Ready“,
  - Fehler: Meldung in Rot, Pill „Error“. Nach einem Fehler von `sandbox.plan`
    ein Button **Run plan again**. Nach einem Fehler beim Auschecken nur noch
    Cancel.
- Buttons: **Confirm** (in M11 deaktiviert, Hinweis „Creating the sandbox comes
  next“) und **Cancel**. Cancel schließt das Modal.

Übergabe an den Nutzer zur Sichtprüfung (`npm run dev:reload`).

## Task 4 – Abnahme und Doku

Von Hand im Test-Repo (mit `schemaVersion` und `workspace:` in der
`sbxenv.yaml`), jeweils danach `git status`, aktueller Branch und `sbx ls`
prüfen:

1. Bestehender Branch → Plan im Modal, mit den Kits aus der `sbxenv.yaml`.
2. Ein `lifecycle`-Hook in der `sbxenv.yaml` → der Hook steht im Plan.
3. Cancel → der Ziel-Branch bleibt ausgecheckt, `git status` sauber, `sbx ls`
   unverändert.
4. Neuer Branch → nach Cancel existiert er und ist ausgecheckt.
5. x hinter `origin/x` → x steht auf dem Commit von `origin/x`.
6. Ungültige `sbxenv.yaml` (z. B. ohne `workspace:`) → Meldung von `sbx`. Nach
   Korrektur und Commit liefert **Run plan again** den Plan.
7. Ein lokaler Workspace der App im Haupt-Checkout → Warnung mit seinem Namen;
   nur Worktree-Workspaces → keine Warnung.

Doku:

- `doc/FEASIBILITY.md`, S4: Nachtrag zu den Ergebnissen oben (`workspace:` für
  `--clone` nötig, Textausgabe, keine Änderung am Repo). P1: Workspaces lassen sich
  über `context.paseo.workspaces.list` finden, mit dem Befund aus Task 1.
- `plugin/README.md`: Usage-Absatz um Warnung, Continue und Plan ergänzen.
- `doc/MILESTONES.md`: M11 ✅ in Tabelle und Überschrift.

## Nicht enthalten

- `sbx env create` und „Confirm“ mit Wirkung (M12).
- Jeder Rückweg im Repository (siehe oben).
- Prüfung der `sbxenv.yaml` auf `workspace:` schon in der Vorprüfung. Die
  Meldung von `sbx env plan` reicht vorerst.
