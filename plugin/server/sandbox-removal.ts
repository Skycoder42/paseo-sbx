/**
 * Removes a sandbox whose workspace was archived (M17): saves its commits in the main checkout on
 * the Mac, removes the sandbox and then its Paseo host. When the commits cannot be saved for sure,
 * the sandbox stays and the user learns why.
 */

import type { HostList, SandboxState } from "./archive-watch";

/** The answer of the check of the clone in the sandbox. */
export type CloneCheck =
  | { kind: "clean"; head: string }
  | { kind: "no-clone" }
  | { kind: "detached" }
  | { kind: "dirty" }
  | { kind: "failed"; reason: string };

/** Whether a git object, such as a remote or a commit, exists. */
export type Presence =
  | { kind: "present" }
  | { kind: "missing" }
  | { kind: "failed"; reason: string };

/** Why a sandbox stays; rows 1–7 of the removal table plus the check after the fetch. */
export type KeepReason =
  | { kind: "checkout-unclear" }
  | { kind: "no-remote"; cwd: string }
  | { kind: "remote-check-failed"; reason: string }
  | { kind: "clone-check-failed"; reason: string }
  | { kind: "no-clone"; cwd: string }
  | { kind: "detached" }
  | { kind: "uncommitted" }
  | { kind: "fetch-failed"; reason: string }
  | { kind: "not-fetched"; head: string; cwd: string };

export type RemovalOutcome =
  | { kind: "removed"; refs: string }
  | { kind: "kept"; reason: KeepReason }
  /** `sandbox`: the commits are saved, the sandbox is not removed. `host`: only the host stays. */
  | { kind: "failed"; step: "sandbox" | "host" | "unexpected"; reason: string };

/** Exit codes of `CLONE_CHECK_SCRIPT` in `removal-probe.ts`. */
export const NO_CLONE_EXIT = 4;
export const DETACHED_EXIT = 5;

const COMMIT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

export function sandboxRemote(sandboxName: string): string {
  return `sandbox-${sandboxName}`;
}

/** Where `git fetch sandbox-<name>` mirrors the branches of the sandbox (S2). */
export function sandboxRefs(sandboxName: string): string {
  return `refs/sandboxes/${sandboxName}/*`;
}

/**
 * The answer of the clone check: exit 4 no clone, 5 detached `HEAD`, 0 with the commit id of
 * `HEAD` on the first line and `git status --porcelain` after it. `null` for any other answer.
 */
export function parseCloneCheck(stdout: string, exitCode: number): CloneCheck | null {
  if (exitCode === NO_CLONE_EXIT) {
    return { kind: "no-clone" };
  }
  if (exitCode === DETACHED_EXIT) {
    return { kind: "detached" };
  }
  if (exitCode !== 0) {
    return null;
  }
  const newline = stdout.indexOf("\n");
  const head = (newline === -1 ? stdout : stdout.slice(0, newline)).trim();
  if (!COMMIT_ID.test(head)) {
    return null;
  }
  const status = newline === -1 ? "" : stdout.slice(newline + 1);
  return status.trim().length === 0 ? { kind: "clean", head } : { kind: "dirty" };
}

/** Rows 3–6 of the removal table: why a clone that is not clean keeps the sandbox. */
export function keepReasonForClone(
  check: Exclude<CloneCheck, { kind: "clean" }>,
  cwd: string,
): KeepReason {
  switch (check.kind) {
    case "no-clone":
      return { kind: "no-clone", cwd };
    case "detached":
      return { kind: "detached" };
    case "dirty":
      return { kind: "uncommitted" };
    case "failed":
      return { kind: "clone-check-failed", reason: check.reason };
  }
}

export interface Notification {
  title: string;
  body: string;
}

/** The log line and the notification for the outcome of a removal. */
export function describeRemoval(
  sandboxName: string,
  outcome: RemovalOutcome,
): { log: string; notification: Notification } {
  const manual = `sbx rm --force ${sandboxName}`;
  switch (outcome.kind) {
    case "removed":
      // The app keeps a host its daemon removed (Paseo bug #8862), and only the user can remove
      // it there, so this one is a notification too.
      return {
        log: `${sandboxName}: removed (commits in ${outcome.refs})`,
        notification: {
          title: "Sandbox removed",
          body: `${sandboxName}: its commits are in ${outcome.refs}. Paseo still lists its host; remove it in Settings → Hosts (Paseo bug #8862).`,
        },
      };
    case "kept": {
      const reason = keepReasonText(sandboxName, outcome.reason);
      return {
        log: `${sandboxName}: kept (${reason})`,
        notification: {
          title: "Sandbox not removed",
          body: `${sandboxName}: ${reason}. ${keepHint(outcome.reason, manual)}`,
        },
      };
    }
    case "failed":
      return {
        log: `${sandboxName}: removal failed (${outcome.reason})`,
        notification: {
          title: "Sandbox removal failed",
          body: `${sandboxName}: ${outcome.reason}. ${failedHint(sandboxName, outcome.step, manual)}`,
        },
      };
  }
}

