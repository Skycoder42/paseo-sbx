import { describe, expect, it } from "vitest";
import type { SandboxState } from "../archive-watch";
import {
  type CloneCheck,
  describeRemoval,
  keepReasonForClone,
  parseCloneCheck,
  type Presence,
  type RemovalDeps,
  type RemovalOutcome,
  removeArchivedSandbox,
  sandboxRefs,
  sandboxRemote,
} from "../sandbox-removal";

const NAME = "my-app-main-k3f9";
const CWD = "/Users/me/my app";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
const REFS = `refs/sandboxes/${NAME}/*`;

const ARCHIVED: Extract<SandboxState, { kind: "archived" }> = {
  kind: "archived",
  workspaceId: "wks_a",
  archivedAt: "2026-12-06T13:56:29Z",
  cwd: CWD,
  registrationId: "reg_1",
  serverId: "srv_1",
};

describe("names", () => {
  it("derives the remote and the refs from the sandbox name", () => {
    expect(sandboxRemote(NAME)).toBe(`sandbox-${NAME}`);
    expect(sandboxRefs(NAME)).toBe(REFS);
  });
});

describe("parseCloneCheck", () => {
  it.each<[string, string, number, CloneCheck | null]>([
    ["clean", `${HEAD}\n`, 0, { kind: "clean", head: HEAD }],
    ["clean without a newline", HEAD, 0, { kind: "clean", head: HEAD }],
    [
      "clean with a sha-256 id",
      `${HEAD}${"a".repeat(24)}\n`,
      0,
      {
        kind: "clean",
        head: `${HEAD}${"a".repeat(24)}`,
      },
    ],
    ["dirty", `${HEAD}\n M src/a.ts\n?? new.txt\n`, 0, { kind: "dirty" }],
    ["no clone", "", 4, { kind: "no-clone" }],
    ["detached", "", 5, { kind: "detached" }],
    ["empty output", "", 0, null],
    ["broken output", "fatal: not a git repository\n", 0, null],
    ["status without commit id", " M src/a.ts\n", 0, null],
    ["unexpected exit code", `${HEAD}\n`, 1, null],
    ["ssh failure", "", 255, null],
  ])("%s", (_name, stdout, exitCode, expected) => {
    expect(parseCloneCheck(stdout, exitCode)).toEqual(expected);
  });
});

describe("keepReasonForClone", () => {
  it("maps each check that is not clean to a reason", () => {
    expect(keepReasonForClone({ kind: "no-clone" }, CWD)).toEqual({ kind: "no-clone", cwd: CWD });
    expect(keepReasonForClone({ kind: "detached" }, CWD)).toEqual({ kind: "detached" });
    expect(keepReasonForClone({ kind: "dirty" }, CWD)).toEqual({ kind: "uncommitted" });
    expect(keepReasonForClone({ kind: "failed", reason: "ssh failed" }, CWD)).toEqual({
      kind: "clone-check-failed",
      reason: "ssh failed",
    });
  });
});

describe("describeRemoval", () => {
  const manual = `sbx rm --force ${NAME}`;

  it("describes a removal and asks to remove the host in the app", () => {
    expect(describeRemoval(NAME, { kind: "removed", refs: REFS })).toEqual({
      log: `${NAME}: removed (commits in ${REFS})`,
      notification: {
        title: "Sandbox removed",
        body: `${NAME}: its commits are in ${REFS}. Paseo still lists its host; remove it in Settings → Hosts (Paseo bug #8862).`,
      },
    });
  });

  it.each<[RemovalOutcome, string, string]>([
    [
      { kind: "kept", reason: { kind: "checkout-unclear" } },
      "checkout unclear",
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "no-remote", cwd: CWD } },
      `no remote sandbox-${NAME} in ${CWD}`,
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "remote-check-failed", reason: "git remote failed: x" } },
      "git remote failed: x",
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "clone-check-failed", reason: "ssh failed: y" } },
      "ssh failed: y",
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "no-clone", cwd: CWD } },
      `no clone at ${CWD}`,
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "detached" } },
      "detached HEAD",
      `Check out a branch in the sandbox, or remove it with: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "uncommitted" } },
      "uncommitted changes",
      `Commit or discard the changes in the sandbox, or remove it with: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "fetch-failed", reason: "git fetch failed: z" } },
      "git fetch failed: z",
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
    [
      { kind: "kept", reason: { kind: "not-fetched", head: HEAD, cwd: CWD } },
      `commit 0123456789ab not in ${CWD} after fetch`,
      `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`,
    ],
  ])("describes kept %j", (outcome, reason, hint) => {
    expect(describeRemoval(NAME, outcome)).toEqual({
      log: `${NAME}: kept (${reason})`,
      notification: { title: "Sandbox not removed", body: `${NAME}: ${reason}. ${hint}` },
    });
  });

  it.each<[RemovalOutcome & { kind: "failed" }, string]>([
    [
      { kind: "failed", step: "sandbox", reason: "sbx env rm failed with exit code 1: no" },
      `Its commits are in ${REFS}. Remove it with: ${manual}`,
    ],
    [
      { kind: "failed", step: "host", reason: "host removal failed: gone" },
      "The sandbox is gone. Remove its host in Settings → Hosts.",
    ],
    [
      { kind: "failed", step: "unexpected", reason: "boom" },
      "The plugin tries again on its next check.",
    ],
  ])("describes failed %j", (outcome, hint) => {
    expect(describeRemoval(NAME, outcome)).toEqual({
      log: `${NAME}: removal failed (${outcome.reason})`,
      notification: {
        title: "Sandbox removal failed",
        body: `${NAME}: ${outcome.reason}. ${hint}`,
      },
    });
  });
});

