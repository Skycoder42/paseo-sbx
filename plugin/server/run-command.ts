export type RunCommand = (
  command: string,
  args: string[],
  options: { timeout: number; cwd?: string },
) => Promise<{ stdout: string; stderr: string }>;

export const COMMAND_TIMEOUT_MS = 10_000;

export interface CommandFailure {
  status: "missing" | "error";
  message: string;
}

interface ExecFailure {
  code?: unknown;
  killed?: unknown;
  signal?: unknown;
  stderr?: unknown;
  message?: unknown;
}

export function firstLine(text: string | undefined): string | undefined {
  return text
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
}

export function exitCode(error: unknown): number | undefined {
  const failure: ExecFailure = typeof error === "object" && error !== null ? error : {};
  return typeof failure.code === "number" ? failure.code : undefined;
}

/**
 * `timeoutMs` must be the timeout the command ran with, or `null` for a command without one; it
 * only feeds the message.
 */
export function describeFailure(
  tool: string,
  error: unknown,
  timeoutMs: number | null = COMMAND_TIMEOUT_MS,
): CommandFailure {
  const failure: ExecFailure = typeof error === "object" && error !== null ? error : {};
  if (failure.code === "ENOENT") {
    return {
      status: "missing",
      message: `${tool} was not found on PATH (${process.env.PATH ?? ""})`,
    };
  }
  if (timeoutMs === null && typeof failure.signal === "string") {
    return { status: "error", message: `${tool} was stopped by ${failure.signal}` };
  }
  if (failure.killed === true || typeof failure.signal === "string") {
    return {
      status: "error",
      message: `${tool} did not answer within ${(timeoutMs ?? 0) / 1000} s`,
    };
  }
  const detail =
    firstLine(typeof failure.stderr === "string" ? failure.stderr : undefined) ??
    (typeof failure.message === "string" ? failure.message : String(error));
  const code = exitCode(error);
  const exit = code === undefined ? "" : ` with exit code ${code}`;
  return { status: "error", message: `${tool} failed${exit}: ${detail}` };
}

/**
 * The message of a failed sbx command. sbx prints `error: …` on stderr, followed by a `try: …`
 * hint that only fits a terminal. Progress before the last `error:` line is left out; without
 * any message on stderr, `describeFailure` describes the exit.
 */
export function sbxMessage(error: unknown, timeoutMs: number | null): string {
  const failure: ExecFailure = typeof error === "object" && error !== null ? error : {};
  const lines = (typeof failure.stderr === "string" ? failure.stderr : "")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("try:"));
  const lastError = lines.findLastIndex((line) => line.startsWith("error:"));
  const message = lines.slice(Math.max(lastError, 0)).join("\n").trim();
  if (message.length > 0) {
    return message;
  }
  // Keeps the try line, which describeFailure would show as the first line of stderr, out.
  const { code, killed, signal, message: errorMessage } = failure;
  return describeFailure(
    "sbx",
    typeof error === "object" && error !== null
      ? { code, killed, signal, message: errorMessage }
      : error,
    timeoutMs,
  ).message;
}
