import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CreateWorkspace,
  ensureCheckoutWorkspace,
  findWorkspacesOnCheckout,
  isTerminalWorkspace,
  type ListWorkspaces,
  type WorkspaceEntry,
  type WorkspacePage,
} from "../workspaces";
import { removeTempDirs, tempDir } from "./git-repo";

const PROJECT_ID = "project-1";
const TITLE = "[sbx-create] my-app-main-k3f9";

const MARKER = { "paseo-sbx": { role: "terminal" } };

function entry(name: string, workspaceDirectory: string, archivingAt: string | null = null) {
  return { id: `id-${name}`, name, workspaceDirectory, archivingAt } satisfies WorkspaceEntry;
}

function marked(name: string, workspaceDirectory: string) {
  return { ...entry(name, workspaceDirectory), metadata: MARKER } satisfies WorkspaceEntry;
}

function neverCreate() {
  return vi.fn<CreateWorkspace>(() => Promise.reject(new Error("must not create")));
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

  it("leaves out the workspace the plugin created for the terminal", async () => {
    const list = single(marked("Terminal", main), entry("Mine", main));

    expect(await findWorkspacesOnCheckout(list, PROJECT_ID, main)).toEqual(["Mine"]);
  });
});

describe("isTerminalWorkspace", () => {
  it("recognizes the plugin's marker", () => {
    expect(isTerminalWorkspace(marked("T", main))).toBe(true);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["a string instead of an object", { "paseo-sbx": "terminal" }],
    ["another role", { "paseo-sbx": { role: "other" } }],
  ])("rejects metadata that is %s", (_label, metadata) => {
    expect(isTerminalWorkspace({ ...entry("W", main), metadata })).toBe(false);
  });
});

describe("ensureCheckoutWorkspace", () => {
  it("reuses a workspace in the main checkout, found via a symlink", async () => {
    const link = join(tempDir(), "link");
    symlinkSync(main, link);
    const create = neverCreate();

    expect(
      await ensureCheckoutWorkspace(
        single(entry("Via link", link)),
        create,
        PROJECT_ID,
        main,
        TITLE,
      ),
    ).toEqual({ id: "id-Via link", created: false, marked: false });
    expect(create).not.toHaveBeenCalled();
  });

  it("takes the first of several matching workspaces", async () => {
    const create = neverCreate();
    const list = single(entry("First", main), entry("Second", main));

    expect(await ensureCheckoutWorkspace(list, create, PROJECT_ID, main, TITLE)).toEqual({
      id: "id-First",
      created: false,
      marked: false,
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("prefers the marked workspace over an unmarked one", async () => {
    const list = single(entry("Mine", main), marked("Terminal", main));

    expect(await ensureCheckoutWorkspace(list, neverCreate(), PROJECT_ID, main, TITLE)).toEqual({
      id: "id-Terminal",
      created: false,
      marked: true,
    });
  });

  it("creates a marked workspace when none works in the main checkout", async () => {
    const list = single(entry("Archiving", main, "2026-11-29T10:00:00Z"), entry("Wt", tempDir()));
    const create = vi.fn<CreateWorkspace>(() => Promise.resolve({ id: "new-id" }));

    expect(await ensureCheckoutWorkspace(list, create, PROJECT_ID, main, TITLE)).toEqual({
      id: "new-id",
      created: true,
      marked: true,
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      source: { kind: "directory", path: main, projectId: PROJECT_ID },
      title: TITLE,
      metadata: { "paseo-sbx": { role: "terminal" } },
    });
  });

  it("finds a workspace on a later page", async () => {
    const pages: Record<string, WorkspacePage> = {
      first: {
        entries: [entry("Other", tempDir())],
        pageInfo: { nextCursor: "c2", hasMore: true },
      },
      c2: { entries: [entry("Late", main)], pageInfo: { nextCursor: null, hasMore: false } },
    };
    const list: ListWorkspaces = ({ page }) =>
      Promise.resolve(pages[page.cursor ?? "first"] as WorkspacePage);
    const create = neverCreate();

    expect(await ensureCheckoutWorkspace(list, create, PROJECT_ID, main, TITLE)).toEqual({
      id: "id-Late",
      created: false,
      marked: false,
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("passes errors of the creation on", async () => {
    const create: CreateWorkspace = () => Promise.reject(new Error("no capability"));

    await expect(
      ensureCheckoutWorkspace(single(), create, PROJECT_ID, main, TITLE),
    ).rejects.toThrow("no capability");
  });
});
