import { COMMAND_TIMEOUT_MS, exitCode, type RunCommand } from "./run-command";

export const GIT_TIMEOUT_MS = COMMAND_TIMEOUT_MS;

/**
 * Runs a read-only git command in `cwd` and returns its stdout. `--no-optional-locks` keeps
 * commands such as `git status` from refreshing and rewriting the index.
 */
export async function git(run: RunCommand, cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["--no-optional-locks", "-C", cwd, ...args], {
    timeout: GIT_TIMEOUT_MS,
  });
  return stdout;
}

/**
 * Runs a git command that changes the repository, such as `switch`. Unlike `git`, without
 * `--no-optional-locks`: writing commands must take their locks.
 */
export async function gitWrite(
  run: RunCommand,
  cwd: string,
  args: string[],
  timeout: number = GIT_TIMEOUT_MS,
): Promise<string> {
  const { stdout } = await run("git", ["-C", cwd, ...args], { timeout });
  return stdout;
}

/**
 * Like `git`, but returns `null` when git exits with one of `notFoundCodes`, which is how
 * commands such as `rev-parse --verify --quiet` or `cat-file -e` report a missing object.
 */
export async function tryGit(
  run: RunCommand,
  cwd: string,
  args: string[],
  notFoundCodes: readonly number[] = [1],
): Promise<string | null> {
  try {
    return await git(run, cwd, args);
  } catch (error) {
    const code = exitCode(error);
    if (code !== undefined && notFoundCodes.includes(code)) {
      return null;
    }
    throw error;
  }
}

export interface WorktreeEntry {
  path: string;
  /** Full ref such as `refs/heads/main`; `null` for a detached or bare worktree. */
  branch: string | null;
}

export function parseWorktreeList(porcelain: string): WorktreeEntry[] {
  const entries: WorktreeEntry[] = [];
  for (const block of porcelain.split(/\n\s*\n/)) {
    const lines = block.split("\n");
    const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
    if (path === undefined) {
      continue;
    }
    const branch = lines.find((line) => line.startsWith("branch "))?.slice("branch ".length);
    entries.push({ path, branch: branch ?? null });
  }
  return entries;
}
