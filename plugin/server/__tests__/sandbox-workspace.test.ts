import { describe, expect, it, vi } from "vitest";
import type { HostReport } from "../host";
import {
  type CreateOnHostOptions,
  createOnHost,
  describeWorkspaceOutcome,
  type HostClients,
  type SandboxWorkspaceDeps,
  setUpSandboxWorkspace,
  type WorkspaceOutcome,
} from "../sandbox-workspace";

const NAME = "my-app-main-k3f9";
const MAIN = "/Users/me/repos/my-app";
const OPTIONS: CreateOnHostOptions = {
  source: { kind: "directory", path: MAIN },
  metadata: { "paseo-sbx": { role: "sandbox", sandbox: NAME } },
};

function setUp(createWorkspace: SandboxWorkspaceDeps["createWorkspace"]) {
  return setUpSandboxWorkspace(
    { sandboxName: NAME, serverId: "srv_1", mainCheckout: MAIN },
    { createWorkspace },
  );
}

describe("setUpSandboxWorkspace", () => {
  it("creates the workspace on the sandbox host, marked with the sandbox", async () => {
    const createWorkspace = vi.fn<SandboxWorkspaceDeps["createWorkspace"]>(() =>
      Promise.resolve({ id: "ws_1" }),
    );

    expect(await setUp(createWorkspace)).toEqual({ kind: "created", workspaceId: "ws_1" });
    expect(createWorkspace).toHaveBeenCalledExactlyOnceWith("srv_1", OPTIONS);
  });

  it("reports a failing workspace creation", async () => {
    expect(await setUp(() => Promise.reject(new Error("project not found")))).toEqual({
      kind: "failed",
      message: "project not found",
    });
  });
});

describe("describeWorkspaceOutcome", () => {
  const report = (log: string, title: string, body: string): HostReport => ({
    log,
    terminal: body,
    notification: { title, body },
  });

  it.each<[WorkspaceOutcome, HostReport]>([
    [
      { kind: "created", workspaceId: "ws_1" },
      report(
        `workspace ${NAME}: created ws_1`,
        "Sandbox workspace ready",
        `The workspace for ${NAME} is ready in the sidebar.`,
      ),
    ],
    [
      { kind: "failed", message: "project not found" },
      report(
        `workspace ${NAME}: creating failed: project not found`,
        "Sandbox workspace failed",
        `${NAME} is connected as a Paseo host, but creating its workspace failed: project not found. Remove the sandbox with: sbx rm --force ${NAME}`,
      ),
    ],
  ])("describes %j", (outcome, expected) => {
    expect(describeWorkspaceOutcome(NAME, outcome)).toEqual(expected);
  });
});

describe("createOnHost", () => {
  function fakeHosts(create: () => Promise<{ id: string }>) {
    const dispose = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const createSpy = vi.fn<(options: CreateOnHostOptions) => Promise<{ id: string }>>(create);
    const hosts = {
      client: vi.fn<HostClients["client"]>(() =>
        Promise.resolve({ workspaces: { create: createSpy }, dispose }),
      ),
    };
    return { hosts, create: createSpy, dispose };
  }

  it("creates the workspace through the host's client and disposes it", async () => {
    const fake = fakeHosts(() => Promise.resolve({ id: "ws_1" }));

    expect(await createOnHost(fake.hosts, "srv_1", OPTIONS)).toEqual({ id: "ws_1" });
    expect(fake.hosts.client).toHaveBeenCalledExactlyOnceWith("srv_1");
    expect(fake.create).toHaveBeenCalledExactlyOnceWith(OPTIONS);
    expect(fake.dispose).toHaveBeenCalledOnce();
  });

  it("disposes the client when creating fails", async () => {
    const fake = fakeHosts(() => Promise.reject(new Error("project not found")));

    await expect(createOnHost(fake.hosts, "srv_1", OPTIONS)).rejects.toThrow("project not found");
    expect(fake.dispose).toHaveBeenCalledOnce();
  });
});
