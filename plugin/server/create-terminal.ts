/**
 * The command the sandbox terminal runs, and the watcher that learns how it ended.
 *
 * Paseo's terminal API reports no exit code, so the wrapper writes it to a file in a status
 * directory that the watcher polls. After exit code 0 the plugin adds the sandbox as a host and
 * writes the result to a second file there, which the wrapper waits for and prints. The status
 * directory is removed by the wrapper after exit code 0, once it printed the result or gave up
 * waiting, so the plugin cannot remove it before the wrapper read it; after any other ending the
 * plugin removes it. Only when the sandbox is ready the plugin also writes a third file, and the
 * wrapper then ends without waiting for Enter. Starting never removes a sandbox, whatever the
 * outcome; only the archive watch does, after its workspace was archived (M17).
 */

import { sbxCreateLabel } from "../shared/sandbox";

/** The file in the status directory that receives the exit code of `sbx env create`. */
export const STATUS_FILE = "exit-code";
/** The file in the status directory that receives the plugin's host result for the terminal. */
export const HOST_RESULT_FILE = "host-result";
/**
 * The empty file in the status directory that tells the wrapper the sandbox is ready. The plugin
 * writes it before `HOST_RESULT_FILE`, so the wrapper sees it once it sees the result.
 */
export const HOST_OK_FILE = "host-ok";
/** How long the terminal waits for the plugin after sbx succeeded. */
export const HOST_WAIT_SECONDS = 240;

/**
 * Sets the tab title to `$3` (OSC 0: Paseo shows the title the process sets, not the terminal's
 * `name`), runs `sbx env create --clone` in the terminal's directory, then writes the exit code to
 * `$1/exit-code` atomically (via a `.tmp` file and `mv`). After exit code 0 it waits up to `$4`
 * seconds for `$1/host-result`, prints it and removes `$1`; if `$1` is already gone, the plugin
 * stopped watching (e.g. a reload during `sbx env create`) and nobody will answer. If `$1/host-ok`
 * came with the result, the sandbox is ready and the wrapper ends with 0, which closes the tab.
 * Otherwise it keeps the tab open until Enter, so the output stays readable. The values arrive as
 * positional parameters, so nothing needs quoting.
 */
const WRAPPER_SCRIPT = [
  `printf '\\033]0;%s\\007' "$3"`,
  'sbx env create --clone --name "$2"',
  "code=$?",
  `printf '%s\\n' "$code" 2>/dev/null > "$1/${STATUS_FILE}.tmp" && mv "$1/${STATUS_FILE}.tmp" "$1/${STATUS_FILE}"`,
  'if [ "$code" -eq 0 ] && [ ! -d "$1" ]; then',
  "  echo",
  '  echo "paseo-sbx is no longer watching this terminal, so $2 was not added as a Paseo host."',
  'elif [ "$code" -eq 0 ]; then',
  "  echo",
  "  echo 'Waiting for the Paseo daemon in the sandbox…'",
  "  waited=0",
  `  while [ ! -f "$1/${HOST_RESULT_FILE}" ] && [ "$waited" -lt "$4" ]; do`,
  "    sleep 1",
  "    waited=$((waited + 1))",
  "  done",
  `  if [ -f "$1/${HOST_RESULT_FILE}" ]; then`,
  `    cat "$1/${HOST_RESULT_FILE}"`,
  `    if [ -f "$1/${HOST_OK_FILE}" ]; then`,
  '      rm -rf "$1"',
  "      exit 0",
  "    fi",
  "  else",
  '    echo "paseo-sbx did not report back within $4 s. Check the host with: paseo host ls"',
  "  fi",
  '  rm -rf "$1"',
  "fi",
  "echo",
  'echo "sbx exited with $code. Press Enter to close this terminal."',
  "read -r _",
  'exit "$code"',
].join("\n");

/** The command and arguments for the terminal that creates the sandbox. */
export function createCommand(
  statusDir: string,
  sandboxName: string,
  hostWaitSeconds = HOST_WAIT_SECONDS,
): { command: "/bin/sh"; args: string[] } {
  // "paseo-sbx" becomes $0, i.e. the name in shell error messages.
  return {
    command: "/bin/sh",
    args: [
      "-c",
      WRAPPER_SCRIPT,
      "paseo-sbx",
      statusDir,
      sandboxName,
      sbxCreateLabel(sandboxName),
      String(hostWaitSeconds),
    ],
  };
}

export type WatchOutcome =
  | { kind: "exited"; code: number }
  | { kind: "terminal-closed" }
  | { kind: "timed-out" }
  | { kind: "aborted" };

export interface WatchDeps {
  /** The status file's contents, or null while it does not exist. */
  readStatus(): Promise<string | null>;
  /** Whether the terminal still exists. */
  terminalExists(): Promise<boolean>;
  /** Waits `ms`; rejects when `signal` aborts. */
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
}

const POLL_MS = 2000;
/** Building an image can take long. */
const MAX_MS = 2 * 60 * 60 * 1000;

/** Parses the status file; anything but a whole number counts as not written yet. */
function parseStatus(content: string | null): number | null {
  const trimmed = content?.trim();
  return trimmed !== undefined && /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/**
 * Polls until the wrapper wrote its exit code, the terminal is gone, `maxMs` passed or `signal`
 * aborts. The status file is read before the terminal list, so a terminal that ended normally
 * never counts as closed. A failing query counts as "not known yet". Never throws.
 */
export async function watchExitCode(
  deps: WatchDeps,
  signal: AbortSignal,
  options: { pollMs?: number; maxMs?: number } = {},
): Promise<WatchOutcome> {
  const pollMs = options.pollMs ?? POLL_MS;
  const maxMs = options.maxMs ?? MAX_MS;
  const start = deps.now();
  for (;;) {
    if (signal.aborted) {
      return { kind: "aborted" };
    }
    // Each poll depends on the previous one having found nothing.
    // oxlint-disable-next-line no-await-in-loop
    const code = parseStatus(await deps.readStatus().catch(() => null));
    if (code !== null) {
      return { kind: "exited", code };
    }
    // oxlint-disable-next-line no-await-in-loop
    const exists = await deps.terminalExists().catch(() => true);
    if (!exists) {
      return { kind: "terminal-closed" };
    }
    if (deps.now() - start >= maxMs) {
      return { kind: "timed-out" };
    }
    try {
      // oxlint-disable-next-line no-await-in-loop
      await deps.sleep(pollMs, signal);
    } catch {
      if (signal.aborted) {
        return { kind: "aborted" };
      }
    }
  }
}

/** The log line for how the sandbox terminal ended. */
export function describeOutcome(sandboxName: string, outcome: WatchOutcome): string {
  const subject = `sbx env create ${sandboxName}`;
  switch (outcome.kind) {
    case "exited":
      return `${subject} exited with ${outcome.code}`;
    case "terminal-closed":
      return `${subject}: terminal closed without exit code`;
    case "timed-out":
      return `${subject}: no exit code after 2 h, stopped watching`;
    case "aborted":
      return `${subject}: plugin stopped, stopped watching`;
  }
}
