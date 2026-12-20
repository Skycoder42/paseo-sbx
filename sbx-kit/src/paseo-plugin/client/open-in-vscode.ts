/**
 * The "Open in VS Code" header button of every workspace on this sandbox host (M19). The button
 * decides nothing: a press sends an action over the bridge of the paseo-sbx plugin on the Mac,
 * which checks and runs it. The bridge is how the two plugins talk: Paseo runs the client bundles
 * of all plugins in one JS realm, plugin RPC to another host does not exist.
 *
 * No runtime imports: Paseo bundles this plugin in the sandbox without dependencies.
 */

/** Must match `BRIDGE_KEY` and `BRIDGE_VERSION` in `plugin/shared/sandbox-actions.ts`. */
export const BRIDGE_KEY = Symbol.for("paseo-sbx/bridge");
export const BRIDGE_VERSION = 1;

export const BUTTON_ID = "open-in-vscode";
export const BUTTON_TITLE = "Open in VS Code";
export const BUTTON_ICON = "SquareCode";
export const MISSING_BRIDGE = "paseo-sbx is not running on the Mac (or too old)";

/** The action for the Mac; it names the workspace only, the Mac finds the rest itself. */
export interface OpenInEditorAction {
  type: "open-in-editor";
  editor: "vscode";
  workspaceId: string;
}

interface Bridge {
  version: unknown;
  send(action: unknown): Promise<void>;
}

function isBridge(value: unknown): value is Bridge {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { send?: unknown }).send === "function"
  );
}

/** Sends the action over the bridge on `target`; rejects when the Mac plugin is missing. */
export async function sendAction(
  target: Record<PropertyKey, unknown>,
  action: OpenInEditorAction,
): Promise<void> {
  const bridge = target[BRIDGE_KEY];
  if (!isBridge(bridge) || bridge.version !== BRIDGE_VERSION) {
    throw new Error(MISSING_BRIDGE);
  }
  await bridge.send(action);
}

/** Which buttons to add and which to remove so that exactly `wanted` have one. */
export function diffButtons(
  current: ReadonlySet<string>,
  wanted: ReadonlySet<string>,
): { add: string[]; remove: string[] } {
  return {
    add: [...wanted].filter((id) => !current.has(id)),
    remove: [...current].filter((id) => !wanted.has(id)),
  };
}

export interface Removable {
  remove(): void;
}

/** One button per workspace id; `sync` adds and removes buttons, `clear` removes them all. */
export function createButtonSet(add: (workspaceId: string) => Removable): {
  sync(wanted: ReadonlySet<string>): void;
  clear(): void;
} {
  const buttons = new Map<string, Removable>();
  const sync = (wanted: ReadonlySet<string>) => {
    const diff = diffButtons(new Set(buttons.keys()), wanted);
    for (const id of diff.remove) {
      buttons.get(id)?.remove();
      buttons.delete(id);
    }
    for (const id of diff.add) {
      buttons.set(id, add(id));
    }
  };
  return { sync, clear: () => sync(new Set()) };
}

/** The fields of a workspace read here. */
export interface WorkspaceEntry {
  id: string;
  archivingAt?: string | null;
}

/** The ids of the workspaces that get a button: all but those being archived. */
export function workspaceIds(entries: readonly WorkspaceEntry[]): Set<string> {
  return new Set(entries.filter((entry) => !entry.archivingAt).map((entry) => entry.id));
}

/** Applies a `workspace_update` to `ids`; other messages change nothing. Returns the new set. */
export function applyUpdate(ids: ReadonlySet<string>, message: unknown): ReadonlySet<string> {
  const { type, payload } = (message ?? {}) as { type?: unknown; payload?: unknown };
  if (type !== "workspace_update" || typeof payload !== "object" || payload === null) {
    return ids;
  }
  const update = payload as {
    kind?: unknown;
    id?: unknown;
    workspace?: WorkspaceEntry;
  };
  const next = new Set(ids);
  if (update.kind === "remove" && typeof update.id === "string") {
    next.delete(update.id);
  } else if (update.kind === "upsert" && typeof update.workspace?.id === "string") {
    if (update.workspace.archivingAt) {
      next.delete(update.workspace.id);
    } else {
      next.add(update.workspace.id);
    }
  } else {
    return ids;
  }
  return next;
}

/** The subset of `client.paseo.workspaces` used to watch the workspaces of this host. */
export interface WorkspaceSource {
  list(options: { subscribe: {} }): Promise<{
    entries: readonly WorkspaceEntry[];
    subscription: {
      subscribe(observer: {
        snapshot(snapshot: { entries: readonly WorkspaceEntry[] }): void;
        update(message: unknown): void;
        error?(error: unknown): void;
      }): () => void;
      release(): Promise<void>;
    };
  }>;
}

/**
 * Watches the workspaces of this host and calls `onChange` with the ids that get a button.
 * Returns how to stop watching. Only the first page of the list counts, enough for a sandbox.
 */
export function watchWorkspaces(
  source: WorkspaceSource,
  onChange: (ids: ReadonlySet<string>) => void,
  onError: (error: unknown) => void,
): () => void {
  let stopped = false;
  let stop = () => {};
  source.list({ subscribe: {} }).then(({ entries, subscription }) => {
    const release = () => {
      subscription.release().catch(onError);
    };
    if (stopped) {
      release();
      return undefined;
    }
    let ids: ReadonlySet<string> = workspaceIds(entries);
    onChange(ids);
    const unsubscribe = subscription.subscribe({
      snapshot: (snapshot) => {
        ids = workspaceIds(snapshot.entries);
        onChange(ids);
      },
      update: (message) => {
        const next = applyUpdate(ids, message);
        if (next !== ids) {
          ids = next;
          onChange(ids);
        }
      },
      error: onError,
    });
    stop = () => {
      unsubscribe();
      release();
    };
    return undefined;
  }, onError);
  return () => {
    stopped = true;
    stop();
  };
}
