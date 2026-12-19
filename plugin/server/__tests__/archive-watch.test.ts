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
  parseDaemonStatus,
  parseSandboxList,
  reconcile,
  type RemoteRead,
  type SandboxHost,
  type SandboxList,
  type SandboxState,
  selectSandboxHosts,
} from "../archive-watch";
import type { CloneCheck, Presence } from "../sandbox-removal";

const NAME = "my-app-main-k3f9";
const HOST: SandboxHost = {
  sandboxName: NAME,
  registrationId: "reg_1",
  serverId: "srv_1",
  hostStatus: "online",
};
/** The state of `HOST` once its sandbox is gone. */
const GONE: SandboxState = {
  kind: "gone",
  registrationId: "reg_1",
  serverId: "srv_1",
  hostStatus: "online",
};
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
    { row: "3 gone", list: { ok: true, status: new Map() }, expected: GONE },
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
      expected: {
        kind: "archived",
        workspaceId: "wks_a",
        archivedAt: "2026-12-06T13:56:29.816Z",
        cwd: "/repo",
        registrationId: "reg_1",
        serverId: "srv_1",
      },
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
      cwd: "/repo",
      registrationId: "reg_1",
      serverId: "srv_1",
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
      cwd: "/repo",
      registrationId: "reg_1",
      serverId: "srv_1",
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
        {
          registrationId: "reg_1",
          serverId: "srv_1",
          status: "online",
          metadata: { "sbx-sandbox": NAME },
        },
        { registrationId: "reg_2", serverId: "srv_2", metadata: { other: "x" } },
        { registrationId: "reg_3", serverId: "srv_3", metadata: { "sbx-sandbox": "" } },
        { registrationId: "reg_4", serverId: "srv_4" },
        { registrationId: "reg_5", serverId: "srv_5", metadata: null },
      ]),
    ).toEqual([HOST]);
  });

  it("maps a missing or empty serverId to null", () => {
    expect(
      selectSandboxHosts([
        { registrationId: "reg_6", metadata: { "sbx-sandbox": "a" } },
        { registrationId: "reg_7", serverId: "", metadata: { "sbx-sandbox": "b" } },
        { registrationId: "reg_8", serverId: null, metadata: { "sbx-sandbox": "c" } },
      ]),
    ).toEqual([
      { sandboxName: "a", registrationId: "reg_6", serverId: null, hostStatus: "unknown" },
      { sandboxName: "b", registrationId: "reg_7", serverId: null, hostStatus: "unknown" },
      { sandboxName: "c", registrationId: "reg_8", serverId: null, hostStatus: "unknown" },
    ]);
  });

  it("keeps the host status, unknown when missing or empty", () => {
    expect(
      selectSandboxHosts([
        { registrationId: "reg_9", status: "offline", metadata: { "sbx-sandbox": "a" } },
        { registrationId: "reg_10", status: "", metadata: { "sbx-sandbox": "b" } },
        { registrationId: "reg_11", status: null, metadata: { "sbx-sandbox": "c" } },
      ]).map((host) => host.hostStatus),
    ).toEqual(["offline", "unknown", "unknown"]);
  });

  it("keeps one host per sandbox, preferring the first with a serverId", () => {
    expect(
      selectSandboxHosts([
        {
          registrationId: "reg_12",
          serverId: null,
          status: "online",
          metadata: { "sbx-sandbox": NAME },
        },
        {
          registrationId: "reg_1",
          serverId: "srv_1",
          status: "online",
          metadata: { "sbx-sandbox": NAME },
        },
        {
          registrationId: "reg_14",
          serverId: "srv_2",
          status: "offline",
          metadata: { "sbx-sandbox": NAME },
        },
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

describe("parseDaemonStatus", () => {
  it("reads running and any other status", () => {
    expect(parseDaemonStatus('{"status": "running", "socket": "/s", "logs": "/l"}')).toEqual({
      running: true,
    });
    expect(parseDaemonStatus('{"status": "stopped", "socket": "/s"}')).toEqual({
      running: false,
      status: "stopped",
    });
  });

  it("returns null without a string status", () => {
    expect(parseDaemonStatus("")).toBeNull();
    expect(parseDaemonStatus("{")).toBeNull();
    expect(parseDaemonStatus('[{"status": "running"}]')).toBeNull();
    expect(parseDaemonStatus('{"status": true}')).toBeNull();
    expect(parseDaemonStatus("{}")).toBeNull();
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
      {
        kind: "archived",
        workspaceId: "wks_a",
        archivedAt: "2026-12-06T13:56:29Z",
        cwd: "/repo",
        registrationId: "reg_1",
        serverId: "srv_1",
      },
      `${NAME}: archived (wks_a, 2026-12-06T13:56:29Z)`,
    ],
    [{ kind: "active", workspaceId: "wks_b" }, `${NAME}: active (wks_b)`],
    [{ kind: "stopped", status: "stopped" }, `${NAME}: stopped (stopped)`],
    [GONE, `${NAME}: gone`],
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

/**
 * A `HostList` used as a token, since the fake `listSandboxHosts` records which one it got; it
 * records the hosts removed through it.
 */
function hostList(removed: string[] = []): HostList {
  return {
    list: () => Promise.reject(new Error("not used")),
    remove: (registrationId) => {
      removed.push(registrationId);
      return Promise.resolve();
    },
  };
}

const OTHER = "other-app-main-x1y2";
const HEAD_COMMIT = "0123456789abcdef0123456789abcdef01234567";

interface FakeState {
  hosts: { ok: true; hosts: SandboxHost[] } | { ok: false; reason: string } | Error;
  list: SandboxList;
  remotes: Map<string, RemoteRead>;
  busy: Set<string>;
  removal: {
    remote: Presence;
    clone: CloneCheck;
    fetch: { ok: true } | { ok: false; reason: string };
    commit: Presence;
    remove: { ok: true } | { ok: false; reason: string };
  };
  notify: { status: string } | Error;
  hostRemoved: Error | null;
}

function fakeWatchDeps(initial: Partial<FakeState> = {}) {
  const state: FakeState = {
    hosts: { ok: true, hosts: [HOST] },
    list: RUNNING,
    remotes: new Map([[NAME, remote([ACTIVE_ENTRY])]]),
    busy: new Set(),
    removal: {
      remote: { kind: "present" },
      clone: { kind: "clean", head: HEAD_COMMIT },
      fetch: { ok: true },
      commit: { kind: "present" },
      remove: { ok: true },
    },
    notify: { status: "sent" },
    hostRemoved: null,
    ...initial,
  };
  const logs: string[] = [];
  const hostLists: HostList[] = [];
  const reads: string[] = [];
  /** The removal steps in the order they ran, e.g. `fetch my-app-main-k3f9`. */
  const steps: string[] = [];
  const notifications: { title: string; body: string; key: string; open?: unknown }[] = [];
  const removedHosts: { sandboxName: string; serverId: string }[] = [];
  let sbxCalls = 0;
  let sleeping: { resolve: () => void } | null = null;
  /** When set, `readSandbox` waits until `release` is called. */
  let gate: { promise: Promise<void>; release: () => void } | null = null;
  /** When set, `fetchSandbox` waits until `release` is called. */
  let fetchGate: Promise<void> | null = null;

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
    removal: {
      hasSandboxRemote: (_cwd, name) => {
        steps.push(`remote ${name}`);
        return Promise.resolve(state.removal.remote);
      },
      checkClone: (name) => {
        steps.push(`clone ${name}`);
        return Promise.resolve(state.removal.clone);
      },
      fetchSandbox: async (_cwd, name) => {
        steps.push(`fetch ${name}`);
        await fetchGate;
        steps.push(`fetched ${name}`);
        return state.removal.fetch;
      },
      hasCommit: () => Promise.resolve(state.removal.commit),
      removeSandbox: (_cwd, name) => {
        steps.push(`rm ${name}`);
        return Promise.resolve(state.removal.remove);
      },
    },
    notify: (notification) => {
      notifications.push(notification);
      return state.notify instanceof Error
        ? Promise.reject(state.notify)
        : Promise.resolve(state.notify);
    },
    hostRemoved: (host) => {
      removedHosts.push(host);
      return state.hostRemoved === null ? Promise.resolve() : Promise.reject(state.hostRemoved);
    },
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
    steps,
    notifications,
    removedHosts,
    sbxCalls: () => sbxCalls,
    sleeping: () => sleeping !== null,
    /** Ends the current sleep and lets the next pass run. */
    async wake() {
      const current = sleeping;
      sleeping = null;
      current?.resolve();
      await flush();
    },
    holdFetch() {
      let release = () => {};
      fetchGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        fetchGate = null;
        release();
      };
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
    ["gone", { list: { ok: true, status: new Map() } }, GONE],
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
        hosts: [
          HOST,
          { sandboxName: OTHER, registrationId: "reg_2", serverId: null, hostStatus: "online" },
        ],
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
        hosts: [
          HOST,
          { sandboxName: OTHER, registrationId: "reg_2", serverId: null, hostStatus: "online" },
        ],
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
        hosts: [
          HOST,
          { sandboxName: OTHER, registrationId: "reg_2", serverId: null, hostStatus: "online" },
        ],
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
        hosts: [
          HOST,
          { sandboxName: OTHER, registrationId: "reg_2", serverId: null, hostStatus: "online" },
        ],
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
    expect(fake.logs.slice(2)).toEqual([
      `${NAME}: archived (wks_a, 2026-12-06T13:56:29.816Z)`,
      `${NAME}: removed (commits in refs/sandboxes/${NAME}/*)`,
    ]);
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

describe("removal in the watch", () => {
  const REMOVED = `${NAME}: removed (commits in refs/sandboxes/${NAME}/*)`;
  const OTHER_HOST: SandboxHost = {
    sandboxName: OTHER,
    registrationId: "reg_2",
    serverId: null,
    hostStatus: "online",
  };

  function archivedFake(initial: Partial<FakeState> = {}) {
    return fakeWatchDeps({ remotes: new Map([[NAME, ARCHIVED_REMOTE]]), ...initial });
  }

  it.each<[string, Partial<FakeState>]>([
    ["active", {}],
    ["stopped", { list: { ok: true, status: new Map([[NAME, "stopped"]]) } }],
    ["gone", { list: { ok: true, status: new Map() } }],
    ["unreachable", { remotes: new Map([[NAME, { kind: "failed", reason: "ssh failed" }]]) }],
    ["state-lost", { remotes: new Map([[NAME, { kind: "no-registry" }]]) }],
    ["creating", { busy: new Set([NAME]) }],
    [
      "unreachable, with an archived registry behind an offline host",
      {
        hosts: { ok: true, hosts: [{ ...HOST, hostStatus: "offline" }] },
        remotes: new Map([[NAME, ARCHIVED_REMOTE]]),
      },
    ],
  ])("runs no removal step for a sandbox that is %s", async (_name, initial) => {
    const fake = fakeWatchDeps(initial);
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();

    expect(fake.steps).toEqual([]);
    expect(removed).toEqual([]);
    expect(fake.notifications).toEqual([]);
  });

  it("removes an archived sandbox and its host after logging the state", async () => {
    const fake = archivedFake();
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();

    expect(fake.logs).toEqual([`${NAME}: archived (wks_a, 2026-12-06T13:56:29.816Z)`, REMOVED]);
    expect(fake.steps).toEqual([
      `remote ${NAME}`,
      `clone ${NAME}`,
      `fetch ${NAME}`,
      `fetched ${NAME}`,
      `rm ${NAME}`,
    ]);
    expect(removed).toEqual(["reg_1"]);
    expect(fake.notifications).toEqual([
      {
        title: "Sandbox removed",
        body: `${NAME}: its commits are in refs/sandboxes/${NAME}/*. Paseo still lists its host; remove it in Settings → Hosts (Paseo bug #8862).`,
        key: `removal-${NAME}`,
        open: { type: "screen", screenId: "host-settings" },
      },
    ]);
    expect(fake.removedHosts).toEqual([{ sandboxName: NAME, serverId: "srv_1" }]);
  });

  it("remembers no host that never connected", async () => {
    const fake = archivedFake({ hosts: { ok: true, hosts: [{ ...HOST, serverId: null }] } });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();

    expect(fake.logs.at(-1)).toBe(REMOVED);
    expect(fake.removedHosts).toEqual([]);
  });

  it("still notifies when remembering the removed host fails", async () => {
    const fake = archivedFake({ hostRemoved: new Error("disk full") });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();

    expect(fake.logs.slice(1)).toEqual([
      REMOVED,
      `remembering the removed host of ${NAME} failed: disk full`,
    ]);
    expect(fake.notifications.map((notification) => notification.title)).toEqual([
      "Sandbox removed",
    ]);
  });

  it("opens nothing on a tap of a kept or failed notification", async () => {
    const fake = archivedFake();
    fake.state.removal.clone = { kind: "dirty" };
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();

    expect(fake.notifications[0]).not.toHaveProperty("open");
  });

  it("removes two archived sandboxes one after the other", async () => {
    const fake = archivedFake({
      hosts: { ok: true, hosts: [HOST, OTHER_HOST] },
      list: {
        ok: true,
        status: new Map([
          [NAME, "running"],
          [OTHER, "running"],
        ]),
      },
      remotes: new Map([
        [NAME, ARCHIVED_REMOTE],
        [
          OTHER,
          remote([entry("wks_o", "2026-12-07T00:00:00Z", { role: "sandbox", sandbox: OTHER })]),
        ],
      ]),
    });
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const release = fake.holdFetch();

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    expect(fake.steps).toEqual([`remote ${NAME}`, `clone ${NAME}`, `fetch ${NAME}`]);

    release();
    await flush();
    expect(fake.steps).toEqual([
      `remote ${NAME}`,
      `clone ${NAME}`,
      `fetch ${NAME}`,
      `fetched ${NAME}`,
      `rm ${NAME}`,
      `remote ${OTHER}`,
      `clone ${OTHER}`,
      `fetch ${OTHER}`,
      `fetched ${OTHER}`,
      `rm ${OTHER}`,
    ]);
    expect(removed).toEqual(["reg_1", "reg_2"]);
  });

  it("starts no second removal after an abort during the first", async () => {
    const fake = archivedFake({
      hosts: { ok: true, hosts: [HOST, OTHER_HOST] },
      list: {
        ok: true,
        status: new Map([
          [NAME, "running"],
          [OTHER, "running"],
        ]),
      },
      remotes: new Map([
        [NAME, ARCHIVED_REMOTE],
        [
          OTHER,
          remote([entry("wks_o", "2026-12-07T00:00:00Z", { role: "sandbox", sandbox: OTHER })]),
        ],
      ]),
    });
    const removed: string[] = [];
    const client = new AbortController();
    const removeSandbox = fake.deps.removal.removeSandbox;
    fake.deps.removal.removeSandbox = async (cwd, name) => {
      const result = await removeSandbox(cwd, name);
      client.abort();
      return result;
    };
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), client.signal);
    await watch.idle();

    expect(removed).toEqual(["reg_1"]);
    expect(fake.steps.filter((step) => step.endsWith(OTHER))).toEqual([]);
    expect(fake.logs.at(-1)).toBe(REMOVED);
  });

  it("reports a kept sandbox once and again when the reason changes", async () => {
    const fake = archivedFake();
    fake.state.removal.clone = { kind: "dirty" };
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    await fake.wake();
    expect(fake.logs.slice(1)).toEqual([`${NAME}: kept (uncommitted changes)`]);
    expect(fake.notifications).toEqual([
      {
        title: "Sandbox not removed",
        body: `${NAME}: uncommitted changes. Commit or discard the changes in the sandbox, or remove it with: sbx rm --force ${NAME}`,
        key: `removal-${NAME}`,
      },
    ]);
    expect(fake.steps.filter((step) => step.startsWith("clone"))).toHaveLength(2);

    fake.state.removal.clone = { kind: "detached" };
    await fake.wake();
    expect(fake.logs.slice(1)).toEqual([
      `${NAME}: kept (uncommitted changes)`,
      `${NAME}: kept (detached HEAD)`,
    ]);
    expect(fake.notifications).toHaveLength(2);
    expect(removed).toEqual([]);
    expect(fake.steps.filter((step) => step.startsWith("rm"))).toEqual([]);
  });

  it("removes a kept sandbox in a later pass", async () => {
    const fake = archivedFake();
    fake.state.removal.clone = { kind: "dirty" };
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    fake.state.removal.clone = { kind: "clean", head: HEAD_COMMIT };
    await fake.wake();

    expect(fake.logs.slice(1)).toEqual([`${NAME}: kept (uncommitted changes)`, REMOVED]);
    expect(fake.notifications.map((notification) => notification.title)).toEqual([
      "Sandbox not removed",
      "Sandbox removed",
    ]);
    expect(removed).toEqual(["reg_1"]);
  });

  it("starts no removal and logs nothing after an abort during the fetch", async () => {
    const fake = archivedFake();
    const removed: string[] = [];
    const client = new AbortController();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const release = fake.holdFetch();

    watch.attach(hostList(removed), client.signal);
    await flush();
    client.abort();
    release();
    await watch.idle();

    expect(fake.steps).toEqual([
      `remote ${NAME}`,
      `clone ${NAME}`,
      `fetch ${NAME}`,
      `fetched ${NAME}`,
    ]);
    expect(removed).toEqual([]);
    expect(fake.logs).toEqual([`${NAME}: archived (wks_a, 2026-12-06T13:56:29.816Z)`]);
  });

  it("goes on after a removal step throws", async () => {
    const fake = archivedFake();
    fake.deps.removal.checkClone = () => Promise.reject(new Error("unexpected"));
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    expect(fake.logs.slice(1)).toEqual([`${NAME}: removal failed (unexpected)`]);
    expect(fake.sleeping()).toBe(true);

    fake.deps.removal.checkClone = () => Promise.resolve({ kind: "clean", head: HEAD_COMMIT });
    await fake.wake();
    expect(fake.logs.slice(1)).toEqual([`${NAME}: removal failed (unexpected)`, REMOVED]);
  });

  it("reports a failed host removal", async () => {
    const fake = archivedFake();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const hosts: HostList = { ...hostList(), remove: () => Promise.reject(new Error("gone")) };

    watch.attach(hosts, new AbortController().signal);
    await flush();

    expect(fake.logs.slice(1)).toEqual([`${NAME}: removal failed (host removal failed: gone)`]);
    expect(fake.notifications.map((notification) => notification.title)).toEqual([
      "Sandbox removal failed",
    ]);
  });

  it("forgets the outcome of a vanished host", async () => {
    const fake = archivedFake();
    fake.state.removal.clone = { kind: "dirty" };
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    fake.state.hosts = { ok: true, hosts: [] };
    await fake.wake();
    fake.state.hosts = { ok: true, hosts: [HOST] };
    await fake.wake();

    expect(fake.notifications).toHaveLength(2);
  });

  it("keeps the outcome while a pass fails as a whole", async () => {
    const fake = archivedFake();
    fake.state.removal.clone = { kind: "dirty" };
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    fake.state.hosts = { ok: false, reason: "host list failed: boom" };
    await fake.wake();
    fake.state.hosts = { ok: true, hosts: [HOST] };
    await fake.wake();

    expect(fake.notifications).toHaveLength(1);
  });

  it.each<[string, { status: string } | Error, string]>([
    ["not shown", { status: "rate_limited" }, `notification for ${NAME} not shown: rate_limited`],
    ["failing", new Error("no client"), `notification for ${NAME} failed: no client`],
  ])("logs a notification that is %s", async (_name, notify, line) => {
    const fake = archivedFake({ notify });
    fake.state.removal.clone = { kind: "dirty" };
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();

    expect(fake.logs.slice(1)).toEqual([`${NAME}: kept (uncommitted changes)`, line]);
  });
});

describe("orphaned hosts in the watch", () => {
  const OFFLINE: SandboxHost = { ...HOST, hostStatus: "offline" };
  const OTHER_OFFLINE: SandboxHost = {
    sandboxName: OTHER,
    registrationId: "reg_2",
    serverId: "srv_2",
    hostStatus: "offline",
  };
  const NO_SANDBOXES: SandboxList = { ok: true, status: new Map() };
  const HOST_REMOVED = `${NAME}: host removed (sandbox gone)`;

  function goneFake(initial: Partial<FakeState> = {}) {
    return fakeWatchDeps({
      hosts: { ok: true, hosts: [OFFLINE] },
      list: NO_SANDBOXES,
      ...initial,
    });
  }

  it("removes a host gone in two passes in a row, remembers it and notifies", async () => {
    const fake = goneFake();
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    expect(fake.logs).toEqual([`${NAME}: gone`]);
    expect(removed).toEqual([]);

    await fake.wake();
    expect(removed).toEqual(["reg_1"]);
    expect(fake.logs).toEqual([`${NAME}: gone`, HOST_REMOVED]);
    expect(fake.removedHosts).toEqual([{ sandboxName: NAME, serverId: "srv_1" }]);
    expect(fake.notifications).toEqual([
      {
        title: "Sandbox host removed",
        body: `${NAME}: the sandbox no longer exists, so its host was removed. Paseo still lists it; remove it in Settings → Hosts (Paseo bug #8862).`,
        key: `orphan-${NAME}`,
        open: { type: "screen", screenId: "host-settings" },
      },
    ]);
    expect(fake.steps).toEqual([]);
  });

  it.each<[string, Partial<FakeState>]>([
    ["active", { hosts: { ok: true, hosts: [HOST] }, list: RUNNING }],
    ["stopped", { list: { ok: true, status: new Map([[NAME, "stopped"]]) } }],
    ["unreachable", { list: { ok: false, reason: "sbx daemon stopped" } }],
    [
      "state-lost",
      {
        hosts: { ok: true, hosts: [HOST] },
        list: RUNNING,
        remotes: new Map([[NAME, { kind: "no-registry" }]]),
      },
    ],
    ["creating", { busy: new Set([NAME]) }],
    [
      "archived",
      {
        hosts: { ok: true, hosts: [HOST] },
        list: RUNNING,
        remotes: new Map([[NAME, ARCHIVED_REMOTE]]),
        removal: {
          remote: { kind: "missing" },
          clone: { kind: "clean", head: HEAD_COMMIT },
          fetch: { ok: true },
          commit: { kind: "present" },
          remove: { ok: true },
        },
      },
    ],
    ["gone with an online host", { hosts: { ok: true, hosts: [HOST] } }],
  ])("never removes the host of a sandbox that is %s", async (_name, initial) => {
    const fake = goneFake(initial);
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    await fake.wake();
    await fake.wake();

    expect(removed).toEqual([]);
    expect(fake.removedHosts).toEqual([]);
    expect(fake.logs.filter((line) => line.includes("host remov"))).toEqual([]);
  });

  it("starts over when the sandbox is back in between", async () => {
    const fake = goneFake();
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    fake.state.list = { ok: true, status: new Map([[NAME, "stopped"]]) };
    await fake.wake();
    fake.state.list = NO_SANDBOXES;
    await fake.wake();
    expect(removed).toEqual([]);

    await fake.wake();
    expect(removed).toEqual(["reg_1"]);
  });

  it("does not count a pass that fails as a whole", async () => {
    const fake = goneFake();
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    fake.state.hosts = { ok: false, reason: "host list failed: boom" };
    await fake.wake();
    expect(removed).toEqual([]);

    fake.state.hosts = { ok: true, hosts: [OFFLINE] };
    await fake.wake();
    expect(removed).toEqual(["reg_1"]);
  });

  it("logs a failed removal once, without notification, and retries it", async () => {
    const fake = goneFake();
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    let fail = true;
    const hosts: HostList = {
      ...hostList(removed),
      remove: (registrationId) => {
        removed.push(registrationId);
        return fail ? Promise.reject(new Error("daemon busy")) : Promise.resolve();
      },
    };

    watch.attach(hosts, new AbortController().signal);
    await flush();
    await fake.wake();
    await fake.wake();
    expect(removed).toEqual(["reg_1", "reg_1"]);
    expect(fake.logs).toEqual([`${NAME}: gone`, `${NAME}: host removal failed (daemon busy)`]);
    expect(fake.notifications).toEqual([]);
    expect(fake.removedHosts).toEqual([]);

    fail = false;
    await fake.wake();
    expect(fake.logs.slice(2)).toEqual([HOST_REMOVED]);
    expect(fake.notifications).toHaveLength(1);
  });

  it("reports a removed host only once while the daemon still lists it", async () => {
    const fake = goneFake();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    await fake.wake();
    await fake.wake();

    expect(fake.logs).toEqual([`${NAME}: gone`, HOST_REMOVED]);
    expect(fake.notifications).toHaveLength(1);
  });

  it("forgets the outcome once the host is no longer listed", async () => {
    const fake = goneFake();
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    await fake.wake();
    fake.state.hosts = { ok: true, hosts: [] };
    await fake.wake();
    fake.state.hosts = { ok: true, hosts: [OFFLINE] };
    await fake.wake();
    await fake.wake();

    expect(fake.logs.filter((line) => line === HOST_REMOVED)).toHaveLength(2);
  });

  it("only logs a removed host the app never knew", async () => {
    const fake = goneFake({ hosts: { ok: true, hosts: [{ ...OFFLINE, serverId: null }] } });
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(removed), new AbortController().signal);
    await flush();
    await fake.wake();

    expect(removed).toEqual(["reg_1"]);
    expect(fake.logs).toEqual([`${NAME}: gone`, HOST_REMOVED]);
    expect(fake.removedHosts).toEqual([]);
    expect(fake.notifications).toEqual([]);
  });

  it("removes several hosts one after the other and stops after an abort", async () => {
    const fake = goneFake({ hosts: { ok: true, hosts: [OFFLINE, OTHER_OFFLINE] } });
    const client = new AbortController();
    const removed: string[] = [];
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const hosts: HostList = {
      ...hostList(removed),
      remove: (registrationId) => {
        removed.push(registrationId);
        client.abort();
        return Promise.resolve();
      },
    };

    watch.attach(hosts, client.signal);
    await flush();
    await fake.wake();
    await watch.idle();

    expect(removed).toEqual(["reg_1"]);
  });

  it("removes several hosts one after the other", async () => {
    const fake = goneFake({ hosts: { ok: true, hosts: [OFFLINE, OTHER_OFFLINE] } });
    const removed: string[] = [];
    let running = 0;
    let overlapped = false;
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);
    const hosts: HostList = {
      ...hostList(removed),
      remove: async (registrationId) => {
        running += 1;
        overlapped ||= running > 1;
        await flush();
        removed.push(registrationId);
        running -= 1;
      },
    };

    watch.attach(hosts, new AbortController().signal);
    await flush();
    await fake.wake();
    while (!fake.sleeping()) {
      // oxlint-disable-next-line no-await-in-loop
      await flush();
    }

    expect(removed).toEqual(["reg_1", "reg_2"]);
    expect(overlapped).toBe(false);
    expect(fake.logs.slice(2)).toEqual([HOST_REMOVED, `${OTHER}: host removed (sandbox gone)`]);
  });

  it("logs a host it could not remember and a notification that failed", async () => {
    const fake = goneFake({ hostRemoved: new Error("disk full"), notify: new Error("no client") });
    const watch = createArchiveWatch(fake.deps, new AbortController().signal);

    watch.attach(hostList(), new AbortController().signal);
    await flush();
    await fake.wake();

    expect(fake.logs.slice(1)).toEqual([
      HOST_REMOVED,
      `remembering the removed host of ${NAME} failed: disk full`,
      `notification for ${NAME} failed: no client`,
    ]);
  });
});
