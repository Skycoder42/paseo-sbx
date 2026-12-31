import { describe, expect, it, vi } from "vitest";
import type { HostEntry } from "../archive-watch";
import {
  checkDirectory,
  findWorkspaceOnHost,
  type OpenInEditorDeps,
  openInEditor,
  vscodeUrl,
  type WorkspaceClients,
  type WorkspaceDescriptor,
} from "../open-in-editor";
import type { RunCommand } from "../run-command";

const NAME = "my-app-main-k3f9";
const DIR = "/Users/me/repos/my-app";
const ACTION = { type: "open-in-editor", editor: "vscode", workspaceId: "wks_a" } as const;

function host(
  name: string | null,
  serverId: string | null,
  status = "online",
  registrationId = `reg_${name ?? "mac"}`,
): HostEntry {
  return {
    registrationId,
    serverId,
    status,
    metadata: name === null ? {} : { "sbx-sandbox": name },
  };
}

function setUp(
  options: {
    hosts?: HostEntry[];
    workspaces?: Record<string, Record<string, WorkspaceDescriptor | Error>>;
    run?: RunCommand;
  } = {},
) {
  const log = vi.fn<(message: string) => void>();
  const run = vi.fn<RunCommand>(options.run ?? (() => Promise.resolve({ stdout: "", stderr: "" })));
  const workspaces = options.workspaces ?? { srv_a: { wks_a: { projectRootPath: DIR } } };
  const findWorkspace = vi.fn<OpenInEditorDeps["findWorkspace"]>((serverId, workspaceId) => {
    const found = workspaces[serverId]?.[workspaceId];
    if (found instanceof Error) {
      return Promise.reject(found);
    }
    return Promise.resolve(found ?? null);
  });
  const deps: OpenInEditorDeps = {
    listHosts: () => Promise.resolve({ hosts: options.hosts ?? [host(NAME, "srv_a")] }),
    findWorkspace,
    run,
    log,
  };
  return { deps, run, log, findWorkspace };
}

