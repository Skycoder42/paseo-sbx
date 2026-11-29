import { parse } from "yaml";

/** Repository of the published Paseo kit that the plugin relies on inside the sandbox. */
export const PASEO_KIT_REPOSITORY = "docker.io/skycoder42/sbx-kit-paseo";

const DOCKER_HUB_PREFIXES = ["docker.io/", "index.docker.io/", "registry-1.docker.io/"];
const KIT_NAME = "skycoder42/sbx-kit-paseo";

/**
 * Whether the `kits` list of an sbxenv file includes the Paseo kit, as a plain reference or as
 * `source` of an entry with arguments. A file that is not valid YAML counts as without the kit;
 * `sbx env` rejects it later anyway.
 */
export function referencesPaseoKit(sbxenv: string): boolean {
  let document: unknown;
  try {
    document = parse(sbxenv);
  } catch {
    return false;
  }
  if (!isRecord(document) || !Array.isArray(document.kits)) {
    return false;
  }
  return document.kits.some((entry: unknown) => {
    const source = isRecord(entry) ? entry.source : entry;
    return typeof source === "string" && isPaseoKit(source);
  });
}

/** Compares an OCI reference without tag, digest and Docker Hub registry to the Paseo kit. */
function isPaseoKit(reference: string): boolean {
  let name = reference.trim().toLowerCase();
  name = name.split("@", 1)[0] ?? "";
  const tag = name.lastIndexOf(":");
  if (tag > name.lastIndexOf("/")) {
    name = name.slice(0, tag);
  }
  const prefix = DOCKER_HUB_PREFIXES.find((candidate) => name.startsWith(candidate));
  return (prefix === undefined ? name : name.slice(prefix.length)) === KIT_NAME;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
