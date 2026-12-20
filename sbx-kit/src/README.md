# sbx-kit-paseo

An sbx mixin kit that installs the [Paseo](https://github.com/getpaseo/paseo) daemon in the version given by `paseoVersion` and starts it on every boot. The daemon version must match the Paseo app on the host. After `sbx setup ssh`, the daemon is reachable through `ssh <name>.sbx`.

## Usage

Add the published kit to your `sbxenv.yaml`:

```yaml
kits:
  - docker.io/skycoder42/sbx-kit-paseo:<version>
```

The kit version is the Paseo version. A kit change without a new Paseo release republishes the same version, so `<version>` and `latest` can move to a new digest. Only `<version>-<sha>` (for example `0.17.4-<commit-sha>`) never changes. To pin, use that tag or the digest (`docker.io/skycoder42/sbx-kit-paseo@sha256:…`).

## Plugin for paseo-sbx

The kit also installs the Paseo plugin `paseo-sbx-sandbox` under `/opt/paseo/plugins/paseo-sbx-sandbox`. It adds an **Open in VS Code** button to every workspace of the sandbox; the button works together with the [paseo-sbx](https://github.com/Skycoder42/paseo-sbx/tree/main/plugin) plugin on your Mac. Without that plugin, the button only reports that it is missing.

Before each start of the daemon, the kit runs `paseo daemon config set pluginsEnabled true` in the sandbox, which also writes Paseo's default `~/.paseo/config.json` if there is none, and then adds the plugin there, enabled; other settings stay as they are. `paseo plugin disable paseo-sbx-sandbox` therefore lasts only until the next start of the sandbox.

## Verify

Every published kit is signed and has a build provenance attestation from the `main` branch of this repository:

```sh
sbx kit verify docker.io/skycoder42/sbx-kit-paseo:latest \
  --certificate-identity https://github.com/Skycoder42/paseo-sbx/.github/workflows/sbx-kits.yml@refs/heads/main \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com

gh attestation verify oci://docker.io/skycoder42/sbx-kit-paseo:latest \
  --bundle-from-oci \
  --repo Skycoder42/paseo-sbx \
  --signer-workflow Skycoder42/paseo-sbx/.github/workflows/sbx-kits.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners
```

## Add a sandbox as a Paseo host

Create the sandbox from the directory that contains the `sbxenv.yaml`, then register it with the local Paseo daemon:

```sh
sbx env create --clone --force --name my-sandbox
paseo host add ssh://my-sandbox.sbx --label "sbx my-sandbox" --meta sbx-sandbox=my-sandbox
```

To remove it again, look up the registration ID with `paseo host ls`, then:

```sh
paseo host rm <registration-id>
sbx rm --force my-sandbox
```
