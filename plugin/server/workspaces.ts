import { canonical } from "./paths";

/** A JSON value as Paseo stores it in entity metadata (same shape as the SDK's `JsonValue`). */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

/** The fields of a Paseo workspace descriptor that the checks below read. */
export interface WorkspaceEntry {
  id: string;
  /** The resolved display name: the user's title if set, else derived from branch or directory. */
  name: string;
  /** Always set: the daemon falls back to the project root when it has no own directory. */
  workspaceDirectory: string;
  /** Set while the workspace is being archived. */
  archivingAt?: string | null;
  /** Free-form metadata; the plugin marks the workspace it creates for the terminal here. */
  metadata?: Readonly<Record<string, JsonValue>> | null;
}

/** Marks the workspace the plugin creates in the main checkout to run the sandbox terminal in. */
export const TERMINAL_WORKSPACE_METADATA = { "paseo-sbx": { role: "terminal" } } as const;

/** Whether the plugin created this workspace for the terminal, i.e. it carries the marker. */
export function isTerminalWorkspace(entry: WorkspaceEntry): boolean {
  const value = entry.metadata?.["paseo-sbx"];
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, JsonValue>)["role"] === "terminal"
  );
}

export interface WorkspacePage {
  entries: readonly WorkspaceEntry[];
  pageInfo: { nextCursor: string | null; hasMore: boolean };
}

/** The subset of `context.paseo.workspaces.list` this plugin uses. */
export type ListWorkspaces = (options: {
  filter: { projectId: string };
  page: { limit: number; cursor?: string };
}) => Promise<WorkspacePage>;

/** The subset of `context.paseo.workspaces.create` this plugin uses. */
export type CreateWorkspace = (options: {
  source: { kind: "directory"; path: string; projectId: string };
  title: string;
  metadata: Record<string, JsonValue>;
}) => Promise<{ id: string }>;

/** The largest page the daemon accepts. */
const PAGE_LIMIT = 200;

/**
 * Returns the project's workspaces that work directly in `mainCheckout`, i.e. whose files change
 * when the main checkout switches branches. Worktree workspaces have their own directory and never
 * count; workspaces being archived are skipped. Throws if the daemon query fails.
 */
async function workspacesOnCheckout(
  list: ListWorkspaces,
  projectId: string,
  mainCheckout: string,
): Promise<WorkspaceEntry[]> {
  const entries: WorkspaceEntry[] = [];
  let cursor: string | undefined;
  do {
    // Pages depend on the previous cursor, so they cannot be fetched in parallel.
    // oxlint-disable-next-line no-await-in-loop
    const page = await list({
      filter: { projectId },
      page: cursor === undefined ? { limit: PAGE_LIMIT } : { limit: PAGE_LIMIT, cursor },
    });
    entries.push(...page.entries);
    cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
  } while (cursor !== undefined);

  const active = entries.filter(
    (entry) => entry.archivingAt === undefined || entry.archivingAt === null,
  );
  const directories = await Promise.all(active.map((entry) => canonical(entry.workspaceDirectory)));
  return active.filter((_entry, index) => directories[index] === mainCheckout);
}

/**
 * Returns the names of the user's workspaces that work directly in `mainCheckout`. The workspace
 * the plugin created for the terminal is left out: switching its branch is the point. Throws if
 * the daemon query fails.
 */
export async function findWorkspacesOnCheckout(
  list: ListWorkspaces,
  projectId: string,
  mainCheckout: string,
): Promise<string[]> {
  const matches = await workspacesOnCheckout(list, projectId, mainCheckout);
  return matches.filter((entry) => !isTerminalWorkspace(entry)).map((entry) => entry.name);
}

/**
 * Returns a workspace in `mainCheckout` to open the sandbox terminal in: the one marked as the
 * plugin's, else the first match, else a newly created one, marked and titled `title`. `marked`
 * tells whether the result is the plugin's own workspace. Throws if listing or creating fails.
 */
export async function ensureCheckoutWorkspace(
  list: ListWorkspaces,
  create: CreateWorkspace,
  projectId: string,
  mainCheckout: string,
  title: string,
): Promise<{ id: string; created: boolean; marked: boolean }> {
  const matches = await workspacesOnCheckout(list, projectId, mainCheckout);
  const existing = matches.find(isTerminalWorkspace) ?? matches[0];
  if (existing !== undefined) {
    return { id: existing.id, created: false, marked: isTerminalWorkspace(existing) };
  }
  const { id } = await create({
    source: { kind: "directory", path: mainCheckout, projectId },
    title,
    metadata: TERMINAL_WORKSPACE_METADATA,
  });
  return { id, created: true, marked: true };
}
