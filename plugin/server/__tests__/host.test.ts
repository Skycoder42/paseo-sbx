import { describe, expect, it, vi } from "vitest";
import {
  connectHost,
  daemonReachable,
  describeHostOutcome,
  type HostAdd,
  type HostDeps,
  type HostOutcome,
  type HostReport,
  type HostStatus,
  probeSandboxDaemon,
} from "../host";
import { COMMAND_TIMEOUT_MS, type RunCommand } from "../run-command";

const POLL_MS = 2000;
const NAME = "my-app-main-k3f9";
const EXPECTED_INPUT: HostAdd = {
  connection: `ssh://${NAME}.sbx`,
  label: NAME,
  metadata: { "sbx-sandbox": NAME },
};

type Status = { status: HostStatus; error: string | null; serverId: string | null } | null;

interface FakeOptions {
  /** Probe answers in order; the last one repeats. An Error is thrown. */
  probes?: (boolean | Error)[];
  /** Host status answers in order; the last one repeats. An Error is thrown. */
  statuses?: (Status | Error)[];
  addError?: Error;
  /** Aborts this controller during the given sleep (1-based). */
  abortOnSleep?: { controller: AbortController; sleep: number };
}

function next<T>(values: T[], index: number): T {
  return values[Math.min(index, values.length - 1)] as T;
}

function settle<T>(value: T | Error): Promise<T> {
  return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
}

function fakeDeps({
  probes = [true],
  statuses = [{ status: "online", error: null, serverId: "srv_1" }],
  addError,
  abortOnSleep,
}: FakeOptions = {}) {
  let clock = 0;
  let probeCount = 0;
  let statusCount = 0;
  let sleeps = 0;
  const addCalls: HostAdd[] = [];
  const statusIds: string[] = [];
  const deps: HostDeps = {
    probeDaemon: () => settle(next(probes, probeCount++)),
    addHost: (input) => {
      addCalls.push(input);
      return addError === undefined
        ? Promise.resolve({ registrationId: "hst_1" })
        : Promise.reject(addError);
    },
    hostStatus: (registrationId) => {
      statusIds.push(registrationId);
      return settle(next(statuses, statusCount++));
    },
    sleep: (ms, signal) => {
      sleeps += 1;
      if (abortOnSleep?.sleep === sleeps) {
        abortOnSleep.controller.abort();
      }
      if (signal.aborted) {
        return Promise.reject(new Error("aborted"));
      }
      clock += ms;
      return Promise.resolve();
    },
    now: () => clock,
  };
  return { deps, addCalls, statusIds };
}

function connect(
  deps: HostDeps,
  signal = new AbortController().signal,
  options: { daemonTimeoutMs?: number; onlineTimeoutMs?: number } = {},
) {
  return connectHost(NAME, deps, signal, { pollMs: POLL_MS, ...options });
}

