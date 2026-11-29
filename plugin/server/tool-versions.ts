import { hostname } from "node:os";
import type { RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { ToolResult, toolVersionsRpc } from "../shared/tool-versions";
import { COMMAND_TIMEOUT_MS, describeFailure, firstLine, type RunCommand } from "./run-command";

export const TOOL_TIMEOUT_MS = COMMAND_TIMEOUT_MS;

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
