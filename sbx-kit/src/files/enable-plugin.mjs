// Adds the plugin of paseo-sbx that the kit installs in every sandbox (M19) to the config of the
// Paseo daemon, enabled. Runs before every start of the daemon, with the node under
// /opt/paseo/node, after `paseo daemon config set pluginsEnabled true`: that command writes
// Paseo's default config.json if it is missing, but cannot address a single plugin entry.
// Changes only the entry of this plugin; without a change it does not write. On an error it
// leaves the file alone and exits with 1; the daemon then starts without the plugin.
//
// Usage: node enable-plugin.mjs [<plugin directory>]
//   PASEO_HOME  Paseo's home, default ~/.paseo (like the daemon)

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PLUGIN_ID = "paseo-sbx-sandbox";
const PLUGIN_PATH = process.argv[2] || "/opt/paseo/plugins/paseo-sbx-sandbox";

function fail(message) {
  process.stderr.write(`paseo-sbx: not enabling ${PLUGIN_ID}: ${message}\n`);
  process.exit(1);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const home = process.env.PASEO_HOME || join(homedir(), ".paseo");
const file = join(home, "config.json");

let text;
try {
  text = readFileSync(file, "utf8");
} catch (error) {
  fail(`cannot read ${file}: ${error.message}`);
}

let config;
try {
  config = JSON.parse(text);
} catch (error) {
  fail(`${file} is no plain JSON: ${error.message}`);
}
if (!isRecord(config)) {
  fail(`${file} holds no JSON object`);
}
if (config.plugins !== undefined && !isRecord(config.plugins)) {
  fail(`plugins in ${file} is no object`);
}

const entry = { source: "directory", path: PLUGIN_PATH, enabled: true };
if (JSON.stringify(config.plugins?.[PLUGIN_ID]) === JSON.stringify(entry)) {
  process.exit(0);
}
config.plugins = { ...config.plugins, [PLUGIN_ID]: entry };
try {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
} catch (error) {
  fail(`cannot write ${file}: ${error.message}`);
}
