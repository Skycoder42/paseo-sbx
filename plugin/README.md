# paseo-sbx plugin

A [Paseo](https://github.com/getpaseo/paseo) plugin that runs workspaces in sbx sandboxes. It needs Paseo 0.18.1 or newer with `"pluginsEnabled": true` in `~/.paseo/config.json`.

## Usage

```sh
paseo plugin install ./plugin
paseo plugin reload paseo-sbx
paseo plugin logs paseo-sbx
paseo plugin remove paseo-sbx
```

In the app, open **New workspace**, pick a project and click **SBX**. The modal shows the dialog values, checks the repository on the host without changing it and shows either **Ready** with the target branch or the reason it cannot continue. It also shows the versions of `sbx` and `git` on the host.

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
