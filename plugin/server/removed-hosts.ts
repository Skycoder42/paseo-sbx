/**
 * Remembers the sandbox hosts the plugin removed from the daemon, so the sidebar can ask the user
 * to remove them from the app too (Paseo bug #8862). Kept in a file, since the app keeps those
 * hosts across restarts of the app and the daemon.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { type RemovedHost, removedHostSchema } from "../shared/removed-hosts";

/** At most this many entries; the oldest go first. */
export const MAX_REMOVED_HOSTS = 100;

/** `$XDG_STATE_HOME/paseo-sbx/removed-hosts.json`, by default under `~/.local/state`. */
export function removedHostsFile(env: NodeJS.ProcessEnv = process.env): string {
  const stateHome = env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(stateHome, "paseo-sbx", "removed-hosts.json");
}

export interface RemovedHostsFile {
  /** The file's text, or `null` if it does not exist. */
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/** The file at `path`, written atomically. */
export function fileAt(path: string): RemovedHostsFile {
  return {
    async read() {
      try {
        return await readFile(path, "utf8");
      } catch (error) {
        if ((error as { code?: unknown }).code === "ENOENT") {
          return null;
        }
        throw error;
      }
    },
    async write(text) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.tmp`, text);
      await rename(`${path}.tmp`, path);
    },
  };
}

/** The entries of a stored file; drops what does not parse, so a broken file starts empty. */
export function parseRemovedHosts(text: string | null): RemovedHost[] {
  if (text === null) {
    return [];
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return [];
  }
  const parsed = z.array(z.unknown()).safeParse(document);
  if (!parsed.success) {
    return [];
  }
  return parsed.data.flatMap((entry) => {
    const host = removedHostSchema.safeParse(entry);
    return host.success ? [host.data] : [];
  });
}

export interface RemovedHostStore {
  /** Adds a host, replacing an entry with the same server id, and saves the list. */
  add(host: RemovedHost): Promise<void>;
  snapshot(): readonly RemovedHost[];
  /** Calls `listener` with the list now and after every change; returns the unsubscribe. */
  watch(listener: (hosts: readonly RemovedHost[]) => void): () => void;
}

/**
 * Loads the list once, lazily, and saves it after every change, one write at a time. A failing
 * read or write is logged and leaves the list in memory.
 */
export function createRemovedHostStore(
  file: RemovedHostsFile,
  log: (message: string) => void,
): RemovedHostStore {
  let hosts: readonly RemovedHost[] = [];
  const listeners = new Set<(hosts: readonly RemovedHost[]) => void>();
  const loaded = (async () => {
    try {
      hosts = parseRemovedHosts(await file.read());
      notify();
    } catch (error) {
      log(`reading the removed hosts failed: ${message(error)}`);
    }
  })();
  let saving: Promise<void> = loaded;

  function notify(): void {
    for (const listener of listeners) {
      listener(hosts);
    }
  }

  return {
    async add(host) {
      await loaded;
      const others = hosts.filter((entry) => entry.serverId !== host.serverId);
      hosts = [...others, host].slice(-MAX_REMOVED_HOSTS);
      notify();
      const text = `${JSON.stringify(hosts, null, 2)}\n`;
      saving = saving.then(() =>
        file
          .write(text)
          .catch((error: unknown) => log(`saving the removed hosts failed: ${message(error)}`)),
      );
      await saving;
    },
    snapshot() {
      return hosts;
    },
    watch(listener) {
      listeners.add(listener);
      listener(hosts);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
