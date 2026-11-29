import { realpath } from "node:fs/promises";

/** Resolves symlinks so paths can be compared; returns `path` as is if it cannot be resolved. */
export async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
}
