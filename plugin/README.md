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

**Continue** checks the target branch out in the main checkout. It creates the branch or fast-forwards it to its remote if needed. The plugin never switches back, not even on **Cancel** or an error. If the repository changed since the check, nothing is checked out and the modal asks you to check again. Then the modal runs `sbx env plan --clone` and shows the sandbox name and the plan summary. The full plan opens on request and can be copied. If `sbx` rejects the `sbxenv.yaml`, fix it, commit it and click **Run plan again**. **Confirm** has no effect yet.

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
