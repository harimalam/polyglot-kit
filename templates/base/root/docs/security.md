# Security

What the template protects, how, what it deliberately does not, and what to do when something leaks. Read it before you put real users or real data on a deployment.

## Threat model

| Asset                  | Main threats                                                       | Controls in the template                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API keys, DB passwords | Leak through the browser bundle, the image, the repo or logs       | Read only server-side. Never in `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*`, never in a Dockerfile `ARG`/`ENV`. Reach containers as Swarm secrets (`*_FILE`). gitleaks scans every push and the full history in CI                                                                                           |
| The deployed apps      | Known-vulnerable dependencies or base images; privilege escalation | pnpm's built-in dependency audit (high and critical, production) in CI. Trivy on every image, blocking in staging and prod. Digest-pinned images and SHA-pinned Actions kept current by Renovate. Non-root users, read-only root filesystem, all Linux capabilities dropped, memory and CPU limits |
| The supply chain       | A tampered image reaching production                               | One build per commit; staging and prod deploy that digest. cosign signature verified before a production deploy (when `COSIGN_PUBLIC_KEY` is set). The deploy refuses mutable tags                                                                                                                 |
| The API                | Abuse, injection, missing auth                                     | Every body validated against a schema, rate limiting per client, security headers, request ids, fail-closed Keycloak token verification when enabled, CORS from an explicit list                                                                                                                   |
| The infrastructure     | A stolen CI credential becoming a shell on the host                | Lite tier: the deploy SSH key can run only `docker system dial-stdio`. Full tier: Infisical OIDC gives each job short-lived credentials; nothing long-lived in GitHub                                                                                                                              |
| Availability           | A bad release                                                      | Smoke test through the public edge after each deploy, automatic rollback, `start-first` rolling updates, health and readiness probes                                                                                                                                                               |

Where this page says CI, it means GitHub Actions. A project without them does not get those checks (secret scan, dependency audit, image scan): run `pnpm audit --prod` yourself, or `pnpm kit add github`.

## What is **not** covered

Know these before relying on the template:

- **The Docker socket on build runners.** The full tier's `kit-ci` runners mount it, which is root on that node. They run only your own workflows on `main`; CI for pull requests runs on GitHub-hosted runners for that reason. Never enable them for forks. `pnpm workflows:check` fails the build if a workflow that can reach a self-hosted runner is ever triggered by a pull request or another event an outsider can cause, which matters most once the repository is public. <!-- kit:github -->
- **`infra/.deploy` is a key to the server.** It holds the deploy key and the app's secrets in plain text. It is gitignored; do not share it, and re-run `pnpm bootstrap` to replace the key.
- **Docker access is root.** The lite deploy user and any Swarm manager credential can start a privileged container. The forced SSH command only removes the shell, not the power over Docker.
- **No WAF, no DDoS protection, no per-tenant isolation.** Put a CDN in front for public launches.
- **Apps share one overlay network** (`kit-platform`). A compromised app can reach other apps' ports. Databases are on per-app private networks, not on that one.
- **No required reviewers on production** on the GitHub free plan. The `-staged` mark and the tag are the gate; with a paid plan, add environment protection rules. <!-- kit:github -->
- **Keycloak, observability and Harbor's scanner** are provided and validated offline but have not been load- or failure-tested on a multi-node Swarm.
- **Desktop and mobile binaries** are unsigned until you supply signing certificates.

## Secrets

- A new variable goes in `.env.example`, `docs/development.md` and `turbo.json` (`pnpm docs:check` enforces it). A secret is read server-side only (`apps/api`, or the AI service if you kept it).
- Locally, `.env` is gitignored. Teams can use Infisical (`pnpm dev:secrets`).
- Deployed, secrets are Swarm secrets named with a content hash (`<app>_<env>_postgres_password_<hash>`). Swarm secrets are immutable, so a changed value becomes a new secret and the next deploy rolls onto it.

## Rotation runbook

Rotate on a schedule (at least yearly) and **immediately** when someone with access leaves or a value may have been exposed.

| Secret                  | How                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database password       | The password lives inside Postgres too, so changing only the secret locks the app out. First `ALTER USER kit PASSWORD '<new>'` in the database, then update the value in Infisical (or `infra/.deploy/env` or the GitHub secret in the lite tier), then redeploy. Old hashed secrets can be removed with `docker secret rm` once no service uses them |
| Third-party API keys    | Create the new key at the provider, update Infisical or GitHub, redeploy, then revoke the old key                                                                                                                                                                                                                                                     |
| Registry credentials    | Create a new Harbor robot account (or GHCR token), update `HARBOR_USERNAME` / `HARBOR_PASSWORD` in Infisical `/ci`, revoke the old one                                                                                                                                                                                                                |
| cosign key pair         | Generate a new pair, update `COSIGN_PRIVATE_KEY`, `COSIGN_PASSWORD` and `COSIGN_PUBLIC_KEY`. Images signed with the old key fail verification, so promote only commits built after the change                                                                                                                                                         |
| Deploy SSH key          | Full tier: replace `SWARM_SSH_KEY` in Infisical `/ci` and the matching `authorized_keys` line. Lite tier: re-run `pnpm bootstrap`, which creates and installs a new key                                                                                                                                                                               |
| Runner registration     | Registration tokens expire after an hour. For long-lived runners use a fine-grained `RUNNER_ACCESS_TOKEN`, scoped to this repository, and rotate it like any token                                                                                                                                                                                    |
| Keycloak client secrets | Regenerate in the admin console, update the secret in the API's environment, redeploy                                                                                                                                                                                                                                                                 |

## If a secret leaked

1. **Revoke first, investigate second.** Rotate the exposed value using the table above. Removing it from the repo is not enough: assume it was copied.
2. If it was committed: rewrite history only after rotating, and tell every collaborator to re-clone. The leak scan will keep flagging the old commit until it is allowlisted in `.gitleaks.toml` with a comment saying the value is revoked.
3. Check what the credential could reach and whether it was used: Traefik access logs (`docker service logs kit-traefik_traefik`), provider audit logs, Infisical audit log, GitHub Actions run history.
4. If a deploy credential leaked, redeploy every app from a known-good tag after rotating, so the running containers are ones you built.
5. Write down what happened and what changed, in the repository, so the next person finds it.

## Reporting a vulnerability

Put a contact address in `SECURITY.md` before publishing a fork of this template publicly. GitHub's private vulnerability reporting (repository Settings > Code security) is the simplest option.
