import { describe, expect, it } from "vitest";
import type { SandboxState } from "../archive-watch";
import { describeOrphanRemoval, goneSandboxes, selectOrphans } from "../orphan-hosts";

const NAME = "my-app-main-k3f9";
const OTHER = "other-app-main-x1y2";

function gone(
  hostStatus = "offline",
  serverId: string | null = "srv_1",
): Extract<SandboxState, { kind: "gone" }> {
  return { kind: "gone", registrationId: "reg_1", serverId, hostStatus };
}

const OTHER_STATES: SandboxState[] = [
  { kind: "active", workspaceId: "wks_b" },
  { kind: "stopped", status: "stopped" },
  { kind: "unreachable", reason: "sbx daemon stopped" },
  { kind: "state-lost", reason: "no workspace registry" },
  { kind: "creating" },
  {
    kind: "archived",
    workspaceId: "wks_a",
    archivedAt: "2026-12-06T13:56:29.816Z",
    cwd: "/repo",
    registrationId: "reg_1",
    serverId: "srv_1",
  },
];

describe("selectOrphans", () => {
  it("selects a host gone in this and the previous pass", () => {
    expect(selectOrphans(new Map([[NAME, gone()]]), new Set([NAME]))).toEqual([
      { sandboxName: NAME, registrationId: "reg_1", serverId: "srv_1" },
    ]);
  });

  it("keeps a host without server id", () => {
    expect(selectOrphans(new Map([[NAME, gone("offline", null)]]), new Set([NAME]))).toEqual([
      { sandboxName: NAME, registrationId: "reg_1", serverId: null },
    ]);
  });

  it("waits for a host that is still online (row 1)", () => {
    expect(selectOrphans(new Map([[NAME, gone("online")]]), new Set([NAME]))).toEqual([]);
  });

  it("waits for a host gone for the first time (row 2)", () => {
    expect(selectOrphans(new Map([[NAME, gone()]]), new Set())).toEqual([]);
    expect(selectOrphans(new Map([[NAME, gone()]]), new Set([OTHER]))).toEqual([]);
  });

  it.each(OTHER_STATES)("never selects a sandbox that is $kind", (state) => {
    expect(selectOrphans(new Map([[NAME, state]]), new Set([NAME]))).toEqual([]);
  });

  it("selects each sandbox on its own, in the order of the pass", () => {
    const result = new Map<string, SandboxState>([
      [OTHER, { ...gone(), registrationId: "reg_2" }],
      [NAME, gone()],
      ["third", gone()],
    ]);
    expect(
      selectOrphans(result, new Set([NAME, OTHER])).map((orphan) => orphan.sandboxName),
    ).toEqual([OTHER, NAME]);
  });
});

describe("goneSandboxes", () => {
  it("lists the gone sandboxes, whatever their host status", () => {
    const result = new Map<string, SandboxState>([
      [NAME, gone("online")],
      [OTHER, { kind: "active", workspaceId: "wks_b" }],
      ["third", gone()],
    ]);
    expect(goneSandboxes(result)).toEqual(new Set([NAME, "third"]));
  });
});

describe("describeOrphanRemoval", () => {
  it("describes a removed host with a notification that points to the settings", () => {
    expect(describeOrphanRemoval(NAME, { kind: "removed" })).toEqual({
      log: `${NAME}: host removed (sandbox gone)`,
      notification: {
        title: "Sandbox host removed",
        body: `${NAME}: the sandbox no longer exists, so its host was removed. Paseo still lists it; remove it in Settings → Hosts (Paseo bug #8862).`,
      },
    });
  });

  it("describes a failure without a notification", () => {
    expect(describeOrphanRemoval(NAME, { kind: "failed", reason: "boom" })).toEqual({
      log: `${NAME}: host removal failed (boom)`,
      notification: null,
    });
  });
});
