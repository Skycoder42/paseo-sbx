/**
 * The commands behind the removal of an archived sandbox (M17). Each turns every failure into a
 * value and never throws, so one broken sandbox does not stop the watch.
 */

import { execCommand } from "@getpaseo/plugin/server";
import { gitWrite, tryGit } from "./git";
import { COMMAND_TIMEOUT_MS, describeFailure, exitCode, type RunCommand } from "./run-command";
import {
  type CloneCheck,
  DETACHED_EXIT,
  NO_CLONE_EXIT,
  parseCloneCheck,
  type Presence,
  sandboxRemote,
} from "./sandbox-removal";

/** Exit code of the clone check when git fails in the clone; not a known answer. */
const GIT_ERROR_EXIT = 6;

/** Fetching all branches and removing a sandbox may take longer than a query. */
export const REMOVAL_TIMEOUT_MS = 120_000;

/** Quotes `value` as one word for a POSIX shell. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * Runs in the login shell of the sandbox. Exits 4 without a clone at `cwd`, 5 on a detached
 * `HEAD`, 6 when git fails there (stderr says why); else prints the commit id of `HEAD`, then `git status --porcelain`. POSIX sh, passed to
 * ssh as a single argument.
 */
export function cloneCheckScript(cwd: string): string {
  return [
    `cd ${shellQuote(cwd)} 2>/dev/null || exit ${NO_CLONE_EXIT}`,
    // Exit 1 means a detached HEAD; any other failure, such as no repository, is no answer.
    "git symbolic-ref -q HEAD >/dev/null",
    `case $? in 0) ;; 1) exit ${DETACHED_EXIT} ;; *) exit ${GIT_ERROR_EXIT} ;; esac`,
    "git rev-parse --verify -q HEAD",
    "git --no-optional-locks status --porcelain --untracked-files=normal",
  ].join("\n");
}

/** Whether the main checkout at `cwd` has the remote `sandbox-<name>` that `sbx` adds (S2). */
export async function hasSandboxRemote(
  cwd: string,
  sandboxName: string,
  run: RunCommand = execCommand,
): Promise<Presence> {
  try {
    // Exit 2: no such remote; 128: no such directory or no repository.
    const url = await tryGit(run, cwd, ["remote", "get-url", sandboxRemote(sandboxName)], [2, 128]);
    return url === null ? { kind: "missing" } : { kind: "present" };
  } catch (error) {
    return { kind: "failed", reason: describeFailure("git remote", error).message };
  }
}

/** Checks over SSH that the clone in the sandbox is on a branch and has no uncommitted changes. */
export async function checkClone(
  sandboxName: string,
  cwd: string,
  run: RunCommand = execCommand,
): Promise<CloneCheck> {
  let stdout = "";
  let code = 0;
  let failure: unknown = null;
  try {
    ({ stdout } = await run(
      "ssh",
      [
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=5",
        `${sandboxName}.sbx`,
        cloneCheckScript(cwd),
      ],
      { timeout: COMMAND_TIMEOUT_MS },
    ));
  } catch (error) {
    failure = error;
    code = exitCode(error) ?? -1;
  }
  const check = parseCloneCheck(stdout, code);
  if (check !== null) {
    return check;
  }
  return failure === null
    ? { kind: "failed", reason: "clone check gave an unexpected answer" }
    : { kind: "failed", reason: describeFailure("ssh", failure).message };
}

/** Fetches all branches of the sandbox into `refs/sandboxes/<name>/*` of the main checkout. */
export async function fetchSandbox(
  cwd: string,
  sandboxName: string,
  run: RunCommand = execCommand,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    await gitWrite(run, cwd, ["fetch", sandboxRemote(sandboxName)], REMOVAL_TIMEOUT_MS);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: describeFailure("git fetch", error, REMOVAL_TIMEOUT_MS).message };
  }
}

/** Whether the main checkout has `commit`, i.e. the fetch brought it. */
export async function hasCommit(
  cwd: string,
  commit: string,
  run: RunCommand = execCommand,
): Promise<Presence> {
  try {
    const found = await tryGit(run, cwd, ["cat-file", "-e", `${commit}^{commit}`], [1, 128]);
    return found === null ? { kind: "missing" } : { kind: "present" };
  } catch (error) {
    return { kind: "failed", reason: describeFailure("git cat-file", error).message };
  }
}

/**
 * Removes the sandbox with `sbx env rm` in the main checkout, which holds its `sbxenv.yaml`.
 * `--force` skips the confirmation; the commits are fetched by then.
 */
export async function removeSandbox(
  cwd: string,
  sandboxName: string,
  run: RunCommand = execCommand,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    await run("sbx", ["env", "rm", "--force", "--name", sandboxName], {
      timeout: REMOVAL_TIMEOUT_MS,
      cwd,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: describeFailure("sbx env rm", error, REMOVAL_TIMEOUT_MS).message };
  }
}
