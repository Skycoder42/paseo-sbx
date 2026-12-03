# paseo-sbx plugin

A [Paseo](https://github.com/getpaseo/paseo) plugin that runs workspaces in sbx sandboxes. It needs Paseo 0.18.1 or newer with `"pluginsEnabled": true` in `~/.paseo/config.json`.

## Usage

```sh
paseo plugin install ./plugin
paseo plugin reload paseo-sbx
paseo plugin logs paseo-sbx
paseo plugin remove paseo-sbx
```

In the app, open **New workspace**, pick a project and click **SBX**. The modal shows the dialog values, checks the repository on the host without changing it and shows either **Ready** with the target branch or the reason it cannot continue. It also shows the versions of `sbx` and `git` on the host. If a workspace of the app works in the main checkout, the check warns that continuing changes its files.

**Continue** checks the target branch out in the main checkout. It creates the branch or fast-forwards it to its remote if needed. The plugin never switches back, not even on **Close** or an error. If the repository changed since the check, nothing is checked out and the modal asks you to check again.

Then the plugin opens a terminal tab “[sbx-create] <sandbox>” in a workspace of the main checkout, switches to that workspace and closes the modal. Select the tab there; Paseo does not select it for the plugin. If no workspace works there, it creates one with the same title. In that tab, `sbx env create --clone` shows its plan and asks for your approval. The tab stays open until you press Enter after `sbx` ends. The plugin never removes a sandbox; remove one left over after an abort with `sbx rm --force <name>`.

If `sbx env create` succeeds, the plugin waits up to 120 s for the Paseo daemon in the sandbox to answer, adds it as a Paseo host `ssh://<sandbox>.sbx` (label and metadata `sbx-sandbox` set to the sandbox name) and waits until the host is online. The tab shows “Waiting for the Paseo daemon in the sandbox…” and then the result; a notification reports it as well. If the daemon does not answer, for example because the sandbox has no Paseo kit, the message names `sbx rm --force <name>`. If `sbx` fails or you reject its plan, the plugin does nothing more.

## Development

Requires Node 24 and `jq`.

```sh
npm ci
npm run check         # typecheck, lint, format check and tests with coverage
npm run format        # fix formatting
npm run test:install  # install the packed plugin into a throwaway daemon
npm run dev:install    # install from this directory, or reload if installed
npm run dev:reload     # typecheck and reload after a change
npm run dev:uninstall
```