describe("connectHost", () => {
  it("adds the host once the daemon answers and waits until it is online", async () => {
    const fake = fakeDeps({
      probes: [false, false, true],
      statuses: [
        { status: "connecting", error: null, serverId: null },
        { status: "online", error: null, serverId: "srv_1" },
      ],
    });

    expect(await connect(fake.deps)).toEqual({ kind: "online", serverId: "srv_1" });
    expect(fake.addCalls).toEqual([EXPECTED_INPUT]);
    expect(fake.statusIds).toEqual(["hst_1", "hst_1"]);
  });

  it("waits while the host is online but has no server id yet", async () => {
    const fake = fakeDeps({
      statuses: [
        { status: "online", error: null, serverId: null },
        { status: "online", error: null, serverId: "srv_1" },
      ],
    });

    expect(await connect(fake.deps)).toEqual({ kind: "online", serverId: "srv_1" });
    expect(fake.statusIds).toEqual(["hst_1", "hst_1"]);
  });

  it("reports an online host without a server id as not online", async () => {
    const fake = fakeDeps({ statuses: [{ status: "online", error: null, serverId: null }] });

    expect(await connect(fake.deps, undefined, { onlineTimeoutMs: 3 * POLL_MS })).toEqual({
      kind: "not-online",
      status: "online",
      error: null,
    });
  });

  it("reports the error when adding the host fails", async () => {
    const fake = fakeDeps({ addError: new Error("permission_denied") });

    expect(await connect(fake.deps)).toEqual({ kind: "add-failed", message: "permission_denied" });
    expect(fake.statusIds).toEqual([]);
  });

  it("gives up when the daemon does not answer in time", async () => {
    const fake = fakeDeps({ probes: [false] });

    expect(await connect(fake.deps, undefined, { daemonTimeoutMs: 3 * POLL_MS })).toEqual({
      kind: "daemon-timeout",
    });
    expect(fake.addCalls).toEqual([]);
  });

  it("counts a throwing probe as not answering", async () => {
    const fake = fakeDeps({ probes: [new Error("sbx exec timed out"), true] });

    expect(await connect(fake.deps)).toEqual({ kind: "online", serverId: "srv_1" });
  });

  it("reports a host that does not come online", async () => {
    const fake = fakeDeps({
      statuses: [{ status: "offline", error: "ssh: connect failed", serverId: null }],
    });

    expect(await connect(fake.deps, undefined, { onlineTimeoutMs: 3 * POLL_MS })).toEqual({
      kind: "not-online",
      status: "offline",
      error: "ssh: connect failed",
    });
  });

  it("reports a host missing from the list as not online", async () => {
    const fake = fakeDeps({ statuses: [null] });

    expect(await connect(fake.deps, undefined, { onlineTimeoutMs: 3 * POLL_MS })).toEqual({
      kind: "not-online",
      status: "connecting",
      error: null,
    });
  });

  it("treats a throwing status query as not known yet", async () => {
    const fake = fakeDeps({
      statuses: [new Error("daemon busy"), { status: "online", error: null, serverId: "srv_1" }],
    });

    expect(await connect(fake.deps)).toEqual({ kind: "online", serverId: "srv_1" });
  });

  it("stops without adding a host when aborted while waiting for the daemon", async () => {
    const controller = new AbortController();
    const fake = fakeDeps({ probes: [false], abortOnSleep: { controller, sleep: 2 } });

    expect(await connect(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
    expect(fake.addCalls).toEqual([]);
  });

  it("stops without adding a host when aborted while the daemon is probed", async () => {
    const controller = new AbortController();
    const fake = fakeDeps();
    fake.deps.probeDaemon = () => {
      controller.abort();
      return Promise.resolve(true);
    };

    expect(await connect(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
    expect(fake.addCalls).toEqual([]);
  });

  it("reports an abort while adding the host as aborted, not as failed", async () => {
    const controller = new AbortController();
    const fake = fakeDeps();
    fake.deps.addHost = () => {
      controller.abort();
      return Promise.reject(new Error("connection closed"));
    };

    expect(await connect(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
  });

  it("stops after adding when aborted while waiting for online", async () => {
    const controller = new AbortController();
    const fake = fakeDeps({
      statuses: [{ status: "connecting", error: null, serverId: null }],
      abortOnSleep: { controller, sleep: 1 },
    });

    expect(await connect(fake.deps, controller.signal)).toEqual({ kind: "aborted" });
    expect(fake.addCalls).toEqual([EXPECTED_INPUT]);
  });
});

describe("daemonReachable", () => {
  it("accepts a reachable daemon", () => {
    expect(daemonReachable('{"host":"127.0.0.1:6767","connectedDaemon":"reachable"}')).toBe(true);
  });

  it.each([
    ['{"host":"127.0.0.1:6767","connectedDaemon":"unreachable"}'],
    ['{"host":"127.0.0.1:6767"}'],
    ["not json"],
    [""],
  ])("rejects %j", (json) => {
    expect(daemonReachable(json)).toBe(false);
  });
});

describe("probeSandboxDaemon", () => {
  const reachable = '{"host":"127.0.0.1:6767","connectedDaemon":"reachable"}';

  it("asks the daemon in the sandbox via sbx exec, with a timeout", async () => {
    const run = vi.fn<RunCommand>(() => Promise.resolve({ stdout: reachable, stderr: "" }));

    expect(await probeSandboxDaemon(NAME, run)).toBe(true);
    expect(run).toHaveBeenCalledWith(
      "sbx",
      ["exec", NAME, "paseo", "daemon", "status", "--host", "127.0.0.1:6767", "--json"],
      { timeout: COMMAND_TIMEOUT_MS },
    );
  });

  it("reports an unreachable daemon as not answering", async () => {
    const stdout = '{"host":"127.0.0.1:6767","connectedDaemon":"unreachable"}';

    expect(await probeSandboxDaemon(NAME, () => Promise.resolve({ stdout, stderr: "" }))).toBe(
      false,
    );
  });

  it("reports a failing command as not answering", async () => {
    const error = Object.assign(new Error("exit 1"), { code: 1, stdout: reachable });

    expect(await probeSandboxDaemon(NAME, () => Promise.reject(error))).toBe(false);
  });
});

describe("describeHostOutcome", () => {
  const remove = `Remove the sandbox with: sbx rm --force ${NAME}`;
  const report = (log: string, title: string, body: string): HostReport => ({
    log,
    terminal: body,
    notification: { title, body },
  });

  it.each<[HostOutcome, HostReport]>([
    [
      { kind: "online", serverId: "srv_1" },
      report(`host ${NAME}: online`, "Sandbox host ready", `${NAME} is connected as a Paseo host.`),
    ],
    [
      { kind: "not-online", status: "offline", error: "ssh: connect failed" },
      report(
        `host ${NAME}: added, still offline`,
        "Sandbox host not online",
        `${NAME} was added as a Paseo host but is not online yet (offline: ssh: connect failed).`,
      ),
    ],
    [
      { kind: "not-online", status: "connecting", error: null },
      report(
        `host ${NAME}: added, still connecting`,
        "Sandbox host not online",
        `${NAME} was added as a Paseo host but is not online yet (connecting).`,
      ),
    ],
    [
      { kind: "daemon-timeout" },
      report(
        `host ${NAME}: daemon did not answer within 120 s`,
        "Sandbox host failed",
        `The Paseo daemon in ${NAME} did not answer within 120 s. ${remove}`,
      ),
    ],
    [
      { kind: "add-failed", message: "permission_denied" },
      report(
        `host ${NAME}: adding failed: permission_denied`,
        "Sandbox host failed",
        `Could not add ${NAME} as a Paseo host: permission_denied. ${remove}`,
      ),
    ],
    [
      { kind: "aborted" },
      {
        log: `host ${NAME}: plugin stopped, stopped connecting`,
        terminal: `paseo-sbx stopped before ${NAME} was connected as a host.`,
        notification: null,
      },
    ],
  ])("describes %j", (outcome, expected) => {
    expect(describeHostOutcome(NAME, outcome)).toEqual(expected);
  });
});