interface FakeAnswers {
  remote: Presence;
  clone: CloneCheck;
  fetch: { ok: true } | { ok: false; reason: string };
  commit: Presence;
  remove: { ok: true } | { ok: false; reason: string };
  hostRemove: Error | null;
}

function fakeRemoval(answers: Partial<FakeAnswers> = {}) {
  const state: FakeAnswers = {
    remote: { kind: "present" },
    clone: { kind: "clean", head: HEAD },
    fetch: { ok: true },
    commit: { kind: "present" },
    remove: { ok: true },
    hostRemove: null,
    ...answers,
  };
  const calls: string[] = [];
  const deps: RemovalDeps = {
    hasSandboxRemote: (cwd, name) => {
      calls.push(`remote ${cwd} ${name}`);
      return Promise.resolve(state.remote);
    },
    checkClone: (name, cwd) => {
      calls.push(`clone ${name} ${cwd}`);
      return Promise.resolve(state.clone);
    },
    fetchSandbox: (cwd, name) => {
      calls.push(`fetch ${cwd} ${name}`);
      return Promise.resolve(state.fetch);
    },
    hasCommit: (cwd, commit) => {
      calls.push(`commit ${cwd} ${commit}`);
      return Promise.resolve(state.commit);
    },
    removeSandbox: (cwd, name) => {
      calls.push(`rm ${cwd} ${name}`);
      return Promise.resolve(state.remove);
    },
  };
  const hosts = {
    remove: (registrationId: string) => {
      calls.push(`host ${registrationId}`);
      return state.hostRemove === null ? Promise.resolve() : Promise.reject(state.hostRemove);
    },
  };
  return { deps, hosts, calls };
}

const DESTRUCTIVE = /^(rm|host) /;

