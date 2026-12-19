import { describe, expect, it } from "vitest";
import {
  type ArchiveWatchDeps,
  classify,
  classifyLocal,
  classifyRemote,
  createArchiveWatch,
  describeState,
  type HostList,
  parseRemoteOutput,
  parseSandboxList,
  reconcile,
  type RemoteRead,
  type SandboxHost,
  type SandboxList,
  type SandboxState,
  selectSandboxHosts,
} from "../archive-watch";

const NAME = "my-app-main-k3f9";
const HOST: SandboxHost = { sandboxName: NAME, serverId: "srv_1", hostStatus: "online" };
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
      row: "4a host not online",
      host: { ...HOST, hostStatus: "connecting" },
      expected: { kind: "unreachable", reason: "host connecting" },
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

  it("decides rows 1–4a without the sandbox and asks only for a running one", () => {
    expect(classifyLocal({ host: HOST, creating: false, list: RUNNING })).toBeNull();
    expect(classifyLocal({ host: HOST, creating: true, list: { ok: false, reason: "x" } })).toEqual(
      { kind: "creating" },
    );
    expect(
      classifyLocal({
        host: HOST,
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
      classifyRemote({ ...HOST, serverId: null }, remote([ARCHIVED_ENTRY], "srv_9")).kind,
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
        { serverId: "srv_1", status: "online", metadata: { "sbx-sandbox": NAME } },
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
      { sandboxName: "a", serverId: null, hostStatus: "unknown" },
      { sandboxName: "b", serverId: null, hostStatus: "unknown" },
      { sandboxName: "c", serverId: null, hostStatus: "unknown" },
    ]);
  });

  it("keeps the host status, unknown when missing or empty", () => {
    expect(
      selectSandboxHosts([
        { status: "offline", metadata: { "sbx-sandbox": "a" } },
        { status: "", metadata: { "sbx-sandbox": "b" } },
        { status: null, metadata: { "sbx-sandbox": "c" } },
      ]).map((host) => host.hostStatus),
    ).toEqual(["offline", "unknown", "unknown"]);
  });

  it("keeps one host per sandbox, preferring the first with a serverId", () => {
    expect(
      selectSandboxHosts([
        { serverId: null, status: "online", metadata: { "sbx-sandbox": NAME } },
        { serverId: "srv_1", status: "online", metadata: { "sbx-sandbox": NAME } },
        { serverId: "srv_2", status: "offline", metadata: { "sbx-sandbox": NAME } },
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

/** Lets every pending promise chain run to its next real wait. */
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** A `HostList` only used as a token; the fake `listSandboxHosts` records which one it got. */
function hostList(): HostList {
  return { list: () => Promise.reject(new Error("not used")) };
}

const OTHER = "other-app-main-x1y2";

interface FakeState {
  hosts: { ok: true; hosts: SandboxHost[] } | { ok: false; reason: string } | Error;
  list: SandboxList;
  remotes: Map<string, RemoteRead>;
  busy: Set<string>;
}

function fakeWatchDeps(initial: Partial<FakeState> = {}) {
  const state: FakeState = {
    hosts: { ok: true, hosts: [HOST] },
    list: RUNNING,
    remotes: new Map([[NAME, remote([ACTIVE_ENTRY])]]),
    busy: new Set(),
    ...initial,
  };
  const logs: string[] = [];
  const hostLists: HostList[] = [];
  const reads: string[] = [];
  let sbxCalls = 0;
  let sleeping: { resolve: () => void } | null = null;
  /** When set, `readSandbox` waits until `release` is called. */
  let gate: { promise: Promise<void>; release: () => void } | null = null;

  const deps: ArchiveWatchDeps = {
    listSandboxHosts: (hosts) => {
      hostLists.push(hosts);
      return state.hosts instanceof Error
        ? Promise.reject(state.hosts)
        : Promise.resolve(state.hosts);
    },
    listSandboxes: () => {
      sbxCalls += 1;
      return Promise.resolve(state.list);
    },
    readSandbox: async (name) => {
      reads.push(name);
      await gate?.promise;
      return state.remotes.get(name) ?? { kind: "failed", reason: "unknown sandbox" };
    },
    busySandboxes: () => state.busy,
    log: (message) => logs.push(message),
    sleep: (_ms, signal) =>
      new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
          reject(new Error("aborted"));
          return;
        }
        sleeping = { resolve };
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
  };

  return {
    deps,
    state,
    logs,
    hostLists,
    reads,
    sbxCalls: () => sbxCalls,
    sleeping: () => sleeping !== null,
    /** Ends the current sleep and lets the next pass run. */
    async wake() {
      const current = sleeping;
      sleeping = null;
      current?.resolve();
      await flush();
    },
    holdReads() {
      let release = () => {};
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      gate = { promise, release };
      return () => {
        gate = null;
        release();
      };
    },
  };
}

describe("reconcile", () => {
  it.each<[string, Partial<FakeState>, SandboxState]>([
    [
      "stopped",
      { list: { ok: true, status: new Map([[NAME, "stopped"]]) } },
      { kind: "stopped", status: "stopped" },
    ],
    ["gone", { list: { ok: true, status: new Map() } }, { kind: "gone" }],
    ["creating", { busy: new Set([NAME]) }, { kind: "creating" }],
    [
      "running, but its host is offline",
      { hosts: { ok: true, hosts: [{ ...HOST, hostStatus: "offline" }] } },
      { kind: "unreachable", reason: "host offline" },
    ],
    [
      "sbx ls failed",
      { list: { ok: false, reason: "sbx ls failed with exit code 1: x" } },
      { kind: "unreachable", reason: "sbx ls failed with exit code 1: x" },
    ],
  ])("does not ask a sandbox that is %s", async (_name, initial, expected) => {
    const fake = fakeWatchDeps(initial);

    expect(await reconcile(fake.deps, hostList())).toEqual(new Map([[NAME, expected]]));
    expect(fake.reads).toEqual([]);
  });

  it("asks only the running sandboxes, all in one sbx ls", async () => {
    const fake = fakeWatchDeps({
      hosts: {
        ok: true,
        hosts: [HOST, { sandboxName: OTHER, serverId: null, hostStatus: "online" }],
      },
      list: {
        ok: true,
        status: new Map([
          [NAME, "running"],
          [OTHER, "stopped"],
        ]),
      },
    });

    expect(await reconcile(fake.deps, hostList())).toEqual(
      new Map<string, SandboxState>([
        [NAME, { kind: "active", workspaceId: "wks_b" }],
        [OTHER, { kind: "stopped", status: "stopped" }],
      ]),
    );
    expect(fake.reads).toEqual([NAME]);
    expect(fake.sbxCalls()).toBe(1);
  });

  it("asks the sandboxes one after the other", async () => {
    const fake = fakeWatchDeps({
      hosts: {
        ok: true,
        hosts: [HOST, { sandboxName: OTHER, serverId: null, hostStatus: "online" }],
      },
      list: {
        ok: true,
        status: new Map([
          [NAME, "running"],
          [OTHER, "running"],
        ]),
      },
    });
    const release = fake.holdReads();

    const pass = reconcile(fake.deps, hostList());
    await flush();
    expect(fake.reads).toEqual([NAME]);

    release();
    await pass;
    expect(fake.reads).toEqual([NAME, OTHER]);
  });

  it("starts no further query once aborted", async () => {
    const fake = fakeWatchDeps({
      hosts: {
        ok: true,
        hosts: [HOST, { sandboxName: OTHER, serverId: null, hostStatus: "online" }],
      },
      list: {
        ok: true,
        status: new Map([
          [NAME, "running"],
          [OTHER, "running"],
        ]),
      },
    });
    const controller = new AbortController();
    const release = fake.holdReads();

    const pass = reconcile(fake.deps, hostList(), controller.signal);
    await flush();
    controller.abort();
    release();
    await pass;

    expect(fake.reads).toEqual([NAME]);
  });

  it("runs no sbx ls without hosts", async () => {
    const fake = fakeWatchDeps({ hosts: { ok: true, hosts: [] } });

    expect(await reconcile(fake.deps, hostList())).toEqual(new Map());
    expect(fake.sbxCalls()).toBe(0);
  });

  it("fails as a whole when the host list fails", async () => {
    const fake = fakeWatchDeps({ hosts: { ok: false, reason: "host list failed: boom" } });

    expect(await reconcile(fake.deps, hostList())).toEqual({ failed: "host list failed: boom" });
    expect(fake.sbxCalls()).toBe(0);
  });
});

describe("createArchiveWatch", () => {
  it("logs every sandbox in the first pass and only changes after that", async () => {
    const fake = fakeWatchDeps({
      hosts: {
        ok: true,
        hosts: [HOST, { sandboxName: OTHER, serverId: null, hostStatus: "online" }],
      },
      list: { ok: true, status: new Map([[NAME, "running"]]) },
    });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`, `${OTHER}: gone`]);

    await fake.wake();
    expect(fake.logs).toHaveLength(2);

    fake.state.remotes.set(NAME, ARCHIVED_REMOTE);
    await fake.wake();
    expect(fake.logs.slice(2)).toEqual([`${NAME}: archived (wks_a, 2026-12-06T13:56:29.816Z)`]);
  });

  it("logs a change of the detail alone", async () => {
    const fake = fakeWatchDeps({ list: { ok: false, reason: "sbx ls failed: a" } });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    fake.state.list = { ok: false, reason: "sbx ls failed: b" };
    await fake.wake();

    expect(fake.logs).toEqual([
      `${NAME}: unreachable (sbx ls failed: a)`,
      `${NAME}: unreachable (sbx ls failed: b)`,
    ]);
  });

  it("logs nothing for a pass without hosts", async () => {
    const fake = fakeWatchDeps({ hosts: { ok: true, hosts: [] } });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();

    expect(fake.logs).toEqual([]);
    expect(fake.sleeping()).toBe(true);
  });

  it("forgets a vanished host without logging and logs it anew when it returns", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    fake.state.hosts = { ok: true, hosts: [] };
    await fake.wake();
    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`]);

    fake.state.hosts = { ok: true, hosts: [HOST] };
    await fake.wake();
    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`, `${NAME}: active (wks_b)`]);
  });

  it("logs a failing host list once and keeps the known states", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    fake.state.hosts = { ok: false, reason: "host list failed: boom" };
    await fake.wake();
    await fake.wake();
    fake.state.hosts = { ok: true, hosts: [HOST] };
    await fake.wake();

    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`, "run failed: host list failed: boom"]);
  });

  it("logs a throwing pass and goes on", async () => {
    const fake = fakeWatchDeps({ hosts: new Error("unexpected") });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    expect(fake.logs).toEqual(["run failed: unexpected"]);

    fake.state.hosts = { ok: true, hosts: [HOST] };
    await fake.wake();
    expect(fake.logs).toEqual(["run failed: unexpected", `${NAME}: active (wks_b)`]);
  });

  it("ends while sleeping when the last client leaves", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const client = new AbortController();

    watch.attach(hostList(), client.signal);
    await flush();
    client.abort();
    await watch.idle();

    expect(fake.logs).toHaveLength(1);
    expect(fake.hostLists).toHaveLength(1);
  });

  it("logs nothing when the last client leaves during a query", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const client = new AbortController();
    const release = fake.holdReads();

    watch.attach(hostList(), client.signal);
    await flush();
    expect(fake.reads).toEqual([NAME]);
    client.abort();
    release();
    await watch.idle();

    expect(fake.logs).toEqual([]);
    expect(fake.sleeping()).toBe(false);
  });

  it("runs one loop for two clients and goes on with the one that stays", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const first = { hosts: hostList(), controller: new AbortController() };
    const second = { hosts: hostList(), controller: new AbortController() };

    watch.attach(first.hosts, first.controller.signal);
    await flush();
    watch.attach(second.hosts, second.controller.signal);
    await flush();
    expect(fake.hostLists).toEqual([first.hosts]);

    await fake.wake();
    expect(fake.hostLists).toEqual([first.hosts, second.hosts]);

    second.controller.abort();
    await fake.wake();
    expect(fake.hostLists).toEqual([first.hosts, second.hosts, first.hosts]);

    first.controller.abort();
    await watch.idle();
    await fake.wake();
    expect(fake.hostLists).toHaveLength(3);
    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`]);
  });

  it("starts a new loop on a later client and keeps the known states", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const first = new AbortController();

    watch.attach(hostList(), first.signal);
    await flush();
    first.abort();
    await watch.idle();

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    expect(fake.hostLists).toHaveLength(2);
    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`]);
  });

  it("does not overlap a new loop with a pass of the old one", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const first = new AbortController();
    const release = fake.holdReads();

    watch.attach(hostList(), first.signal);
    await flush();
    first.abort();
    watch.attach(hostList(), new AbortController().signal);
    await flush();
    expect(fake.hostLists).toHaveLength(1);

    release();
    await flush();
    expect(fake.hostLists).toHaveLength(2);
    expect(fake.logs).toEqual([`${NAME}: active (wks_b)`]);
  });

  it("drops a waiting new loop whose client left before the old one ended", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const first = new AbortController();
    const second = new AbortController();
    const release = fake.holdReads();

    watch.attach(hostList(), first.signal);
    await flush();
    first.abort();
    watch.attach(hostList(), second.signal);
    second.abort();
    release();
    await watch.idle();

    expect(fake.hostLists).toHaveLength(1);
    expect(fake.logs).toEqual([]);
  });

  it("stops with the plugin although clients are attached, and stays stopped", async () => {
    const fake = fakeWatchDeps();
    const stopped = new AbortController();
    const watch = createArchiveWatch(fake.deps, stopped.signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    stopped.abort();
    await watch.idle();
    await fake.wake();
    watch.attach(hostList(), new AbortController().signal);
    await flush();

    expect(fake.hostLists).toHaveLength(1);
    expect(fake.logs).toHaveLength(1);
  });

  it("logs nothing when the plugin stops during a query", async () => {
    const fake = fakeWatchDeps();
    const stopped = new AbortController();
    const watch = createArchiveWatch(fake.deps, stopped.signal);
    const release = fake.holdReads();

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    stopped.abort();
    release();
    await watch.idle();

    expect(fake.logs).toEqual([]);
  });

  it("ignores a client that is already gone", async () => {
    const fake = fakeWatchDeps();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), AbortSignal.abort());
    await flush();

    expect(fake.hostLists).toEqual([]);
  });
});
