import { canonical } from "./paths";

/** The fields of a Paseo workspace descriptor that the checks below read. */
export interface WorkspaceEntry {
  /** The resolved display name: the user's title if set, else derived from branch or directory. */
  name: string;
  /** Always set: the daemon falls back to the project root when it has no own directory. */
  workspaceDirectory: string;
  /** Set while the workspace is being archived. */
  archivingAt?: string | null;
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

/** The largest page the daemon accepts. */
const PAGE_LIMIT = 200;

/**
 * Returns the names of the project's workspaces that work directly in `mainCheckout`, i.e. whose
 * files change when the main checkout switches branches. Worktree workspaces have their own
 * directory and never count; archived workspaces are not listed by the daemon at all. Throws if
 * the daemon query fails.
 */
export async function findWorkspacesOnCheckout(
  list: ListWorkspaces,
  projectId: string,
  mainCheckout: string,
): Promise<string[]> {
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
  return active
    .filter((_entry, index) => directories[index] === mainCheckout)
    .map((entry) => entry.name);
}
