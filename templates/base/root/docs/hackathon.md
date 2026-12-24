# Hackathon quick start (the lite tier)

One VM, one command to prepare it, one command to deploy. No GitHub needed, no registry, no Infisical, no staging gate. Use it for hackathons, demos and solo projects. When the project outgrows it, switch to the full platform ([infrastructure](infrastructure.md)); the app code is identical.

## 1. Trim the template (optional, 1 minute)

```sh
pnpm kit init --preset hackathon --yes   # web + api + Postgres + AI service; drops mobile, cache, mail, storage, auth
```

Presets and features: [the kit CLI](cli.md).

## 2. Get a VM

Any Ubuntu or Debian VM with a public IP and ports 22, 80 and 443 open (2 vCPU and 8 GB: it runs the apps, their databases and Keycloak, and builds the images too). You need SSH access with `sudo`.

## 3. Bootstrap

```sh
pnpm bootstrap ubuntu@203.0.113.10 --email you@example.com
```

`--email` is the Let's Encrypt contact (certificate expiry notices). It is never read from git config. Optional: `--domain example.com` (point `app.`, `api.` and `auth.` at the VM first), `--ssh-key <path>` and `--port <n>` (when SSH is not on 22).

It does this, in order:

1. Installs Docker if missing, makes the VM a one-node Swarm (labelled `ingress` and `data`, so Traefik and the databases schedule on it), and creates a `kit-deploy` user. Its SSH key can run only `docker system dial-stdio` (the Docker API bridge), so a leaked CI key does not give a shell. It still controls Docker, which is root-equivalent on that VM.
2. Starts Traefik with automatic Let's Encrypt certificates, and Keycloak if you kept it.
3. Saves the deploy key, the VM's address and host key, and a settings file with generated database passwords in `infra/.deploy/`, which git and Docker builds ignore. Keep that folder: it is the only copy.

Without `--domain` the apps get `app.<ip-with-dashes>.sslip.io` and `api.<ip-with-dashes>.sslip.io`, which need no DNS. Let's Encrypt rate-limits shared domains such as sslip.io; for anything that lives longer than a weekend, use your own domain.

## 4. Deploy

1. Fill in `infra/.deploy/env`: the AI key, storage and mail. Anything left empty stays off.
2. Run `pnpm ship`.

It sends your working copy to the VM, builds the images there, deploys them in dependency order, runs a smoke test through the public address, and goes back to the previous version if that fails. Run it again after every change; `pnpm ship web` deploys only the web app.

Open `https://app.<domain>`. The first request for each hostname waits a few seconds while its certificate is issued.

Sign-in: `pnpm bootstrap` also starts Keycloak at `auth.<domain>`, with the realm and clients the apps use, and prints its admin password once. There are no users yet: add them under Users in the `kit` realm, or turn on **Realm settings > Login > User registration** so visitors can sign up. <!-- kit:auth-host -->
Sign-in with another provider: set `KEYCLOAK_ISSUER` in `infra/.deploy/env`. <!-- kit:auth -->

Storage: browsers upload straight to your bucket, so its CORS rules must allow `https://app.<domain>` (and `app://bundle` for the Electron app) with the methods GET and PUT and the header `content-type`. <!-- kit:storage -->

Desktop: build the installer for your own system against the live API with `VITE_API_URL=https://api.<domain> VITE_OIDC_ISSUER=https://auth.<domain>/realms/kit pnpm --filter desktop electron:pack`; it lands in `apps/desktop/release/`. <!-- kit:desktop -->

<!-- kit:begin github -->
## Deploy from GitHub Actions instead

This project has GitHub Actions, so `pnpm bootstrap` also needs `gh auth login`, and it stores the deploy key and passwords as GitHub secrets (not in `infra/.deploy`) and sets the variables `TIER=lite` and `BASE_DOMAIN`. Every push to `main` then runs **Deploy lite**: it waits for CI, builds on a GitHub-hosted runner, pushes to GHCR and deploys. Set the AI key, mail and storage as GitHub variables and secrets with the names in [infrastructure](infrastructure.md#3-deploying-an-app), and `VITE_API_URL` and `VITE_OIDC_ISSUER` as variables for the desktop release.

Go back to the full platform at any time: `gh variable set TIER --body full`. The deploy-lite workflow does nothing unless `TIER` is `lite`, and the full workflows do nothing when it is.

If a GHCR pull fails, the repository's package settings must allow this repository's Actions to read the packages.
<!-- kit:end github -->

## What you give up versus the full platform

| Lite                                | Full                                          |
| ----------------------------------- | --------------------------------------------- |
| One environment, `pnpm ship`        | dev, staging and production, promoted by tag  |
| Images built on the VM              | Harbor, a gating scan and cosign signatures   |
| Secrets in a file on your computer  | Infisical, short-lived per-job credentials    |
| Builds on the VM                    | Self-hosted runners that can live on any node |
| One node                            | Multi-node Swarm                              |

<!-- kit:begin scan -->
The Trivy scan only warns by default, so a new CVE never stops a hackathon. Set the repository variable `SCAN_ENFORCE` to `true` (`gh variable set SCAN_ENFORCE --body true`) to fail the build on fixable HIGH and CRITICAL findings.
<!-- kit:end scan -->

## Troubleshooting

- **`pnpm ship` cannot connect:** re-run `pnpm bootstrap`; it is safe to repeat and keeps the settings file and the database passwords.
- **`pnpm ship` stays at "deploying":** the first version of an app has nothing to go back to, so Docker keeps restarting one that crashes. Stop it with Ctrl+C and read why: `ssh <you>@<vm> sudo docker service logs --tail 50 kit-api-prod_api` (or `kit-web-prod_web`).
- **Smoke test times out on a new domain:** certificate issuance. Check `docker service logs kit-traefik_traefik` on the VM for ACME errors (port 80 must be reachable).
- **A database or cache service stays at 0/1:** the node is missing its `data=true` label (`docker node update --label-add data=true <node>`). Current bootstrap sets it; re-run `pnpm bootstrap` on a VM prepared by an older version.
