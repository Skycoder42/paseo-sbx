import { spawnProcess, terminateProcess } from "@getpaseo/plugin/server";

/**
 * Runs a command and hands every line it prints, on stdout or stderr, to `onLine`. Resolves on
 * exit 0; otherwise rejects like `execCommand` with `code`, `signal` and `stderr`. Has no
 * timeout: only `signal` stops it, which rejects with an `AbortError`.
 */
export type StreamCommand = (
  command: string,
  args: string[],
  options: { cwd: string; signal: AbortSignal; onLine: (line: string) => void },
) => Promise<void>;

/** The failure keeps only this many lines of stderr; the lines themselves went to `onLine`. */
export const STDERR_TAIL_LINES = 50;

export interface LineSplitter {
  push(chunk: string): void;
  /** Emits a last line without a line break. */
  flush(): void;
}

/**
 * Splits text into lines at `\n`, `\r\n` and a lone `\r`, so that a progress bar redrawn with
 * `\r` yields one line per state instead of one endless line. Empty lines are dropped.
 */
export function createLineSplitter(onLine: (line: string) => void): LineSplitter {
  let rest = "";
  const emit = (line: string) => {
    if (line.length > 0) {
      onLine(line);
    }
  };
  return {
    push(chunk) {
      const parts = (rest + chunk).split(/\r\n|\r|\n/);
      rest = parts.pop() ?? "";
      parts.forEach(emit);
    },
    flush() {
      emit(rest);
      rest = "";
    },
  };
}

export const streamCommand: StreamCommand = (command, args, { cwd, signal, onLine }) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const child = spawnProcess(command, args, { cwd, stdio: "pipe" });
    const stdout = createLineSplitter(onLine);
    const stderrLines: string[] = [];
    const stderr = createLineSplitter((line) => {
      onLine(line);
      stderrLines.push(line);
      if (stderrLines.length > STDERR_TAIL_LINES) {
        stderrLines.shift();
      }
    });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => stdout.push(chunk));
    child.stderr.on("data", (chunk: string) => stderr.push(chunk));

    let settled = false;
    const settle = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (error === null) {
        resolve();
      } else {
        reject(error);
      }
    };
    const onAbort = () => {
      void terminateProcess(child);
    };
    signal.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => settle(error));
    // After an abort, a grandchild may keep the pipes open; the exit of the child is enough.
    child.on("exit", () => {
      if (signal.aborted) {
        settle(abortError());
      }
    });
    child.on("close", (code, exitSignal) => {
      stdout.flush();
      stderr.flush();
      if (signal.aborted) {
        settle(abortError());
      } else if (code === 0) {
        settle(null);
      } else {
        settle(
          Object.assign(new Error(`Command failed: ${[command, ...args].join(" ")}`), {
            code: code ?? undefined,
            signal: exitSignal ?? undefined,
            stderr: stderrLines.map((line) => `${line}\n`).join(""),
          }),
        );
      }
    });
  });

function abortError(): Error {
  return new DOMException("The command was aborted", "AbortError");
}
