import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findWorkspacesOnCheckout,
  type ListWorkspaces,
  type WorkspaceEntry,
  type WorkspacePage,
} from "../workspaces";
import { removeTempDirs, tempDir } from "./git-repo";

const PROJECT_ID = "project-1";

function entry(name: string, workspaceDirectory: string, archivingAt: string | null = null) {
  return { name, workspaceDirectory, archivingAt } satisfies WorkspaceEntry;
}

function single(...entries: WorkspaceEntry[]): ListWorkspaces {
  return () => Promise.resolve({ entries, pageInfo: { nextCursor: null, hasMore: false } });
}

let main: string;

beforeEach(() => {
  main = tempDir();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  removeTempDirs();
  vi.restoreAllMocks();
});

describe("findWorkspacesOnCheckout", () => {
  it("finds a workspace whose directory is the main checkout", async () => {
    const list = single(entry("Fix login", main));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual(["Fix login"]);
  });

  it("finds nothing when no workspace works there", async () => {
    const other = tempDir();
    const list = single(entry("Elsewhere", other));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual([]);
    expect(await findWorkspacesOnCheckout(single(), PROJECT_ID, main)).toEqual([]);
  });

  it("ignores worktree workspaces of the same project", async () => {
    // Shape as logged by the daemon: worktrees report their own directory.
    const list = single(entry("Worktree", tempDir()));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual([]);
  });

  it("resolves symlinks before comparing", async () => {
    const link = join(tempDir(), "link");
    symlinkSync(main, link);
    const list = single(entry("Via link", link));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual(["Via link"]);
  });

  it("compares the real path, not a subdirectory", async () => {
    const sub = join(main, "sub");
    mkdirSync(sub);
    const list = single(entry("Sub", sub));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual([]);
  });

  it("ignores workspaces that are being archived", async () => {
    const list = single(entry("Archiving", main, "2026-11-29T10:00:00Z"));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual([]);
  });

  it("reads all pages, filtered by project", async () => {
    const pages: Record<string, WorkspacePage> = {
      first: {
        entries: [entry("One", main)],
        pageInfo: { nextCursor: "c2", hasMore: true },
      },
      c2: {
        entries: [entry("Other", tempDir())],
        pageInfo: { nextCursor: "c3", hasMore: true },
      },
      c3: {
        entries: [entry("Two", main)],
        pageInfo: { nextCursor: "c4", hasMore: false },
      },
    };
    const list = vi.fn<ListWorkspaces>(({ page }) =>
      Promise.resolve(pages[page.cursor ?? "first"] as WorkspacePage),
    );

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual(["One", "Two"]);
    expect(list.mock.calls.map(([options]) => options)).toEqual([
      { filter: { projectId: PROJECT_ID }, page: { limit: 200 } },
      { filter: { projectId: PROJECT_ID }, page: { limit: 200, cursor: "c2" } },
      { filter: { projectId: PROJECT_ID }, page: { limit: 200, cursor: "c3" } },
    ]);
  });

  it("passes errors of the query on", async () => {
    const list: ListWorkspaces = () => Promise.reject(new Error("daemon gone"));

    await expect(findWorkspacesOnCheckout(list, PROJECT_ID, main)).rejects.toThrow("daemon gone");
  });
});
