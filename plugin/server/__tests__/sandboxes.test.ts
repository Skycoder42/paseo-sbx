import { describe, expect, it, vi } from "vitest";
import type { RunCommand } from "../run-command";
import { listSandboxNames, removeSandbox, SBX_TIMEOUT_MS } from "../sandboxes";

/** Shortened from `sbx ls --json`, sbx v0.55.0. */
const LS_JSON = JSON.stringify([
  {
    name: "repo-main-k3f9",
    id: "6c8c9567-2f3b-423d-8249-a4bf7cb59468",
    agent: "shell",
    status: "running",
    workspaces: ["/repo"],
  },
  { name: "other", id: "44c9acab-aa5f-4023-a3ba-98af1c8ef794", status: "stopped" },
]);

function fakeRun(stdout: string) {
  return vi.fn<RunCommand>(() => Promise.resolve({ stdout, stderr: "" }));
}

describe("listSandboxNames", () => {
  it("returns the names from sbx ls --json", async () => {
    const run = fakeRun(LS_JSON);

    expect(await listSandboxNames(run)).toEqual(new Set(["repo-main-k3f9", "other"]));
    expect(run).toHaveBeenCalledExactlyOnceWith("sbx", ["ls", "--json"], {
      timeout: SBX_TIMEOUT_MS,
    });
  });

  it("returns an empty set without sandboxes", async () => {
    expect(await listSandboxNames(fakeRun("[]\n"))).toEqual(new Set());
  });

  it("throws on output that is not a list of sandboxes", async () => {
    await expect(listSandboxNames(fakeRun("NAME  STATUS\n"))).rejects.toThrow(
      /sbx ls --json printed unexpected output/,
    );
    await expect(listSandboxNames(fakeRun('[{"id":"x"}]'))).rejects.toThrow(
      /sbx ls --json printed unexpected output/,
    );
  });

  it("passes on a failing sbx", async () => {
    const run = vi.fn<RunCommand>(() => Promise.reject(new Error("boom")));

    await expect(listSandboxNames(run)).rejects.toThrow("boom");
  });
});

describe("removeSandbox", () => {
  it("runs sbx rm --force with the name", async () => {
    const run = fakeRun("");

    await removeSandbox(run, "repo-main-k3f9");

    expect(run).toHaveBeenCalledExactlyOnceWith("sbx", ["rm", "--force", "repo-main-k3f9"], {
      timeout: SBX_TIMEOUT_MS,
    });
  });
});
