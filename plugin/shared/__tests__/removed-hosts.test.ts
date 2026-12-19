import { describe, expect, it } from "vitest";
import { describeHostToRemove, hostsToRemove, type RemovedHost } from "../removed-hosts";

const A: RemovedHost = { sandboxName: "a", serverId: "srv_a", removedAt: "2026-12-19T10:00:00Z" };
const B: RemovedHost = { sandboxName: "b", serverId: "srv_b", removedAt: "2026-12-19T11:00:00Z" };

describe("hostsToRemove", () => {
  it("keeps the removed hosts this app still lists, in their order", () => {
    expect(hostsToRemove([A, B], new Set(["srv_b", "srv_x", "srv_a"]))).toEqual([A, B]);
    expect(hostsToRemove([A, B], new Set(["srv_b"]))).toEqual([B]);
    expect(hostsToRemove([A, B], new Set())).toEqual([]);
  });
});

describe("describeHostToRemove", () => {
  it("names the sandbox", () => {
    expect(describeHostToRemove(A)).toBe("Remove host a");
  });
});
