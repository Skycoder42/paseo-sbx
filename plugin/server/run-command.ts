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

/** `timeoutMs` must be the timeout the command ran with; it only feeds the message. */
export function describeFailure(
  tool: string,
  error: unknown,
  timeoutMs = COMMAND_TIMEOUT_MS,
): CommandFailure {
  const failure: ExecFailure = typeof error === "object" && error !== null ? error : {};
  if (failure.code === "ENOENT") {
    return {
      status: "missing",
      message: `${tool} was not found on PATH (${process.env.PATH ?? ""})`,
    };
  }
  if (failure.killed === true || typeof failure.signal === "string") {
    return {
      status: "error",
      message: `${tool} did not answer within ${timeoutMs / 1000} s`,
    };
  }
  const detail =
    firstLine(typeof failure.stderr === "string" ? failure.stderr : undefined) ??
    (typeof failure.message === "string" ? failure.message : String(error));
  const code = exitCode(error);
  const exit = code === undefined ? "" : ` with exit code ${code}`;
  return { status: "error", message: `${tool} failed${exit}: ${detail}` };
}
