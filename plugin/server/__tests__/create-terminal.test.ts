import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createCommand,
  HOST_OK_FILE,
  HOST_RESULT_FILE,
  STATUS_FILE,
  describeOutcome,
  type WatchDeps,
  type WatchOutcome,
  watchExitCode,
} from "../create-terminal";
import { removeTempDirs, tempDir } from "./git-repo";

afterEach(() => {
  removeTempDirs();
});

/**
 * Runs the wrapper with a fake `sbx` first on PATH that records its arguments, one per line. A
 * `hostResult` is written to the status directory before the start, as the plugin would. With
 * `removeStatusDir`, the fake `sbx` removes the status directory before it exits, as the plugin
 * does when it stops watching during `sbx env create`. With `hostOk`, the plugin's "ready" file is
 * written as well.
 */
function runWrapper(
  sbxExitCode: number,
  statusDir: string,
  sandboxName: string,
  {
    hostResult,
    hostWaitSeconds = 1,
    removeStatusDir = false,
    hostOk = false,
  }: {
    hostResult?: string;
    hostWaitSeconds?: number;
    removeStatusDir?: boolean;
    hostOk?: boolean;
  } = {},
) {
  const bin = tempDir();
  const argsFile = join(bin, "args.txt");
  const sbx = join(bin, "sbx");
  writeFileSync(
    sbx,
    `#!/bin/sh\nprintf '%s\\n' "$@" > '${argsFile}'\necho "fake sbx output"\n${removeStatusDir ? 'rm -rf "$STATUS_DIR"\n' : ""}exit ${sbxExitCode}\n`,
  );
  chmodSync(sbx, 0o755);
  if (hostResult !== undefined) {
    writeFileSync(join(statusDir, HOST_RESULT_FILE), hostResult);
  }
  if (hostOk) {
    writeFileSync(join(statusDir, HOST_OK_FILE), "");
  }
  const { command, args } = createCommand(statusDir, sandboxName, hostWaitSeconds);
  const result = spawnSync(command, args, {
    env: { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? ""}`, STATUS_DIR: statusDir },
    input: "",
    encoding: "utf8",
  });
  return { result, args: readFileSync(argsFile, "utf8").split("\n").slice(0, -1) };
}

const HOST_READY = "my-app-main-k3f9 is connected as a Paseo host.\n";

describe("createCommand", () => {
  it("runs sbx env create --clone and writes the exit code atomically", () => {
    const dir = tempDir();

    const { result, args } = runWrapper(1, dir, "my-app-main-k3f9");

    expect(args).toEqual(["env", "create", "--clone", "--name", "my-app-main-k3f9"]);
    expect(readFileSync(join(dir, STATUS_FILE), "utf8")).toBe("1\n");
    expect(existsSync(join(dir, `${STATUS_FILE}.tmp`))).toBe(false);
    expect(result.stdout).toContain("sbx exited with 1. Press Enter to close this terminal.");
  });

  it("sets the tab title before sbx writes anything", () => {
    const { result } = runWrapper(0, tempDir(), "my-app-main-k3f9", { hostResult: HOST_READY });

    expect(
      result.stdout.startsWith("\u001b]0;[sbx-create] my-app-main-k3f9\u0007fake sbx output\n"),
    ).toBe(true);
  });

  it("prints the plugin's host result and removes the status directory", () => {
    const dir = tempDir();

    const { result } = runWrapper(0, dir, "my-app-main-k3f9", { hostResult: HOST_READY });

    expect(result.stdout).toContain(`Waiting for the Paseo daemon in the sandbox…\n${HOST_READY}`);
    expect(result.stdout).toContain("sbx exited with 0. Press Enter to close this terminal.");
    expect(existsSync(dir)).toBe(false);
    expect(result.status).toBe(0);
  });

  it("ends without waiting for Enter once the sandbox is ready", () => {
    const dir = tempDir();

    const { result } = runWrapper(0, dir, "my-app-main-k3f9", {
      hostResult: HOST_READY,
      hostOk: true,
    });

    expect(result.stdout).toContain(`Waiting for the Paseo daemon in the sandbox…\n${HOST_READY}`);
    expect(result.stdout).not.toContain("Press Enter");
    expect(existsSync(dir)).toBe(false);
    expect(result.status).toBe(0);
  });

  it("ignores the ready file while the result is missing", () => {
    const dir = tempDir();

    const { result } = runWrapper(0, dir, "my-app-main-k3f9", { hostOk: true });

    expect(result.stdout).toContain("paseo-sbx did not report back within 1 s.");
    expect(result.stdout).toContain("sbx exited with 0. Press Enter to close this terminal.");
    expect(existsSync(dir)).toBe(false);
  });

  it("gives up waiting after the wait time", () => {
    const dir = tempDir();

    const { result } = runWrapper(0, dir, "my-app-main-k3f9", { hostWaitSeconds: 1 });

    expect(result.stdout).toContain(
      "paseo-sbx did not report back within 1 s. Check the host with: paseo host ls",
    );
    expect(existsSync(dir)).toBe(false);
    expect(result.status).toBe(0);
  });

  it("does not wait for the plugin when sbx failed", () => {
    const dir = tempDir();

    const { result } = runWrapper(3, dir, "my-app-main-k3f9");

    expect(result.stdout).not.toContain("Waiting for the Paseo daemon");
    expect(readFileSync(join(dir, STATUS_FILE), "utf8")).toBe("3\n");
    expect(result.status).toBe(3);
  });

  it("does not wait when the plugin already stopped watching and removed the directory", () => {
    const { result } = runWrapper(0, tempDir(), "my-app-main-k3f9", {
      hostWaitSeconds: 5,
      removeStatusDir: true,
    });

    expect(result.stdout).not.toContain("Waiting for the Paseo daemon");
    expect(result.stdout).toContain(
      "paseo-sbx is no longer watching this terminal, so my-app-main-k3f9 was not added as a Paseo host.",
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("passes names and paths with quotes, spaces and $ through unchanged", () => {
    const dir = join(tempDir(), "with space", "st$atus");
    mkdirSync(dir, { recursive: true });

    const { result, args } = runWrapper(0, dir, "it's $HOME", { hostResult: HOST_READY });

    expect(args).toEqual(["env", "create", "--clone", "--name", "it's $HOME"]);
    expect(result.stdout).toContain(HOST_READY);
    expect(result.stdout).toContain("\u001b]0;[sbx-create] it's $HOME\u0007");
    expect(existsSync(dir)).toBe(false);
  });
});

const POLL_MS = 2000;

interface FakeOptions {
  /** Status file contents per read, in order; the last one repeats. */
  statuses?: (string | null)[];
  /** Terminal existence per check, in order; the last one repeats. An Error is thrown. */
  exists?: (boolean | Error)[];
  /** Aborts this controller during the given sleep (1-based). */
  abortOnSleep?: { controller: AbortController; sleep: number };
}

function fakeDeps({ statuses = [null], exists = [true], abortOnSleep }: FakeOptions = {}) {
  let clock = 0;
  let reads = 0;
  let checks = 0;
  let sleeps = 0;
  const deps: WatchDeps = {
    readStatus: () => Promise.resolve(statuses[Math.min(reads++, statuses.length - 1)] ?? null),
    terminalExists: () => {
      const value = exists[Math.min(checks++, exists.length - 1)];
      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value ?? true);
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
  return { deps, reads: () => reads };
}

function watch(options: FakeOptions, signal = new AbortController().signal, maxMs?: number) {
  const { deps } = fakeDeps(options);
  return watchExitCode(deps, signal, {
    pollMs: POLL_MS,
    ...(maxMs === undefined ? {} : { maxMs }),
  });
}

describe("watchExitCode", () => {
  it("reports the exit code once the status file appears", async () => {
    const { deps, reads } = fakeDeps({ statuses: [null, null, "0\n"] });

    expect(await watchExitCode(deps, new AbortController().signal, { pollMs: POLL_MS })).toEqual({
      kind: "exited",
      code: 0,
    });
    expect(reads()).toBe(3);
  });

  it("prefers the status file over a terminal that is gone", async () => {
    expect(await watch({ statuses: ["1\n"], exists: [false] })).toEqual({
      kind: "exited",
      code: 1,
    });
  });

  it("reports a terminal closed without exit code", async () => {
    expect(await watch({ exists: [false] })).toEqual({ kind: "terminal-closed" });
  });

  it("does not count a failing terminal query as closed", async () => {
    expect(await watch({ statuses: [null, "0"], exists: [new Error("daemon busy")] })).toEqual({
      kind: "exited",
      code: 0,
    });
  });

  it("treats a status file without a number as not there yet", async () => {
    expect(await watch({ statuses: ["abc", "abc", "7\n"] })).toEqual({ kind: "exited", code: 7 });
  });

  it("keeps polling when reading the status file or sleeping fails", async () => {
    let reads = 0;
    let clock = 0;
    const deps: WatchDeps = {
      readStatus: () =>
        ++reads === 1 ? Promise.reject(new Error("EACCES")) : Promise.resolve("0"),
      terminalExists: () => Promise.resolve(true),
      sleep: () => {
        clock += POLL_MS;
        return Promise.reject(new Error("timer failed"));
      },
      now: () => clock,
    };

    expect(await watchExitCode(deps, new AbortController().signal)).toEqual({
      kind: "exited",
      code: 0,
    });
  });

  it("gives up after the maximum time", async () => {
    expect(await watch({}, new AbortController().signal, 3 * POLL_MS)).toEqual({
      kind: "timed-out",
    });
  });

  it("stops at once when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    expect(await watch({ statuses: ["0"] }, controller.signal)).toEqual({ kind: "aborted" });
  });

  it("stops when the signal is aborted while sleeping", async () => {
    const controller = new AbortController();

    expect(await watch({ abortOnSleep: { controller, sleep: 2 } }, controller.signal)).toEqual({
      kind: "aborted",
    });
  });
});

describe("describeOutcome", () => {
  it.each<[WatchOutcome, string]>([
    [{ kind: "exited", code: 0 }, "sbx env create my-app-main-k3f9 exited with 0"],
    [
      { kind: "terminal-closed" },
      "sbx env create my-app-main-k3f9: terminal closed without exit code",
    ],
    [
      { kind: "timed-out" },
      "sbx env create my-app-main-k3f9: no exit code after 2 h, stopped watching",
    ],
    [{ kind: "aborted" }, "sbx env create my-app-main-k3f9: plugin stopped, stopped watching"],
  ])("describes %o", (outcome, line) => {
    expect(describeOutcome("my-app-main-k3f9", outcome)).toBe(line);
  });
});