describe("openInEditor", () => {
  it("runs code with the sandbox's SSH host and the workspace directory", async () => {
    const { deps, run, log } = setUp();

    expect(await openInEditor(ACTION, deps)).toEqual({ status: "done" });
    expect(run).toHaveBeenCalledExactlyOnceWith(
      "code",
      ["--remote", `ssh-remote+${NAME}.sbx`, DIR],
      { timeout: 10_000 },
    );
    expect(log).toHaveBeenCalledExactlyOnceWith(`editor ${NAME}: opened with code`);
  });

  it("prefers the workspace directory over the project root", async () => {
    const { deps, run } = setUp({
      workspaces: {
        srv_a: { wks_a: { projectRootPath: DIR, workspaceDirectory: `${DIR}/worktrees/x` } },
      },
    });

    await openInEditor(ACTION, deps);
    expect(run.mock.calls[0]?.[1]).toEqual([
      "--remote",
      `ssh-remote+${NAME}.sbx`,
      `${DIR}/worktrees/x`,
    ]);
  });

  it("looks only at online hosts marked as sandbox hosts", async () => {
    const { deps, run, findWorkspace } = setUp({
      hosts: [
        host(null, "srv_mac"),
        host("offline-box", "srv_off", "offline"),
        host("no-server", null),
        host("other-box", "srv_b"),
        host(NAME, "srv_a"),
      ],
      workspaces: {
        srv_mac: { wks_a: { projectRootPath: "/mac" } },
        srv_off: { wks_a: { projectRootPath: "/off" } },
        srv_a: { wks_a: { projectRootPath: DIR } },
      },
    });

    expect(await openInEditor(ACTION, deps)).toEqual({ status: "done" });
    expect(findWorkspace.mock.calls).toEqual([
      ["srv_b", "wks_a"],
      ["srv_a", "wks_a"],
    ]);
    expect(run.mock.calls[0]?.[1]?.[1]).toBe(`ssh-remote+${NAME}.sbx`);
  });

  it("fails without running anything when no sandbox host has the workspace", async () => {
    const { deps, run, log } = setUp({
      hosts: [host(null, "srv_mac"), host("other-box", "srv_b")],
      workspaces: {
        srv_mac: { wks_a: { projectRootPath: DIR } },
        srv_b: { wks_b: { projectRootPath: DIR } },
      },
    });

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "failed",
      message: "The workspace is not in a running sandbox: not on an online sandbox host",
    });
    expect(run).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "editor: workspace wks_a failed (not on an online sandbox host)",
    );
  });

  it("names hosts that could not be asked and keeps looking", async () => {
    const failing = setUp({
      hosts: [host("broken-box", "srv_x"), host(NAME, "srv_a")],
      workspaces: {
        srv_x: { wks_a: new Error("socket closed") },
        srv_a: { wks_a: { projectRootPath: DIR } },
      },
    });
    expect(await openInEditor(ACTION, failing.deps)).toEqual({ status: "done" });

    const missing = setUp({
      hosts: [host("broken-box", "srv_x")],
      workspaces: { srv_x: { wks_a: new Error("socket closed") } },
    });
    expect(await openInEditor(ACTION, missing.deps)).toEqual({
      status: "failed",
      message:
        "The workspace is not in a running sandbox: not on an online sandbox host " +
        "(broken-box: socket closed)",
    });
  });

  it("fails when the host list fails", async () => {
    const { deps, run } = setUp();
    deps.listHosts = () => Promise.reject(new Error("daemon gone"));

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "failed",
      message: "The workspace is not in a running sandbox: host list failed: daemon gone",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["relative", "repos/my-app", "directory is not absolute"],
    ["with ..", "/Users/me/../etc", "directory contains .."],
    ["with a newline", "/Users/me/a\nb", "directory contains control characters"],
    ["missing", null, "directory is unknown"],
  ])("refuses a %s directory", async (_case, directory, reason) => {
    const { deps, run, log } = setUp({
      workspaces: { srv_a: { wks_a: { projectRootPath: directory } } },
    });

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "failed",
      message: `Cannot open the workspace: ${reason}`,
    });
    expect(run).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith(`editor ${NAME}: failed (${reason})`);
  });

  it("refuses a sandbox name that is no valid SSH host", async () => {
    const { deps, run } = setUp({ hosts: [host("-oProxyCommand=x", "srv_a")] });

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "failed",
      message: "Cannot open the workspace: invalid sandbox name",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("answers with the vscode URL when code is missing", async () => {
    const { deps, log } = setUp({
      workspaces: { srv_a: { wks_a: { projectRootPath: "/Users/me/my app" } } },
      run: () => Promise.reject(Object.assign(new Error("spawn code ENOENT"), { code: "ENOENT" })),
    });

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "url",
      url: `vscode://vscode-remote/ssh-remote+${NAME}.sbx/Users/me/my%20app`,
    });
    expect(log).toHaveBeenCalledExactlyOnceWith(`editor ${NAME}: opened via URL`);
  });

  it("fails without the URL when code exits with an error", async () => {
    const { deps, log } = setUp({
      run: () =>
        Promise.reject(
          Object.assign(new Error("Command failed"), { code: 1, stderr: "bad option\n" }),
        ),
    });

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "failed",
      message: "code failed with exit code 1: bad option",
    });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `editor ${NAME}: failed (code failed with exit code 1: bad option)`,
    );
  });

  it("fails without the URL when code times out", async () => {
    const { deps } = setUp({
      run: () =>
        Promise.reject(Object.assign(new Error("timed out"), { killed: true, signal: "SIGTERM" })),
    });

    expect(await openInEditor(ACTION, deps)).toEqual({
      status: "failed",
      message: "code did not answer within 10 s",
    });
  });
});

describe("checkDirectory", () => {
  it("accepts an absolute path with dots in names", () => {
    expect(checkDirectory("/Users/me/.config/my..app")).toBeNull();
  });
});

describe("vscodeUrl", () => {
  it("keeps slashes and encodes spaces", () => {
    expect(vscodeUrl("box", "/a b/c")).toBe("vscode://vscode-remote/ssh-remote+box.sbx/a%20b/c");
  });
});

describe("findWorkspaceOnHost", () => {
  it("reads the workspace and disposes the client", async () => {
    const dispose = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const ref = vi.fn<(workspaceId: string) => { refresh(): Promise<WorkspaceDescriptor | null> }>(
      () => ({ refresh: () => Promise.resolve({ projectRootPath: DIR }) }),
    );
    const hosts: WorkspaceClients = {
      client: () => Promise.resolve({ workspaces: { ref }, dispose }),
    };

    expect(await findWorkspaceOnHost(hosts, "srv_a", "wks_a")).toEqual({ projectRootPath: DIR });
    expect(ref).toHaveBeenCalledExactlyOnceWith("wks_a");
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("disposes the client when reading fails", async () => {
    const dispose = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const hosts: WorkspaceClients = {
      client: () =>
        Promise.resolve({
          workspaces: { ref: () => ({ refresh: () => Promise.reject(new Error("gone")) }) },
          dispose,
        }),
    };

    await expect(findWorkspaceOnHost(hosts, "srv_a", "wks_a")).rejects.toThrow("gone");
    expect(dispose).toHaveBeenCalledOnce();
  });
});