function keepReasonText(sandboxName: string, reason: KeepReason): string {
  switch (reason.kind) {
    case "checkout-unclear":
      return "checkout unclear";
    case "no-remote":
      return `no remote ${sandboxRemote(sandboxName)} in ${reason.cwd}`;
    case "no-clone":
      return `no clone at ${reason.cwd}`;
    case "detached":
      return "detached HEAD";
    case "uncommitted":
      return "uncommitted changes";
    case "not-fetched":
      return `commit ${reason.head.slice(0, 12)} not in ${reason.cwd} after fetch`;
    case "remote-check-failed":
    case "clone-check-failed":
    case "fetch-failed":
      return reason.reason;
  }
}

function keepHint(reason: KeepReason, manual: string): string {
  switch (reason.kind) {
    case "uncommitted":
      return `Commit or discard the changes in the sandbox, or remove it with: ${manual}`;
    case "detached":
      return `Check out a branch in the sandbox, or remove it with: ${manual}`;
    default:
      return `The plugin tries again on its next check. To remove it by hand, save its commits first, then run: ${manual}`;
  }
}

function failedHint(sandboxName: string, step: "sandbox" | "host" | "unexpected", manual: string) {
  switch (step) {
    case "sandbox":
      return `Its commits are in ${sandboxRefs(sandboxName)}. Remove it with: ${manual}`;
    case "host":
      return "The sandbox is gone. Remove its host in Settings → Hosts.";
    case "unexpected":
      return "The plugin tries again on its next check.";
  }
}

/** The commands behind a removal; each turns every failure into a value and never throws. */
export interface RemovalDeps {
  hasSandboxRemote(cwd: string, sandboxName: string): Promise<Presence>;
  checkClone(sandboxName: string, cwd: string): Promise<CloneCheck>;
  fetchSandbox(
    cwd: string,
    sandboxName: string,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  hasCommit(cwd: string, commit: string): Promise<Presence>;
  removeSandbox(
    cwd: string,
    sandboxName: string,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
}

/**
 * Removes one archived sandbox, step by step after the removal table; the first step that fails
 * ends it. Nothing is destroyed before the fetch brought the commit of `HEAD` to the main
 * checkout. Returns `null` when `signal` aborted before the removal of the sandbox started; once
 * the sandbox is removed, its host is removed too.
 */
export async function removeArchivedSandbox(
  deps: RemovalDeps,
  hosts: Pick<HostList, "remove">,
  sandboxName: string,
  state: Extract<SandboxState, { kind: "archived" }>,
  signal?: AbortSignal,
): Promise<RemovalOutcome | null> {
  const kept = (reason: KeepReason): RemovalOutcome => ({ kind: "kept", reason });
  const { cwd } = state;
  if (cwd === null) {
    return kept({ kind: "checkout-unclear" });
  }
  if (isAborted(signal)) {
    return null;
  }
  const remote = await deps.hasSandboxRemote(cwd, sandboxName);
  if (remote.kind === "missing") {
    return kept({ kind: "no-remote", cwd });
  }
  if (remote.kind === "failed") {
    return kept({ kind: "remote-check-failed", reason: remote.reason });
  }
  if (isAborted(signal)) {
    return null;
  }
  const clone = await deps.checkClone(sandboxName, cwd);
  if (clone.kind !== "clean") {
    return kept(keepReasonForClone(clone, cwd));
  }
  if (isAborted(signal)) {
    return null;
  }
  const fetched = await deps.fetchSandbox(cwd, sandboxName);
  if (!fetched.ok) {
    return kept({ kind: "fetch-failed", reason: fetched.reason });
  }
  const commit = await deps.hasCommit(cwd, clone.head);
  if (commit.kind === "missing") {
    return kept({ kind: "not-fetched", head: clone.head, cwd });
  }
  if (commit.kind === "failed") {
    return kept({ kind: "fetch-failed", reason: commit.reason });
  }
  if (isAborted(signal)) {
    return null;
  }
  const removed = await deps.removeSandbox(cwd, sandboxName);
  if (!removed.ok) {
    return { kind: "failed", step: "sandbox", reason: removed.reason };
  }
  try {
    await hosts.remove(state.registrationId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "failed", step: "host", reason: `host removal failed: ${message}` };
  }
  return { kind: "removed", refs: sandboxRefs(sandboxName) };
}

/** A function, so TypeScript does not narrow `signal.aborted` across the awaits in between. */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}
