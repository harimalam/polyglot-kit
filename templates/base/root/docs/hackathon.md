# Hackathon quick start (the lite tier)

One VM, one command, a deploy on every push to `main`. No tags, no Harbor, no Infisical, no staging gate. Use it for hackathons, demos and solo projects. When the project outgrows it, switch to the full platform ([infrastructure](infrastructure.md)); the app code is identical.

## 1. Trim the template (optional, 1 minute)

```sh
pnpm kit init --preset hackathon --yes   # web + api + Postgres + AI service; drops mobile, cache, mail, storage, auth
```

Presets and features: [the kit CLI](cli.md).

## 2. Get a VM

Any Ubuntu or Debian VM with a public IP and ports 22, 80 and 443 open (2 vCPU and 4 GB is comfortable). You need SSH access with `sudo`.

## 3. Bootstrap

```sh
gh auth login                                   # once, for this repository
pnpm bootstrap ubuntu@203.0.113.10 --email you@example.com
```

`--email` is the Let's Encrypt contact (certificate expiry notices). It is never read from git config. Optional: `--domain example.com` (point `app.` and `api.` at the VM first), `--ssh-key <path>` and `--port <n>` (when SSH is not on 22).

It does this, in order:

1. Installs Docker if missing, makes the VM a one-node Swarm (labelled `ingress` and `data`, so Traefik and the databases schedule on it), and creates a `kit-deploy` user. Its SSH key can run only `docker system dial-stdio` (the Docker API bridge), so a leaked CI key does not give a shell. It still controls Docker, which is root-equivalent on that VM.
2. Starts Traefik with automatic Let's Encrypt certificates.
3. Stores the deploy key, the VM address, its host key and generated database passwords as GitHub **secrets**. The private key exists on your machine only for the duration of the command.
4. Sets the repository variables `TIER=lite` and `BASE_DOMAIN`.

Without `--domain` the apps get `app.<ip-with-dashes>.sslip.io` and `api.<ip-with-dashes>.sslip.io`, which need no DNS. Let's Encrypt rate-limits shared domains such as sslip.io; for anything that lives longer than a weekend, use your own domain.

## 4. Deploy

Push to `main`. The **Deploy lite** workflow builds each app on a GitHub-hosted runner, pushes it to GHCR, deploys it to the VM in dependency order (AI service, API, web), runs the smoke test through the public edge and rolls back automatically if it fails.

Open `https://app.<domain>`. The first request for each hostname waits a few seconds while its certificate is issued.

AI keys, mail and storage: set them as GitHub variables and secrets with the names in [infrastructure](infrastructure.md#3-deploying-an-app).

Sign-in: this tier does not run Keycloak. Set the repository variable `KEYCLOAK_ISSUER` to your provider, or protected routes (the AI ones included) answer 503. <!-- kit:auth -->

## What you give up versus the full platform

| Lite                                | Full                                          |
| ----------------------------------- | --------------------------------------------- |
| One environment, every push deploys | dev, staging and production, promoted by tag  |
| Images in GHCR, scanned by Trivy    | Harbor, a gating scan and cosign signatures   |
| Secrets in GitHub                   | Infisical, short-lived per-job credentials    |
| GitHub-hosted runners               | Self-hosted runners that can live on any node |
| One node                            | Multi-node Swarm                              |

Go back to the full platform at any time: `gh variable set TIER --body full`. The deploy-lite workflow does nothing unless `TIER` is `lite`, and the full workflows do nothing when it is.

<!-- kit:begin scan -->
The Trivy scan only warns by default, so a new CVE never stops a hackathon. Set the repository variable `SCAN_ENFORCE` to `true` (`gh variable set SCAN_ENFORCE --body true`) to fail the build on fixable HIGH and CRITICAL findings.
<!-- kit:end scan -->

## Troubleshooting

- **Deploy fails at "Connect to the VM":** the secrets are missing. Re-run `pnpm bootstrap`; it is safe to repeat and keeps existing database passwords.
- **Smoke test times out on a new domain:** certificate issuance. Check `docker service logs kit-traefik_traefik` on the VM for ACME errors (port 80 must be reachable).
- **A database or cache service stays at 0/1:** the node is missing its `data=true` label (`docker node update --label-add data=true <node>`). Current bootstrap sets it; re-run `pnpm bootstrap` on a VM prepared by an older version.
- **GHCR pull fails:** the repository's package settings must allow this repository's Actions to read the packages; the workflow logs in with `GITHUB_TOKEN`.
