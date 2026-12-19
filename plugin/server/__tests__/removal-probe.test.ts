import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkClone,
  cloneCheckScript,
  fetchSandbox,
  hasCommit,
  hasSandboxRemote,
  REMOVAL_TIMEOUT_MS,
  removeSandbox,
  shellQuote,
} from "../removal-probe";
import { COMMAND_TIMEOUT_MS, type RunCommand } from "../run-command";
import { parseCloneCheck } from "../sandbox-removal";
import { GIT_TEST_ENV, removeTempDirs, tempDir } from "./git-repo";

const run = promisify(execFile);

const NAME = "my-app-main-k3f9";
const CWD = "/Users/me/my app";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
const TRICKY = `it's $HOME "and" \`x\` \\ dir`;

function failing(fields: Record<string, unknown>): RunCommand {
  return () => Promise.reject(Object.assign(new Error("Command failed"), fields));
}

function answering(stdout: string): RunCommand {
  return () => Promise.resolve({ stdout, stderr: "" });
}

describe("shellQuote", () => {
  it.each([["plain"], [""], ["a b"], ["it's"], ['$HOME `x` \\ "y"'], [TRICKY]])(
    "keeps %j as one word",
    async (value) => {
      const { stdout } = await run("/bin/sh", ["-c", `printf '%s' ${shellQuote(value)}`]);
      expect(stdout).toBe(value);
    },
  );
});

describe("cloneCheckScript", () => {
  const env = { ...process.env, ...GIT_TEST_ENV };

  afterEach(removeTempDirs);

  /** Runs the script like ssh would, through `sh -c`, and parses the answer. */
  async function check(cwd: string) {
    try {
      const { stdout } = await run("/bin/sh", ["-c", cloneCheckScript(cwd)], { env });
      return parseCloneCheck(stdout, 0);
    } catch (error) {
      const code = (error as { code?: number }).code ?? -1;
      return parseCloneCheck("", code);
    }
  }

  async function repo(name: string): Promise<string> {
    const dir = join(tempDir(), name);
    await mkdir(dir, { recursive: true });
    const git = (...args: string[]) => run("git", ["-C", dir, ...args], { env });
    await git("init", "-q", "-b", "main");
    await writeFile(join(dir, "a.txt"), "a\n");
    await git("add", "a.txt");
    await git("commit", "-q", "-m", "a");
    return dir;
  }

  it("reaches a clone whose path has spaces, quotes and dollars", async () => {
    const dir = await repo(TRICKY);
    const { stdout: head } = await run("git", ["-C", dir, "rev-parse", "HEAD"], { env });

    expect(await check(dir)).toEqual({ kind: "clean", head: head.trim() });

    await writeFile(join(dir, "new.txt"), "x\n");
    expect(await check(dir)).toEqual({ kind: "dirty" });
  });

  it("reports a missing clone and a detached HEAD", async () => {
    expect(await check(join(tempDir(), "missing"))).toEqual({ kind: "no-clone" });

    const dir = await repo("detached");
    await run("git", ["-C", dir, "checkout", "-q", "--detach"], { env });
    expect(await check(dir)).toEqual({ kind: "detached" });
  });

  it("gives no answer for a directory without a repository", async () => {
    const dir = join(tempDir(), "plain");
    await mkdir(dir);
    expect(await check(dir)).toBeNull();
  });
});

describe("hasSandboxRemote", () => {
  it("asks git for the url of the sandbox remote", async () => {
    const fake = vi.fn<RunCommand>(answering("ssh://x\n"));
    expect(await hasSandboxRemote(CWD, NAME, fake)).toEqual({ kind: "present" });
    expect(fake).toHaveBeenCalledWith(
      "git",
      ["--no-optional-locks", "-C", CWD, "remote", "get-url", `sandbox-${NAME}`],
      { timeout: COMMAND_TIMEOUT_MS },
    );
  });

  it.each([2, 128])("is missing on exit code %i", async (code) => {
    expect(await hasSandboxRemote(CWD, NAME, failing({ code }))).toEqual({ kind: "missing" });
  });

  it("fails on other errors", async () => {
    expect(await hasSandboxRemote(CWD, NAME, failing({ code: "ENOENT" }))).toEqual({
      kind: "failed",
      reason: expect.stringMatching(/^git remote was not found on PATH/) as unknown,
    });
  });
});

