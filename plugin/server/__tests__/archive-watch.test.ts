import { describe, expect, it } from "vitest";
import {
  classify,
  classifyLocal,
  classifyRemote,
  describeState,
  parseRemoteOutput,
  parseSandboxList,
  type RemoteRead,
  type SandboxHost,
  type SandboxList,
  type SandboxState,
  selectSandboxHosts,
} from "../archive-watch";

const NAME = "my-app-main-k3f9";
const HOST: SandboxHost = { sandboxName: NAME, serverId: "srv_1" };
const RUNNING: SandboxList = { ok: true, status: new Map([[NAME, "running"]]) };

function entry(
  workspaceId: string,
  archivedAt: string | null,
  marker: unknown = { role: "sandbox", sandbox: NAME },
): Record<string, unknown> {
  return { workspaceId, archivedAt, cwd: "/repo", metadata: { "paseo-sbx": marker } };
}

const ARCHIVED_ENTRY = entry("wks_a", "2026-12-06T13:56:29.816Z");
const ACTIVE_ENTRY = entry("wks_b", null);

function remote(entries: unknown[], serverId: string | null = "srv_1"): RemoteRead {
  return { kind: "ok", serverId, registry: JSON.stringify(entries) };
}

/** A registry that would yield `archived` if no earlier row of the table decided. */
const ARCHIVED_REMOTE = remote([ARCHIVED_ENTRY]);

describe("decision table", () => {
  const rows: {
    row: string;
    creating?: boolean;
    list?: SandboxList;
    remote?: RemoteRead;
    host?: SandboxHost;
    expected: SandboxState;
  }[] = [
    { row: "1 creating", creating: true, expected: { kind: "creating" } },
    {
      row: "2 sbx ls failed",
      list: { ok: false, reason: "sbx ls failed with exit code 1: not logged in" },
      expected: { kind: "unreachable", reason: "sbx ls failed with exit code 1: not logged in" },
    },
    { row: "3 gone", list: { ok: true, status: new Map() }, expected: { kind: "gone" } },
    {
      row: "4 stopped",
      list: { ok: true, status: new Map([[NAME, "stopped"]]) },
      expected: { kind: "stopped", status: "stopped" },
    },
    {
      row: "5 ssh failed",
      remote: { kind: "failed", reason: "ssh exit 255: connection refused" },
      expected: { kind: "unreachable", reason: "ssh exit 255: connection refused" },
    },
    {
      row: "6 no registry",
      remote: { kind: "no-registry" },
      expected: { kind: "state-lost", reason: "no workspace registry" },
    },
    {
      row: "7 registry not an array",
      remote: { kind: "ok", serverId: "srv_1", registry: '{"workspaces":[]}' },
      expected: { kind: "unreachable", reason: "workspace registry not readable" },
    },
    {
      row: "8 daemon id changed",
      remote: remote([ARCHIVED_ENTRY], "srv_2"),
      expected: { kind: "state-lost", reason: "daemon id srv_2 != host srv_1" },
    },
    {
      row: "9 no marked entry",
      remote: remote([
        entry("wks_x", "2026-12-06T00:00:00Z", { role: "sandbox", sandbox: "other" }),
      ]),
      expected: { kind: "state-lost", reason: "no workspace marked for this sandbox" },
    },
    {
      row: "10 active",
      remote: remote([ACTIVE_ENTRY]),
      expected: { kind: "active", workspaceId: "wks_b" },
    },
    {
      row: "11 archived",
      remote: ARCHIVED_REMOTE,
      expected: { kind: "archived", workspaceId: "wks_a", archivedAt: "2026-12-06T13:56:29.816Z" },
    },
  ];

  it.each(rows)(
    "row $row",
    ({ creating = false, list = RUNNING, remote: read, host = HOST, expected }) => {
      expect(classify({ host, creating, list, remote: read ?? ARCHIVED_REMOTE })).toEqual(expected);
    },
  );

  it("decides rows 1–4 without the sandbox and asks only for a running one", () => {
    expect(classifyLocal({ sandboxName: NAME, creating: false, list: RUNNING })).toBeNull();
    expect(
      classifyLocal({ sandboxName: NAME, creating: true, list: { ok: false, reason: "x" } }),
    ).toEqual({ kind: "creating" });
    expect(
      classifyLocal({
        sandboxName: NAME,
        creating: false,
        list: { ok: true, status: new Map([[NAME, "paused"]]) },
      }),
    ).toEqual({ kind: "stopped", status: "paused" });
  });
});

