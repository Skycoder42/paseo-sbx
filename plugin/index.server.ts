import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { runPreflight } from "./server/preflight";
import { runStart } from "./server/start";
import { getToolVersions } from "./server/tool-versions";
import { preflightRpc } from "./shared/preflight";
import { startRpc } from "./shared/sandbox";
import { toolVersionsRpc } from "./shared/tool-versions";

export default function contribute(server: PluginServerContext) {
  console.log(`paseo-sbx server started (node ${process.version})`);
  // Ends the watchers of open sandbox terminals when the plugin stops.
  const stopped = new AbortController();
  server.handle(toolVersionsRpc, () => getToolVersions());
  server.handle(preflightRpc, (input, context) =>
    runPreflight(input, (options) => context.paseo.workspaces.list(options)),
  );
  server.handle(startRpc, (input, context) =>
    runStart(input, {
      listWorkspaces: (options) => context.paseo.workspaces.list(options),
      createWorkspace: (options) => context.paseo.workspaces.create(options),
      createTerminal: (options) => context.paseo.terminals.create(options),
      terminalExists: async (workspaceId, terminalId) => {
        const { entries } = await context.paseo.terminals.list({ workspaceId });
        return entries.some((terminal) => terminal.id === terminalId);
      },
      makeStatusDir: () => mkdtemp(join(tmpdir(), "paseo-sbx-")),
      removeDir: (path) => rm(path, { recursive: true, force: true }),
      setWorkspaceTitle: async (workspaceId, title) => {
        await context.paseo.workspaces.ref(workspaceId).setTitle(title);
      },
      signal: stopped.signal,
    }),
  );
  return () => {
    stopped.abort();
    console.log("paseo-sbx server stopped");
  };
}