describe("checkClone", () => {
  it("runs the script over ssh as a single argument", async () => {
    const fake = vi.fn<RunCommand>(answering(`${HEAD}\n`));
    expect(await checkClone(NAME, CWD, fake)).toEqual({ kind: "clean", head: HEAD });
    expect(fake).toHaveBeenCalledWith(
      "ssh",
      ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", `${NAME}.sbx`, cloneCheckScript(CWD)],
      { timeout: COMMAND_TIMEOUT_MS },
    );
  });

  it("maps the exit codes of the script", async () => {
    expect(await checkClone(NAME, CWD, failing({ code: 4 }))).toEqual({ kind: "no-clone" });
    expect(await checkClone(NAME, CWD, failing({ code: 5 }))).toEqual({ kind: "detached" });
    expect(await checkClone(NAME, CWD, answering(`${HEAD}\n M a.ts\n`))).toEqual({
      kind: "dirty",
    });
  });

  it("fails on an ssh error with its description", async () => {
    expect(
      await checkClone(NAME, CWD, failing({ code: 255, stderr: "ssh: connect refused\n" })),
    ).toEqual({ kind: "failed", reason: "ssh failed with exit code 255: ssh: connect refused" });
    expect(await checkClone(NAME, CWD, failing({ killed: true, signal: "SIGTERM" }))).toEqual({
      kind: "failed",
      reason: "ssh did not answer within 10 s",
    });
  });

  it("fails on an unexpected answer", async () => {
    expect(await checkClone(NAME, CWD, answering("hello\n"))).toEqual({
      kind: "failed",
      reason: "clone check gave an unexpected answer",
    });
  });
});

describe("fetchSandbox", () => {
  it("fetches the sandbox remote with a long timeout and takes the locks", async () => {
    const fake = vi.fn<RunCommand>(answering(""));
    expect(await fetchSandbox(CWD, NAME, fake)).toEqual({ ok: true });
    expect(fake).toHaveBeenCalledWith("git", ["-C", CWD, "fetch", `sandbox-${NAME}`], {
      timeout: REMOVAL_TIMEOUT_MS,
    });
  });

  it("describes a failure", async () => {
    expect(
      await fetchSandbox(CWD, NAME, failing({ code: 128, stderr: "fatal: no such remote\n" })),
    ).toEqual({ ok: false, reason: "git fetch failed with exit code 128: fatal: no such remote" });
    expect(await fetchSandbox(CWD, NAME, failing({ killed: true }))).toEqual({
      ok: false,
      reason: "git fetch did not answer within 120 s",
    });
  });
});

describe("hasCommit", () => {
  it("asks git for the commit", async () => {
    const fake = vi.fn<RunCommand>(answering(""));
    expect(await hasCommit(CWD, HEAD, fake)).toEqual({ kind: "present" });
    expect(fake).toHaveBeenCalledWith(
      "git",
      ["--no-optional-locks", "-C", CWD, "cat-file", "-e", `${HEAD}^{commit}`],
      { timeout: COMMAND_TIMEOUT_MS },
    );
  });

  it.each([1, 128])("is missing on exit code %i", async (code) => {
    expect(await hasCommit(CWD, HEAD, failing({ code }))).toEqual({ kind: "missing" });
  });

  it("fails on other errors", async () => {
    expect(await hasCommit(CWD, HEAD, failing({ killed: true }))).toEqual({
      kind: "failed",
      reason: "git cat-file did not answer within 10 s",
    });
  });
});

describe("removeSandbox", () => {
  it("runs sbx env rm --force in the main checkout with a long timeout", async () => {
    const fake = vi.fn<RunCommand>(answering("Removed sandbox\n"));
    expect(await removeSandbox(CWD, NAME, fake)).toEqual({ ok: true });
    expect(fake).toHaveBeenCalledWith("sbx", ["env", "rm", "--force", "--name", NAME], {
      timeout: REMOVAL_TIMEOUT_MS,
      cwd: CWD,
    });
  });

  it("describes a failure", async () => {
    expect(
      await removeSandbox(CWD, NAME, failing({ code: 1, stderr: "ERROR: no sbxenv.yaml\n" })),
    ).toEqual({ ok: false, reason: "sbx env rm failed with exit code 1: ERROR: no sbxenv.yaml" });
    expect(await removeSandbox(CWD, NAME, failing({ code: "ENOENT" }))).toEqual({
      ok: false,
      reason: expect.stringMatching(/^sbx env rm was not found on PATH/) as unknown,
    });
  });
});
