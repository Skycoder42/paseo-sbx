import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import type { BlockReason, PreflightWarning, Target, preflightRpc } from "../shared/preflight";
import { preflightFingerprint } from "./fingerprint";
import { git, parseWorktreeList, tryGit } from "./git";
import { PASEO_KIT_REPOSITORY, referencesPaseoKit } from "./paseo-kit";
import { canonical } from "./paths";
import { describeFailure, type RunCommand } from "./run-command";
import { findWorkspacesOnCheckout, type ListWorkspaces } from "./workspaces";

export type PreflightInput = RpcInput<typeof preflightRpc>;
export type PreflightOutput = RpcOutput<typeof preflightRpc>;

export const SBXENV_FILE = "sbxenv.yaml";
/** User defaults that `sbx env` merges into the project's sbxenv.yaml. */
export const USER_SBXENV_FILE = ".sbxenv.yaml";

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

class Blocked extends Error {
  constructor(
    readonly reason: BlockReason,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Checks, without changing anything, whether a sandbox can be created from the project at
 * `rootPath` for the base and branch chosen in the New workspace dialog. Stops at the first
 * problem and reports it as `blocked`; never throws. `listWorkspaces` is the daemon's
 * `workspaces.list`, used to warn about workspaces that work in the main checkout.
 */
export async function runPreflight(
  input: PreflightInput,
  listWorkspaces: ListWorkspaces,
  run: RunCommand = execCommand,
): Promise<PreflightOutput> {
  let result: PreflightOutput;
  try {
    result = await check(input, listWorkspaces, run);
  } catch (error) {
    result =
      error instanceof Blocked
        ? { status: "blocked", reason: error.reason, message: error.message }
        : {
            status: "blocked",
            reason: "git-failed",
            message: describeFailure("git", error).message,
          };
  }
  const outcome = result.status === "ready" ? "ready" : `blocked/${result.reason}`;
  console.log(`paseo-sbx: repo.preflight ${input.rootPath} -> ${outcome}`);
  return result;
}

async function check(
  input: PreflightInput,
  listWorkspaces: ListWorkspaces,
  run: RunCommand,
): Promise<PreflightOutput> {
  const { baseRef } = input;
  if (baseRef.type === "change-request") {
    throw new Blocked(
      "change-request-unsupported",
      `Pull request #${baseRef.number} as base is not supported yet. Pick a branch as base.`,
    );
  }
  const mainCheckout = await findMainCheckout(run, input.rootPath);
  await ensureClean(run, mainCheckout);
  const { target, targetCommit } = await resolveTarget(
    run,
    mainCheckout,
    baseRef.name,
    input.branch,
  );
  if (target.kind === "existing") {
    await ensureNotCheckedOutElsewhere(run, mainCheckout, target.branch);
  }
  await ensureSbxenv(run, mainCheckout, target, targetCommit);
  const warnings: PreflightWarning[] = [];
  const kitWarning = await checkPaseoKit(run, mainCheckout, target, targetCommit);
  if (kitWarning !== null) {
    warnings.push(kitWarning);
  }
  const workspaceWarning = await checkWorkspaces(listWorkspaces, input.projectId, mainCheckout);
  if (workspaceWarning !== null) {
    warnings.push(workspaceWarning);
  }
  const currentBranch = await tryGit(run, mainCheckout, [
    "symbolic-ref",
    "--quiet",
    "--short",
    "HEAD",
  ]);
  const state = {
    mainCheckout,
    currentBranch: currentBranch === null ? null : currentBranch.trim(),
    target,
    targetCommit,
    warnings,
  };
  return { status: "ready", ...state, fingerprint: preflightFingerprint(input, state) };
}

async function findMainCheckout(run: RunCommand, rootPath: string): Promise<string> {
  const info = await tryGit(
    run,
    rootPath,
    [
      "rev-parse",
      "--is-bare-repository",
      "--path-format=absolute",
      "--git-dir",
      "--git-common-dir",
    ],
    [128],
  );
  if (info === null) {
    throw new Blocked("not-a-repository", `${rootPath} is not a Git repository.`);
  }
  const [bare, gitDir = "", commonDir = ""] = lines(info);
  if (bare === "true") {
    throw new Blocked("not-main-checkout", `${rootPath} is a bare repository without a checkout.`);
  }
  if ((await canonical(gitDir)) === (await canonical(commonDir))) {
    return canonical(lines(await git(run, rootPath, ["rev-parse", "--show-toplevel"]))[0] ?? "");
  }
  // rootPath is a linked worktree: its main checkout owns the common `.git` directory.
  const notFound = new Blocked(
    "not-main-checkout",
    `${rootPath} is a linked worktree, and its main checkout was not found.`,
  );
  if (basename(commonDir) !== ".git") {
    throw notFound;
  }
  const candidate = dirname(commonDir);
  const main = await tryGit(
    run,
    candidate,
    ["rev-parse", "--is-bare-repository", "--show-toplevel"],
    [128],
  );
  const [mainBare, mainTop] = main === null ? [] : lines(main);
  if (mainBare !== "false" || mainTop === undefined) {
    throw notFound;
  }
  return canonical(mainTop);
}

async function ensureClean(run: RunCommand, mainCheckout: string): Promise<void> {
  const status = lines(
    await git(run, mainCheckout, ["status", "--porcelain", "--untracked-files=normal"]),
  );
  if (status.length === 0) {
    return;
  }
  const shown = status.slice(0, 3).map((line) => line.slice(3));
  const more = status.length > shown.length ? ", …" : "";
  const noun = status.length === 1 ? "change" : "changes";
  throw new Blocked(
    "dirty",
    `${mainCheckout} has ${status.length} uncommitted ${noun} (${shown.join(", ")}${more}). Commit or stash them first.`,
  );
}

async function resolveTarget(
  run: RunCommand,
  mainCheckout: string,
  baseName: string,
  branch: string | null,
): Promise<{ target: Target; targetCommit: string }> {
  const fullBase = (
    (await tryGit(run, mainCheckout, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--symbolic-full-name",
      baseName,
    ])) ?? ""
  ).trim();
  const isLocal = fullBase.startsWith(HEADS);
  const isRemote = fullBase.startsWith(REMOTES);

  if (branch !== null) {
    if (!(isLocal || isRemote)) {
      throw new Blocked("base-not-found", `The base ${baseName} is not a local or remote branch.`);
    }
    await ensureNewBranch(run, mainCheckout, branch);
    return {
      target: { kind: "new", branch, startPoint: fullBase },
      targetCommit: await commitOf(run, mainCheckout, fullBase),
    };
  }

  if (isLocal) {
    const name = fullBase.slice(HEADS.length);
    return {
      target: { kind: "existing", branch: name, remote: null },
      targetCommit: await commitOf(run, mainCheckout, fullBase),
    };
  }
  if (!isRemote) {
    throw new Blocked("base-not-found", `The base ${baseName} is not a local or remote branch.`);
  }

  const name = await remoteBranchName(run, mainCheckout, fullBase);
  const localRef = `${HEADS}${name}`;
  if (!(await refExists(run, mainCheckout, localRef))) {
    await ensureValidBranchName(run, mainCheckout, name);
    return {
      target: { kind: "new", branch: name, startPoint: fullBase },
      targetCommit: await commitOf(run, mainCheckout, fullBase),
    };
  }

  const counts = await git(run, mainCheckout, [
    "rev-list",
    "--left-right",
    "--count",
    `${localRef}...${fullBase}`,
  ]);
  const [ahead = 0, behind = 0] = counts.trim().split(/\s+/).map(Number);
  const remoteName = fullBase.slice(REMOTES.length);
  if (ahead > 0 && behind > 0) {
    throw new Blocked(
      "diverged-from-remote",
      `Local ${name} and ${remoteName} have diverged (${ahead} ahead, ${behind} behind). Merge or rebase first, or pick ${name} as base to use the local state.`,
    );
  }
  return {
    target: { kind: "existing", branch: name, remote: { ref: fullBase, ahead, behind } },
    targetCommit: await commitOf(run, mainCheckout, behind > 0 ? fullBase : localRef),
  };
}

async function remoteBranchName(run: RunCommand, cwd: string, fullRef: string): Promise<string> {
  const rest = fullRef.slice(REMOTES.length);
  // Remote names may contain slashes. Git rejects a remote whose name is a prefix of another,
  // so at most one remote matches.
  const remote = lines(await git(run, cwd, ["remote"])).find((name) => rest.startsWith(`${name}/`));
  return remote === undefined ? rest.slice(rest.indexOf("/") + 1) : rest.slice(remote.length + 1);
}

async function ensureNewBranch(run: RunCommand, cwd: string, branch: string): Promise<void> {
  await ensureValidBranchName(run, cwd, branch);
  if (await refExists(run, cwd, `${HEADS}${branch}`)) {
    throw new Blocked(
      "branch-exists",
      `A branch named ${branch} already exists. Pick another name, or leave the name empty and pick ${branch} as base to continue on it.`,
    );
  }
}

async function ensureValidBranchName(run: RunCommand, cwd: string, branch: string): Promise<void> {
  if ((await tryGit(run, cwd, ["check-ref-format", "--branch", branch], [128])) === null) {
    throw new Blocked("invalid-branch-name", `${branch} is not a valid branch name.`);
  }
}

async function ensureNotCheckedOutElsewhere(
  run: RunCommand,
  mainCheckout: string,
  branch: string,
): Promise<void> {
  const ref = `${HEADS}${branch}`;
  const worktrees = parseWorktreeList(
    await git(run, mainCheckout, ["worktree", "list", "--porcelain"]),
  );
  const holders = worktrees.filter((worktree) => worktree.branch === ref);
  const paths = await Promise.all(holders.map((worktree) => canonical(worktree.path)));
  const other = holders.find((_worktree, index) => paths[index] !== mainCheckout);
  if (other !== undefined) {
    throw new Blocked(
      "checked-out-elsewhere",
      `${branch} is checked out in the worktree ${other.path}. Remove that worktree or pick another branch.`,
    );
  }
}

async function ensureSbxenv(
  run: RunCommand,
  cwd: string,
  target: Target,
  targetCommit: string,
): Promise<void> {
  const found = await tryGit(run, cwd, ["cat-file", "-e", `${targetCommit}:${SBXENV_FILE}`], [128]);
  if (found === null) {
    const where =
      target.kind === "new"
        ? `${shortRef(target.startPoint)}, the start of the new branch ${target.branch}`
        : target.branch;
    throw new Blocked("no-sbxenv", `There is no ${SBXENV_FILE} in the root of ${where}.`);
  }
}

/**
 * Warns when neither the target's sbxenv.yaml nor the user defaults in `~/.sbxenv.yaml` include
 * the Paseo kit. Not a block: the kit may come from a local path or a fork the check cannot see.
 */
async function checkPaseoKit(
  run: RunCommand,
  cwd: string,
  target: Target,
  targetCommit: string,
): Promise<PreflightWarning | null> {
  const project = await git(run, cwd, ["show", `${targetCommit}:${SBXENV_FILE}`]);
  if (referencesPaseoKit(project)) {
    return null;
  }
  const userFile = join(homedir(), USER_SBXENV_FILE);
  const user = await readOptional(userFile);
  if (user !== null && referencesPaseoKit(user)) {
    return null;
  }
  return {
    reason: "no-paseo-kit",
    message: `The ${SBXENV_FILE} of ${describeTarget(target)} does not include the Paseo kit (${PASEO_KIT_REPOSITORY})${user === null ? "" : `, and neither does ${userFile}`}. Without it, the sandbox has no Paseo daemon and cannot be added as a host.`,
  };
}

/**
 * Warns when Paseo workspaces work directly in the main checkout: continuing switches its branch
 * under them. Not a block, and a failed query only turns into a warning.
 */
async function checkWorkspaces(
  listWorkspaces: ListWorkspaces,
  projectId: string,
  mainCheckout: string,
): Promise<PreflightWarning | null> {
  let names: string[];
  try {
    names = await findWorkspacesOnCheckout(listWorkspaces, projectId, mainCheckout);
  } catch (error) {
    console.error(`paseo-sbx: listing the workspaces of ${projectId} failed`, error);
    return {
      reason: "workspaces-unknown",
      message: `Could not check whether open workspaces work in ${mainCheckout}. If one does, continuing changes its files.`,
    };
  }
  if (names.length === 0) {
    return null;
  }
  const quoted = names.map((name) => `“${name}”`);
  const list =
    quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`;
  const subject = names.length === 1 ? `Workspace ${list} works` : `Workspaces ${list} work`;
  return {
    reason: "workspace-on-checkout",
    message: `${subject} in ${mainCheckout}. Continuing switches its branch and changes the files there.`,
  };
}

function describeTarget(target: Target): string {
  return target.kind === "new"
    ? `${shortRef(target.startPoint)}, the start of the new branch ${target.branch},`
    : target.branch;
}

/** Reads a file, or returns `null` if it is missing or unreadable. Only feeds a warning. */
async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function refExists(run: RunCommand, cwd: string, ref: string): Promise<boolean> {
  return (await tryGit(run, cwd, ["show-ref", "--verify", "--quiet", ref])) !== null;
}

async function commitOf(run: RunCommand, cwd: string, ref: string): Promise<string> {
  return (await git(run, cwd, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
}

function shortRef(ref: string): string {
  return ref.replace(/^refs\/(?:heads|remotes)\//, "");
}

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
}
