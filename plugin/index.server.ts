import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import { listSandboxes, listSandboxHosts, readSandbox } from "./server/archive-probe";
import { createArchiveWatch } from "./server/archive-watch";
import {
  checkClone,
  fetchSandbox,
  hasCommit,
  hasSandboxRemote,
  removeSandbox,
} from "./server/removal-probe";
import { listAgentEntries } from "./server/cleanup";
import { git } from "./server/git";
import { probeSandboxDaemon } from "./server/host";
import { busySandboxes, createOperationStore } from "./server/operations";
import { runPreflight } from "./server/preflight";
import { createRemovedHostStore, fileAt, removedHostsFile } from "./server/removed-hosts";
import { findWorkspaceOnHost, openInEditor } from "./server/open-in-editor";
import { createOnHost } from "./server/sandbox-workspace";
import { runStart, sleep } from "./server/start";
import { getToolVersions } from "./server/tool-versions";
import { dismissOperationRpc, operationsEvents } from "./shared/operations";
import { preflightRpc } from "./shared/preflight";
import { removedHostsEvents } from "./shared/removed-hosts";
import { startRpc } from "./shared/sandbox";
import { sandboxActionRpc } from "./shared/sandbox-actions";
import { toolVersionsRpc } from "./shared/tool-versions";

export default function contribute(server: PluginServerContext) {
  console.log(`paseo-sbx server started (node ${process.version})`);
  // Ends the watchers of open sandbox terminals when the plugin stops.
  const stopped = new AbortController();
  // The running sandbox starts for the sidebar row; lost when the plugin stops (approach A).
  const operations = createOperationStore();
  // Sandbox hosts removed from the daemon that the app may still list (Paseo bug #8862).
  const removedHosts = createRemovedHostStore(fileAt(removedHostsFile()), (message) =>
    console.error(`paseo-sbx: ${message}`),
  );
  // Logs when a sandbox workspace gets archived and then removes the sandbox and its host (M17), and
  // removes the host of a sandbox that no longer exists (M18), while a sidebar keeps
  // `operationsEvents` open.
  const archiveWatch = createArchiveWatch(
    {
      listSandboxHosts: (hosts) => listSandboxHosts(hosts),
      listSandboxes: () => listSandboxes(),
      readSandbox: (name) => readSandbox(name),
      busySandboxes: () => busySandboxes(operations.snapshot()),
      removal: {
        hasSandboxRemote: (cwd, name) => hasSandboxRemote(cwd, name),
        checkClone: (name, cwd) => checkClone(name, cwd),
        fetchSandbox: (cwd, name) => fetchSandbox(cwd, name),
        hasCommit: (cwd, commit) => hasCommit(cwd, commit),
        removeSandbox: (cwd, name) => removeSandbox(cwd, name),
      },
      notify: (notification) => server.notifications.send(notification),
      hostRemoved: (host) => removedHosts.add({ ...host, removedAt: new Date().toISOString() }),
      log: (message) => console.log(`paseo-sbx: archive-watch ${message}`),
      sleep,
    },
    stopped.signal,
  );
  server.handle(toolVersionsRpc, () => getToolVersions());
  server.handle(preflightRpc, (input, context) =>
    runPreflight(input, (options) => context.paseo.workspaces.list(options)),
  );
  server.handle(operationsEvents, (_input, { push, signal, paseo }) => {
    const stop = operations.watch((list) => push({ operations: list }));
    signal.addEventListener("abort", stop, { once: true });
    archiveWatch.attach(paseo.hosts, signal);
  });
  server.handle(removedHostsEvents, (_input, { push, signal }) => {
    const stop = removedHosts.watch((hosts) => push({ hosts: [...hosts] }));
    signal.addEventListener("abort", stop, { once: true });
  });
  server.handle(sandboxActionRpc, (action, context) =>
    openInEditor(action, {
      listHosts: () => context.paseo.hosts.list(),
      findWorkspace: (serverId, workspaceId) =>
        findWorkspaceOnHost(context.paseo.hosts, serverId, workspaceId),
      run: execCommand,
      log: (message) => console.log(`paseo-sbx: ${message}`),
    }),
  );
  server.handle(dismissOperationRpc, ({ id }) => ({ dismissed: operations.dismiss(id) }));
  // Only the steps before the RPC answers may use the caller's `context.paseo`; the watcher runs
  // after the handler returned and must use the plugin's own `server.paseo`.
  server.handle(startRpc, (input, context) =>
    runStart(input, {
      listWorkspaces: (options) => context.paseo.workspaces.list(options),
      createWorkspace: (options) => context.paseo.workspaces.create(options),
      createTerminal: (options) => context.paseo.terminals.create(options),
      terminalExists: async (workspaceId, terminalId) => {
        const { entries } = await server.paseo.terminals.list({ workspaceId });
        return entries.some((terminal) => terminal.id === terminalId);
      },
      makeStatusDir: () => mkdtemp(join(tmpdir(), "paseo-sbx-")),
      removeDir: (path) => rm(path, { recursive: true, force: true }),
      setWorkspaceTitle: async (workspaceId, title) => {
        await server.paseo.workspaces.ref(workspaceId).setTitle(title);
      },
      host: {
        probeDaemon: (sandboxName) => probeSandboxDaemon(sandboxName),
        addHost: (host) => server.paseo.hosts.add(host),
        hostStatus: async (registrationId) => {
          const { hosts } = await server.paseo.hosts.list();
          const host = hosts.find((entry) => entry.registrationId === registrationId);
          return host === undefined
            ? null
            : { status: host.status, error: host.error?.message ?? null, serverId: host.serverId };
        },
      },
      workspace: {
        createWorkspace: (serverId, options) => createOnHost(server.paseo.hosts, serverId, options),
      },
      notify: (notification) => server.notifications.send(notification),
      operations,
      cleanup: {
        getWorkspace: (workspaceId) => server.paseo.workspaces.ref(workspaceId).refresh(),
        listTerminalIds: async (workspaceId) => {
          const { entries } = await server.paseo.terminals.list({ workspaceId });
          return entries.map((terminal) => terminal.id);
        },
        listAgents: () => listAgentEntries((options) => server.paseo.agents.list(options)),
        gitStatus: (mainCheckout) =>
          git(execCommand, mainCheckout, ["status", "--porcelain", "--untracked-files=normal"]),
        archive: async (workspaceId) => {
          const { error } = await server.paseo.workspaces.ref(workspaceId).archive();
          return { error: error ?? null };
        },
      },
      signal: stopped.signal,
    }),
  );
  return () => {
    stopped.abort();
    console.log("paseo-sbx server stopped");
  };
}
