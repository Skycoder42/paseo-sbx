/**
 * The command the sandbox terminal runs, and the watcher that learns how it ended.
 *
 * Paseo's terminal API reports no exit code, so the wrapper writes it to a status file that the
 * watcher polls. The plugin never removes a sandbox, whatever the outcome.
 */

import { sbxCreateLabel } from "../shared/sandbox";

/**
 * Sets the tab title to `$3` (OSC 0: Paseo shows the title the process sets, not the terminal's
 * `name`), runs `sbx env create --clone` in the terminal's directory, then writes the exit code to
 * `$1` atomically (via `$1.tmp` and `mv`) and keeps the tab open until Enter, so the output stays
 * readable. The values arrive as positional parameters, so nothing needs quoting.
 */
const WRAPPER_SCRIPT = [
  `printf '\\033]0;%s\\007' "$3"`,
  'sbx env create --clone --name "$2"',
  "code=$?",
  `printf '%s\\n' "$code" > "$1.tmp" && mv "$1.tmp" "$1"`,
  "echo",
  'echo "sbx exited with $code. Press Enter to close this terminal."',
  "read -r _",
  'exit "$code"',
].join("\n");

/** The command and arguments for the terminal that creates the sandbox. */
export function createCommand(
  statusFile: string,
  sandboxName: string,
): { command: "/bin/sh"; args: string[] } {
  // "paseo-sbx" becomes $0, i.e. the name in shell error messages.
  return {
    command: "/bin/sh",
    args: ["-c", WRAPPER_SCRIPT, "paseo-sbx", statusFile, sandboxName, sbxCreateLabel(sandboxName)],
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
