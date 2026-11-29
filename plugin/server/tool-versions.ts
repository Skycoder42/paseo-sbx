import { hostname } from "node:os";
import type { RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { ToolResult, toolVersionsRpc } from "../shared/tool-versions";

export type RunCommand = (
  command: string,
  args: string[],
  options: { timeout: number },
) => Promise<{ stdout: string; stderr: string }>;

export const TOOL_TIMEOUT_MS = 10_000;

export async function getToolVersions(
  run: RunCommand = execCommand,
): Promise<RpcOutput<typeof toolVersionsRpc>> {
  console.log("paseo-sbx: host.tool-versions called");
  const [sbx, git] = await Promise.all([
    probe(run, "sbx", ["version"]),
    probe(run, "git", ["--version"]),
  ]);
  return { platform: process.platform, hostname: hostname(), sbx, git };
}

async function probe(run: RunCommand, tool: string, args: string[]): Promise<ToolResult> {
  try {
    const { stdout, stderr } = await run(tool, args, { timeout: TOOL_TIMEOUT_MS });
    const version = parseVersion(tool, firstLine(stdout) ?? firstLine(stderr));
    if (version === undefined) {
      return { status: "error", message: `${tool} printed no version` };
    }
    return { status: "ok", version };
  } catch (error) {
    return describeFailure(tool, error);
  }
}

function parseVersion(tool: string, line: string | undefined): string | undefined {
  if (line === undefined) {
    return undefined;
  }
  const prefix = `${tool} version `;
  const rest = line.startsWith(prefix) ? line.slice(prefix.length) : line;
  return rest.split(/\s+/)[0] || undefined;
}

function firstLine(text: string | undefined): string | undefined {
  return text
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
}

interface ExecFailure {
  code?: unknown;
  killed?: unknown;
  signal?: unknown;
  stderr?: unknown;
  message?: unknown;
}

function describeFailure(tool: string, error: unknown): ToolResult {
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
      message: `${tool} did not answer within ${TOOL_TIMEOUT_MS / 1000} s`,
    };
  }
  const detail =
    firstLine(typeof failure.stderr === "string" ? failure.stderr : undefined) ??
    (typeof failure.message === "string" ? failure.message : String(error));
  const exit = typeof failure.code === "number" ? ` with exit code ${failure.code}` : "";
  return { status: "error", message: `${tool} failed${exit}: ${detail}` };
}