describe("removeArchivedSandbox", () => {
  it.each<[string, Partial<FakeAnswers>, Partial<typeof ARCHIVED>, RemovalOutcome]>([
    [
      "1 checkout unclear",
      {},
      { cwd: null },
      { kind: "kept", reason: { kind: "checkout-unclear" } },
    ],
    [
      "2 no remote or directory",
      { remote: { kind: "missing" } },
      {},
      { kind: "kept", reason: { kind: "no-remote", cwd: CWD } },
    ],
    [
      "2 remote check failed",
      { remote: { kind: "failed", reason: "git remote did not answer within 10 s" } },
      {},
      {
        kind: "kept",
        reason: { kind: "remote-check-failed", reason: "git remote did not answer within 10 s" },
      },
    ],
    [
      "3 ssh check fails",
      { clone: { kind: "failed", reason: "ssh failed with exit code 255: refused" } },
      {},
      {
        kind: "kept",
        reason: { kind: "clone-check-failed", reason: "ssh failed with exit code 255: refused" },
      },
    ],
    [
      "4 no clone",
      { clone: { kind: "no-clone" } },
      {},
      { kind: "kept", reason: { kind: "no-clone", cwd: CWD } },
    ],
    [
      "5 detached HEAD",
      { clone: { kind: "detached" } },
      {},
      {
        kind: "kept",
        reason: { kind: "detached" },
      },
    ],
    [
      "6 uncommitted changes",
      { clone: { kind: "dirty" } },
      {},
      {
        kind: "kept",
        reason: { kind: "uncommitted" },
      },
    ],
    [
      "7 fetch fails",
      { fetch: { ok: false, reason: "git fetch failed with exit code 128: fatal: x" } },
      {},
      {
        kind: "kept",
        reason: { kind: "fetch-failed", reason: "git fetch failed with exit code 128: fatal: x" },
      },
    ],
    [
      "7 commit missing after fetch",
      { commit: { kind: "missing" } },
      {},
      { kind: "kept", reason: { kind: "not-fetched", head: HEAD, cwd: CWD } },
    ],
    [
      "7 commit check fails",
      { commit: { kind: "failed", reason: "git cat-file failed: y" } },
      {},
      { kind: "kept", reason: { kind: "fetch-failed", reason: "git cat-file failed: y" } },
    ],
  ])("row %s keeps the sandbox untouched", async (_row, answers, state, expected) => {
    const fake = fakeRemoval(answers);

    expect(
      await removeArchivedSandbox(fake.deps, fake.hosts, NAME, { ...ARCHIVED, ...state }),
    ).toEqual(expected);
    expect(fake.calls.filter((call) => DESTRUCTIVE.test(call))).toEqual([]);
  });

  it("row 8 fails when sbx env rm fails and keeps the host", async () => {
    const fake = fakeRemoval({ remove: { ok: false, reason: "sbx env rm failed: no" } });

    expect(await removeArchivedSandbox(fake.deps, fake.hosts, NAME, ARCHIVED)).toEqual({
      kind: "failed",
      step: "sandbox",
      reason: "sbx env rm failed: no",
    });
    expect(fake.calls).not.toContain("host reg_1");
  });

  it("row 9 fails when the host removal throws", async () => {
    const fake = fakeRemoval({ hostRemove: new Error("daemon gone") });

    expect(await removeArchivedSandbox(fake.deps, fake.hosts, NAME, ARCHIVED)).toEqual({
      kind: "failed",
      step: "host",
      reason: "host removal failed: daemon gone",
    });
  });

  it("describes a thrown non-error of the host removal", async () => {
    const fake = fakeRemoval();
    const hosts = { remove: () => Promise.reject("nope") };

    expect(await removeArchivedSandbox(fake.deps, hosts, NAME, ARCHIVED)).toEqual({
      kind: "failed",
      step: "host",
      reason: "host removal failed: nope",
    });
  });

  it("row 10 runs every step in order and removes", async () => {
    const fake = fakeRemoval();

    expect(await removeArchivedSandbox(fake.deps, fake.hosts, NAME, ARCHIVED)).toEqual({
      kind: "removed",
      refs: REFS,
    });
    expect(fake.calls).toEqual([
      `remote ${CWD} ${NAME}`,
      `clone ${NAME} ${CWD}`,
      `fetch ${CWD} ${NAME}`,
      `commit ${CWD} ${HEAD}`,
      `rm ${CWD} ${NAME}`,
      "host reg_1",
    ]);
  });

  it.each<[string, number]>([
    ["before the remote check", 0],
    ["after the remote check", 1],
    ["after the clone check", 2],
    ["after the fetch", 4],
  ])("starts no further step once aborted %s", async (_when, after) => {
    const fake = fakeRemoval();
    const controller = new AbortController();
    const counting: RemovalDeps = Object.fromEntries(
      Object.entries(fake.deps).map(([key, step]) => [
        key,
        async (...args: string[]) => {
          const result = await (step as (...a: string[]) => Promise<unknown>)(...args);
          if (fake.calls.length >= after) {
            controller.abort();
          }
          return result;
        },
      ]),
    ) as unknown as RemovalDeps;
    if (after === 0) {
      controller.abort();
    }

    expect(
      await removeArchivedSandbox(counting, fake.hosts, NAME, ARCHIVED, controller.signal),
    ).toBeNull();
    expect(fake.calls).toHaveLength(after);
    expect(fake.calls.filter((call) => DESTRUCTIVE.test(call))).toEqual([]);
  });

  it("removes the host even if aborted while the sandbox is removed", async () => {
    const fake = fakeRemoval();
    const controller = new AbortController();
    const deps: RemovalDeps = {
      ...fake.deps,
      removeSandbox: async (cwd, name) => {
        const result = await fake.deps.removeSandbox(cwd, name);
        controller.abort();
        return result;
      },
    };

    expect(
      await removeArchivedSandbox(deps, fake.hosts, NAME, ARCHIVED, controller.signal),
    ).toEqual({ kind: "removed", refs: REFS });
    expect(fake.calls).toContain("host reg_1");
  });
});