describe("classifyRemote", () => {
  it("is active while one of several marked workspaces is not archived", () => {
    expect(classifyRemote(HOST, remote([ARCHIVED_ENTRY, ACTIVE_ENTRY]))).toEqual({
      kind: "active",
      workspaceId: "wks_b",
    });
  });

  it("is archived when all marked workspaces are archived, reporting the first", () => {
    const later = entry("wks_c", "2026-12-07T00:00:00Z");
    expect(classifyRemote(HOST, remote([ARCHIVED_ENTRY, later]))).toEqual({
      kind: "archived",
      workspaceId: "wks_a",
      archivedAt: "2026-12-06T13:56:29.816Z",
    });
  });

  it("ignores entries of other sandboxes, unmarked entries and terminal workspaces", () => {
    const others = [
      entry("wks_other", null, { role: "sandbox", sandbox: "other-sandbox" }),
      { workspaceId: "wks_plain", archivedAt: null, metadata: {} },
      { workspaceId: "wks_nometa", archivedAt: null },
      entry("wks_terminal", null, { role: "terminal", sandbox: NAME }),
      entry("wks_string", null, "sandbox"),
      { archivedAt: null, metadata: { "paseo-sbx": { role: "sandbox", sandbox: NAME } } },
      "garbage",
      null,
    ];
    expect(classifyRemote(HOST, remote([...others, ARCHIVED_ENTRY]))).toEqual({
      kind: "archived",
      workspaceId: "wks_a",
      archivedAt: "2026-12-06T13:56:29.816Z",
    });
    expect(classifyRemote(HOST, remote(others))).toEqual({
      kind: "state-lost",
      reason: "no workspace marked for this sandbox",
    });
  });

  it("treats a missing or empty archivedAt as active", () => {
    const missing = {
      workspaceId: "wks_m",
      metadata: { "paseo-sbx": { role: "sandbox", sandbox: NAME } },
    };
    expect(classifyRemote(HOST, remote([missing]))).toEqual({
      kind: "active",
      workspaceId: "wks_m",
    });
    expect(classifyRemote(HOST, remote([entry("wks_e", "")]))).toEqual({
      kind: "active",
      workspaceId: "wks_e",
    });
  });

  it("does not compare daemon ids when one of them is unknown", () => {
    expect(classifyRemote(HOST, remote([ARCHIVED_ENTRY], null)).kind).toBe("archived");
    expect(
      classifyRemote({ sandboxName: NAME, serverId: null }, remote([ARCHIVED_ENTRY], "srv_9")).kind,
    ).toBe("archived");
  });

  it("is unreachable for a registry that is no JSON", () => {
    expect(classifyRemote(HOST, { kind: "ok", serverId: "srv_1", registry: "[{" })).toEqual({
      kind: "unreachable",
      reason: "workspace registry not readable",
    });
  });
});

describe("selectSandboxHosts", () => {
  it("keeps marked hosts and drops others", () => {
    expect(
      selectSandboxHosts([
        { serverId: "srv_1", metadata: { "sbx-sandbox": NAME } },
        { serverId: "srv_2", metadata: { other: "x" } },
        { serverId: "srv_3", metadata: { "sbx-sandbox": "" } },
        { serverId: "srv_4" },
        { serverId: "srv_5", metadata: null },
      ]),
    ).toEqual([HOST]);
  });

  it("maps a missing or empty serverId to null", () => {
    expect(
      selectSandboxHosts([
        { metadata: { "sbx-sandbox": "a" } },
        { serverId: "", metadata: { "sbx-sandbox": "b" } },
        { serverId: null, metadata: { "sbx-sandbox": "c" } },
      ]),
    ).toEqual([
      { sandboxName: "a", serverId: null },
      { sandboxName: "b", serverId: null },
      { sandboxName: "c", serverId: null },
    ]);
  });

  it("keeps one host per sandbox, preferring the first with a serverId", () => {
    expect(
      selectSandboxHosts([
        { serverId: null, metadata: { "sbx-sandbox": NAME } },
        { serverId: "srv_1", metadata: { "sbx-sandbox": NAME } },
        { serverId: "srv_2", metadata: { "sbx-sandbox": NAME } },
      ]),
    ).toEqual([HOST]);
  });
});

describe("parseSandboxList", () => {
  it("maps name to status", () => {
    const json = JSON.stringify([
      { name: "a", status: "running", agent: "claude" },
      { name: "b", status: "stopped" },
      { name: "c" },
      { status: "running" },
      "garbage",
    ]);
    expect(parseSandboxList(json)).toEqual(
      new Map([
        ["a", "running"],
        ["b", "stopped"],
      ]),
    );
  });

  it("returns null for broken JSON and non-arrays", () => {
    expect(parseSandboxList("[{")).toBeNull();
    expect(parseSandboxList('{"sandboxes":[]}')).toBeNull();
    expect(parseSandboxList("")).toBeNull();
  });

  it("returns an empty map for an empty array", () => {
    expect(parseSandboxList("[]")).toEqual(new Map());
  });
});

describe("parseRemoteOutput", () => {
  it("splits the server id from the registry", () => {
    expect(parseRemoteOutput('server-id srv_1\n[{"a":1}]\n')).toEqual({
      serverId: "srv_1",
      registry: '[{"a":1}]\n',
    });
  });

  it("returns a null server id when the file is missing", () => {
    expect(parseRemoteOutput("server-id \n[]")).toEqual({ serverId: null, registry: "[]" });
  });

  it("returns a null server id when the first line is not the marker", () => {
    expect(parseRemoteOutput("[]")).toEqual({ serverId: null, registry: "" });
  });
});

describe("describeState", () => {
  it.each<[SandboxState, string]>([
    [
      { kind: "archived", workspaceId: "wks_a", archivedAt: "2026-12-06T13:56:29Z" },
      `${NAME}: archived (wks_a, 2026-12-06T13:56:29Z)`,
    ],
    [{ kind: "active", workspaceId: "wks_b" }, `${NAME}: active (wks_b)`],
    [{ kind: "stopped", status: "stopped" }, `${NAME}: stopped (stopped)`],
    [{ kind: "gone" }, `${NAME}: gone`],
    [{ kind: "creating" }, `${NAME}: creating`],
    [{ kind: "unreachable", reason: "ssh exit 255: x" }, `${NAME}: unreachable (ssh exit 255: x)`],
    [
      { kind: "state-lost", reason: "no workspace registry" },
      `${NAME}: state-lost (no workspace registry)`,
    ],
  ])("describes %j", (state, expected) => {
    expect(describeState(NAME, state)).toBe(expected);
  });
});
