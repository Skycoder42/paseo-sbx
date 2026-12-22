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

Then the plugin opens a terminal tab “[sbx-create] <sandbox>” in a workspace of the main checkout, switches to that workspace and closes the modal. About a second later the sidebar row selects the tab, in the app where you clicked Continue only. If no workspace works there, it creates one with the same title and marks it as the plugin's. In that tab, `sbx env create --clone` shows its plan and asks for your approval. Once the sandbox workspace is ready, the tab closes by itself; after any other ending it stays open until you press Enter. The plugin never removes a sandbox; remove one left over after an abort with `sbx rm --force <name>`.

If `sbx env create` succeeds, the plugin waits up to 120 s for the Paseo daemon in the sandbox to answer, adds it as a Paseo host `ssh://<sandbox>.sbx` (label and metadata `sbx-sandbox` set to the sandbox name) and waits until the host is online. The tab shows “Waiting for the Paseo daemon in the sandbox…” and then the result; a notification reports it as well. If the daemon does not answer, for example because the sandbox has no Paseo kit, the message names `sbx rm --force <name>`. If `sbx` fails or you reject its plan, the plugin does nothing more.

Once the host is online, the plugin creates a workspace for the clone on the sandbox host, from the same path as the main checkout, and marks it in its metadata (`paseo-sbx` with role `sandbox` and the sandbox name). `sbx` keeps the real `origin` when cloning, so the workspace shows up under the same project as your local workspaces, with a host badge. The tab and a notification report it; the notification cannot open a workspace on another host, so click the sidebar row (see below) to open it. To bring commits from the sandbox to the Mac, run `git fetch sandbox-<sandbox>` in the main checkout while the sandbox runs.

Once the sandbox is ready and its tab closed, the plugin archives its own workspace in the main checkout if nothing else uses it: no terminal, no agent that is not archived, no changes in the main checkout and no other sandbox start. Paseo cannot delete workspaces; archiving leaves the files alone. A workspace you created yourself is never archived. The next sandbox creates a new one.

A row at the bottom of the sidebar shows what the plugin is doing: “Checking out <branch>”, “Creating <sandbox>”, “Connecting <sandbox>” with a spinner, then “<sandbox> ready” or “<sandbox> failed”. Without an operation it shows “SBX ready”. Clicking it while the sandbox is created or connected jumps to the terminal. On “ready” it opens the workspace on the sandbox host, on “failed” it jumps to the terminal with the message; both clear the row. With several sandboxes, finished ones come first, otherwise the row follows the one that changed last. The row keeps its state across app reloads but not across plugin reloads.

## Open in VS Code

Every workspace on a sandbox host shows an **Open in VS Code** button in its header, next to Paseo's own editor button. It opens VS Code over Remote-SSH on `<sandbox>.sbx`, in the folder of the workspace; its integrated terminal runs in the sandbox. Local workspaces have no such button. A stopped sandbox starts when VS Code connects.

Two plugins work together: the button comes from the plugin `paseo-sbx-sandbox`, which the Paseo kit installs in every sandbox and enables on each start of its daemon. A press hands the action to this plugin in the app. This plugin looks the workspace up on the sandbox hosts itself, so the sandbox can name nothing but a workspace, and runs `code --remote ssh-remote+<sandbox>.sbx <folder>` on the Mac. Without `code` on the daemon's `PATH`, it opens `vscode://vscode-remote/ssh-remote+<sandbox>.sbx<folder>` instead. The log (`paseo plugin logs paseo-sbx`) says which: `editor <sandbox>: opened with code`, `… opened via URL` or `… failed (<reason>)`. If the button reports “paseo-sbx is not running on the Mac (or too old)”, this plugin is disabled, stopped or older than the kit.

Requirements:

- VS Code with the Remote-SSH extension, and `sbx setup ssh` once, so that `ssh <sandbox>.sbx` works.
- A sandbox with the Paseo kit of this repository that contains the sandbox plugin.

Known pitfalls:

- For each new sandbox, the app asks once “Allow plugin in this app?” for `paseo-sbx-sandbox` on that sandbox's host. Paseo stores the answer per host and plugin in the app; a new sandbox is a new host. Click **Allow**; with **Don't allow**, that sandbox has no button. **Settings → General → Run plugins without asking** skips the question for every plugin on every host.

- On macOS, Remote-SSH may reconnect in a loop; set `remote.SSH.useLocalServer` to `false`.
- The sandbox's network policy can block downloads of the VS Code server or of extensions.
- The button relies on Paseo running the client code of all plugins in one JavaScript context. Paseo does not document that; if a Paseo release changes it, the button reports the error above.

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

The sandbox plugin lives in `sbx-kit/src/paseo-plugin/` with its own `npm ci` and `npm run check`. The tests here also run its sender against this plugin's bridge.
