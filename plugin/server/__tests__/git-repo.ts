import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Git settings that make test repos independent of the machine's git configuration. */
export const GIT_TEST_ENV = {
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  // Untranslated git messages, so tests can match them on any machine locale.
  LC_ALL: "C",
  GIT_AUTHOR_NAME: "paseo-sbx test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "paseo-sbx test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const created: string[] = [];

/** A fresh, empty directory that `removeTempDirs` deletes. Symlinks are resolved. */
export function tempDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "paseo-sbx-test-")));
  created.push(dir);
  return dir;
}

export function removeTempDirs(): void {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    env: { ...process.env, ...GIT_TEST_ENV },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export interface RepoSnapshot {
  head: string;
  refs: string;
  worktrees: string;
  status: string;
  indexMtimeMs: number;
  indexHash: string;
}

export class TestRepo {
  constructor(readonly path: string) {}

  git(...args: string[]): string {
    return runGit(this.path, args);
  }

  write(files: Record<string, string>): void {
    for (const [file, content] of Object.entries(files)) {
      const full = join(this.path, file);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
  }

  /** Writes `files`, stages everything and commits. Returns the new commit. */
  commit(message: string, files: Record<string, string> = {}): string {
    this.write(files);
    this.git("add", "--all");
    this.git("commit", "--quiet", "--allow-empty", "-m", message);
    return this.head();
  }

  head(ref = "HEAD"): string {
    return this.git("rev-parse", ref).trim();
  }

  snapshot(): RepoSnapshot {
    const gitDir = join(this.path, ".git");
    const index = join(gitDir, "index");
    return {
      head: readFileSync(join(gitDir, "HEAD"), "utf8"),
      refs: this.git("--no-optional-locks", "show-ref"),
      worktrees: this.git("--no-optional-locks", "worktree", "list", "--porcelain"),
      status: this.git("--no-optional-locks", "status", "--porcelain"),
      indexMtimeMs: statSync(index).mtimeMs,
      indexHash: createHash("sha256").update(readFileSync(index)).digest("hex"),
    };
  }
}

/** An sbxenv.yaml that includes the Paseo kit, so the preflight reports no warning. */
export const SBXENV_WITH_KIT =
  "agent: shell\nkits:\n  - docker.io/skycoder42/sbx-kit-paseo:0.18.1\n";

/** A repo on `main` with one commit that contains `sbxenv.yaml` with the Paseo kit. */
export function createRepo(): TestRepo {
  const repo = new TestRepo(tempDir());
  repo.git("init", "--quiet", "--initial-branch=main");
  repo.commit("initial", { "sbxenv.yaml": SBXENV_WITH_KIT, "README.md": "test\n" });
  return repo;
}
/** Creates `count` commits on `branch` without leaving `main`; returns the last one. */
export function commitsOn(repo: TestRepo, branch: string, count: number, prefix = branch): string {
  repo.git("checkout", "--quiet", branch);
  for (let i = 1; i <= count; i++) {
    repo.commit(`${prefix} ${i}`, { [`${prefix}-${i}.txt`]: `${i}\n` });
  }
  const head = repo.head();
  repo.git("checkout", "--quiet", "main");
  return head;
}

/** Sets `refs/remotes/<remote>/<branch>` to `commit`, as a fetch would. */
export function setRemote(repo: TestRepo, remoteBranch: string, commit: string): void {
  repo.git("update-ref", `refs/remotes/${remoteBranch}`, commit);
}
