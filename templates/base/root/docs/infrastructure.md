# Infrastructure

Everything needed to run the kit on your own servers: local dependencies for development, a Docker Swarm platform, per-app stacks that scale independently, and deploys by image digest. All images are pinned by digest; Renovate (`renovate.json`) keeps them current.

## Layout

| Path                                                               | What                                                                                  | Scope            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------- |
| `compose.dev.yaml`                                                 | Local dependencies (includes the per-app files)                                       | dev              |
| `apps/api/compose.dev.*.yaml`, `services/ai-grpc/compose.dev.yaml` | Postgres, Valkey and S3 storage for the API; Valkey + Postgres for the AI service     | dev, per feature |
| `apps/api/stack.yaml`, `services/ai-grpc/stack.yaml`               | App + its own Valkey + Postgres                                                       | Swarm, per app   | <!-- kit:api -->        |
| `apps/web/stack.yaml`                                              | Web (stateless, no data store)                                                        | Swarm, per app   | <!-- kit:web -->        |
| `infra/traefik`                                                    | Edge proxy, TLS, health-checked routing                                               | Swarm, central   |
| `infra/infisical`                                                  | Secrets manager (with its own Postgres)                                               | Swarm, central   |
| `infra/keycloak`                                                   | SSO (with its own Postgres)                                                           | Swarm, central   | <!-- kit:auth-host -->  |
| `infra/observability`                                              | OpenTelemetry Collector, Tempo, Loki, Prometheus, Grafana                             | Swarm, central   | <!-- kit:monitoring --> |
| `infra/harbor`                                                     | Registry (official installer, see below)                                              | one node         |
| `infra/runners`                                                    | Ephemeral self-hosted GitHub runners                                                  | Swarm, central   | <!-- kit:github -->     |
| `infra/scripts`                                                    | `up.sh`, `deploy.sh`, `sync-secrets.sh`, `smoke.sh`, `rollback.sh`, `release-info.sh` |                  |

Rule of thumb: a data store belongs to the **app** that owns it and ships in that app's stack (one Valkey and one Postgres per app, never shared, so apps scale, fail and migrate separately). Anything several apps use is **central**.

## Local development

```bash
pnpm infra:dev        # start; pnpm infra:dev:down stops
pnpm dev              # apps still run natively
```

| Service             | Address (127.0.0.1)                                               |
| ------------------- | ----------------------------------------------------------------- |
| API Valkey          | `6381`                                                            | <!-- kit:cache-host -->    |
| API Postgres        | `5441`, user/password `kit`/`kit`, database `api`                 | <!-- kit:database-host --> |
| AI service Valkey   | `6382`                                                            | <!-- kit:ai-service -->    |
| AI service Postgres | `5442`, user/password `kit`/`kit`, database `ai`                  | <!-- kit:ai-service -->    |
| Mailpit             | SMTP `1025`, UI http://localhost:8025                             | <!-- kit:mail-host -->     |
| Grafana (otel-lgtm) | http://localhost:3030 (login `admin`/`admin`); OTLP `4317`/`4318` | <!-- kit:monitoring -->    |

Credentials are dev-only and bound to localhost. Ports are overridable through the variables in `.env.example` (Compose reads the root `.env`). Use a unique project name (`docker compose -p <name> ...`) if you run a second checkout.

## Self-hosting on Docker Swarm

Swarm was chosen for simplicity at this scale: one command (`docker stack deploy`) gives rolling updates, rollback, health-gated replicas and secrets. Compose files are _not_ the same as stack files: `docker stack deploy` ignores `build`, `depends_on` and `container_name`, and does not support `include:`, which is why development and Swarm use separate files.

### 1. Cluster

```bash
docker swarm init                                  # on the first manager
docker node update --label-add ingress=true <node>   # nodes that take public traffic (ports 80/443)
docker node update --label-add data=true <node>      # node(s) that hold the volumes (databases)
docker node update --label-add ci=true <worker>      # build runners; keep these off your app nodes
```

Databases are pinned to `data=true` nodes because their volumes are local. Move to managed Postgres or a replicated volume driver before you need more than one data node.

### 2. Platform, in this order

```bash
cp infra/.env.example infra/.env     # on the manager; fill it in. It is gitignored.
infra/scripts/up.sh traefik          # creates the shared kit-platform network
infra/scripts/up.sh infisical
infra/scripts/up.sh keycloak # kit:auth-host
infra/scripts/up.sh observability # kit:monitoring
infra/harbor/install.sh              # registry
infra/scripts/up.sh runners # kit:github
```

DNS: point `app.`, `api.`, `secrets.`, `auth.`, `grafana.` and `registry.` under `BASE_DOMAIN` at the ingress node(s). Traefik obtains certificates from Let's Encrypt (`ACME_EMAIL`) over HTTP-01.

`infra/.env` variables: `BASE_DOMAIN`, `ACME_EMAIL`, `ACME_CA_SERVER` (optional), `TRAEFIK_DYNAMIC` (optional: the extra-routes file for Traefik, `./dynamic/harbor.yml` by default and `./dynamic/none.yml` in the [lite tier](hackathon.md)), `INFISICAL_DB_PASSWORD`, `INFISICAL_ENCRYPTION_KEY` (32 hex characters; losing it makes every stored secret unrecoverable, so back it up), `INFISICAL_AUTH_SECRET`, `KEYCLOAK_DB_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`, `GITHUB_REPOSITORY`, `RUNNER_ACCESS_TOKEN` (a fine-grained token for production; for a short test a one-hour registration token in `RUNNER_TOKEN` works instead), `HARBOR_ADMIN_PASSWORD`. These bootstrap the platform, so they cannot live in Infisical itself. Everything else lives there.

Notes per component:

- **Traefik** reads Swarm services through a read-only Docker API proxy (`socket-proxy`), not the raw socket, and routes by labels in each app's stack. It health-checks each backend (`/healthz`) and stops sending traffic to a replica that is not ready.
- **Infisical** needs its Postgres and Valkey; both are in its stack. The first visit to `https://secrets.<BASE_DOMAIN>` creates the admin account.
- **Keycloak** runs behind Traefik with TLS terminated at the proxy. Its first start creates the realm `kit` from `infra/keycloak/realm.json`: the public clients `kit-web` and `kit-desktop`, with `kit-api` as token audience, and no users. Add users in the admin console.
- **Harbor** publishes no compose file, only an installer that generates one. `infra/harbor/install.sh` runs that installer on one node, configures it to listen on plain HTTP behind Traefik, and attaches its proxy container to `kit-platform`. Create a project named `kit` and a robot account whose credentials go into Infisical (`HARBOR_USERNAME`, `HARBOR_PASSWORD` under `/ci`).
- **Observability**: apps send OTLP to `otel-collector:4317` (gRPC) or `:4318` (HTTP) on `kit-platform`; the collector fans out to Tempo (traces), Loki (logs) and Prometheus (metrics), all queryable in Grafana at `https://grafana.<BASE_DOMAIN>`. Local development uses the single-container `grafana/otel-lgtm` instead. The apps are not instrumented yet. <!-- kit:monitoring -->

### 3. Deploying an app

GitHub Actions do this for you (next section). <!-- kit:github -->
On one VM, `pnpm ship` does it ([the lite tier](hackathon.md)). By hand, on a manager:

```bash
eval "$(POSTGRES_PASSWORD=... infra/scripts/sync-secrets.sh api prod)"     # creates the Swarm secrets
BASE_DOMAIN=example.com infra/scripts/deploy.sh api registry.example.com/kit/kit-api@sha256:<digest> prod
```

`deploy.sh` refuses a mutable tag: you deploy a digest, so what runs is exactly what was scanned and signed. The third argument picks the environment: `deploy.sh` derives `ENV_SUFFIX` from it (empty for `prod`, `-dev` or `-staging` otherwise), which every stack uses in hostnames, Traefik names and the gRPC alias so environments never collide. Per-stack variables: `API_IMAGE`, `WEB_IMAGE`, `AI_IMAGE`, `BASE_DOMAIN`, and the secret names that `sync-secrets.sh` sets: `API_POSTGRES_PASSWORD_SECRET`, `API_ANTHROPIC_API_KEY_SECRET`, `API_STORAGE_SECRET_ACCESS_KEY_SECRET`, `API_SMTP_PASSWORD_SECRET`, `API_RESEND_API_KEY_SECRET`, `AI_POSTGRES_PASSWORD_SECRET`, `AI_ANTHROPIC_API_KEY_SECRET`, `AI_STORAGE_SECRET_ACCESS_KEY_SECRET`.

App settings are not baked into the stacks. Set the non-secret ones (`MAIL_PROVIDER`, `KEYCLOAK_ISSUER`, `AI_MODEL`, `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_FORCE_PATH_STYLE` and the others in [development](development.md)) as environment variables (in GitHub Actions, as repository variables). Secrets (`ANTHROPIC_API_KEY`, `STORAGE_SECRET_ACCESS_KEY`, `SMTP_PASSWORD`, `RESEND_API_KEY`) go in Infisical under `/api` or `/ai`; in the lite tier, in `infra/.deploy/env` (or GitHub secrets). Anything unset leaves that feature off.

### Hosts without public DNS (private CA)

For a lab or an internal network where Let's Encrypt cannot validate, create a private CA and a wildcard certificate:

```bash
infra/scripts/make-internal-ca.sh      # writes infra/tls/{ca.pem,cert.pem,key.pem} (gitignored)
infra/scripts/up.sh traefik            # up.sh adds the internal-tls overlay when infra/tls/ca.pem exists
infra/scripts/up.sh runners            # runners then trust the CA too # kit:github
```

Then make every Docker daemon that pulls or pushes trust the registry's CA: copy `ca.pem` to `/etc/docker/certs.d/registry.<BASE_DOMAIN>/ca.crt` on each node (no restart needed). For BuildKit, which runs in its own container, set the repository variable `BUILDKITD_CONFIG` (see `_deploy.yml`). Names like `app.<ip-with-dashes>.sslip.io` resolve to that IP without any DNS setup. Swarm secrets are immutable: to rotate the certificate, rename `tls_cert` and `tls_key` in the overlay.

### More than one node

- **Ports** between all nodes: `2377/tcp` (managers), `7946/tcp+udp`, `4789/udp` (overlay VXLAN). Open them before joining.
- **Placement is enforced:** app stacks carry `node.labels.ci != true`, so build runners never host app replicas; databases carry `node.labels.data == true`; Traefik runs on `ingress=true` nodes.
- **Runners can live on any host.** The deploy workflow reaches the manager over SSH (`DOCKER_HOST=ssh://`). Give that key access only to Docker: in the manager's `authorized_keys` use `restrict,command="docker system dial-stdio" ssh-ed25519 ...`. Store `SWARM_SSH_HOST`, `SWARM_SSH_KEY` and `SWARM_KNOWN_HOSTS` in Infisical under `/ci`. Without `SWARM_SSH_HOST` the runner uses its local Docker socket. <!-- kit:github -->
- **The registry must be reachable and trusted by every node**, not only the manager: a `localhost` registry only works on one node.
- On virtual NICs (cloud VMs, nested containers) VXLAN can fail silently because of checksum offload (`nstat` shows `UdpInCsumErrors` rising on the receiver). The usual fix is `ethtool -K <nic> tx off` on the sending side.

## Scaling each app separately

Each app is its own stack, so each scales on its own:

```bash
API_REPLICAS=4 infra/scripts/deploy.sh api <image@digest> prod   # or: docker service scale kit-api-prod_api=4
docker service scale kit-ai-prod_ai-grpc=6 # kit:ai-service
```

Defaults are 2 replicas (`API_REPLICAS`, `WEB_REPLICAS`, `AI_REPLICAS`), with rolling updates that start the new task before stopping the old one (`start-first`) and automatic rollback if the new task fails its health check. Resource limits are set per service so one app cannot starve another.

- **gRPC balancing.** Three pieces work together. The AI service publishes with `endpoint_mode: dnsrr`, so DNS returns every replica. The API dials `dns:///ai-grpc:50051` with the `round_robin` policy (the `grpc-js` default, `pick_first`, pins every call to one replica even then; this was measured). The AI server recycles connections every ~5 minutes (`grpc.max_connection_age_ms`), so clients re-resolve DNS and pick up replicas added by scaling out. <!-- kit:ai-service -->
- **Stateful services stay at one replica** (Valkey, Postgres). Scaling them means replication, which is a per-database decision this kit does not make for you.
- **Secrets** are Swarm secrets mounted as files, with the content hash in the name, because Swarm secrets are immutable: changing a value creates a new secret and the next deploy rolls onto it. Postgres reads its password natively through `POSTGRES_PASSWORD_FILE`. The apps read plain environment variables, so when they start using a secret, add a small `*_FILE` read in their config code; do not put the value in `environment:`.
- **Placement**: web and the stateless services can run anywhere; add constraints if you want to keep them off data nodes.

## Zero-downtime deploys

Rolling updates start the new replica first (`start-first`), wait for its healthcheck, then stop the old one; Traefik re-reads Swarm every 2 seconds (`refreshSeconds`, default 15) and health-checks each backend. Measured on a single-node Swarm with about 30 requests per second against the API and the web app (real stack, `https://` through Traefik):

| Scenario                                                                 | Requests | Failed |
| ------------------------------------------------------------------------ | -------- | ------ |
| API rolling update (2 replicas, 43 s)                                    | 1,887    | 0      |
| AI service forced rolling restart (2 replicas)                           | 1,464    | 0      |
| Web forced rolling restart (2 replicas)                                  | 1,433    | 0      |
| Release whose healthcheck fails, then auto-rollback                      | 3,112    | 0      |
| Scale API and AI from 2 to 4 replicas and back                           | 400      | 0      |
| Real tag release (`api-v1.0.1`) through the pipeline, 25 minutes of load | 25,558   | 0      |
| `docker kill` on one API replica (a crash, not a deploy)                 | 1,424    | 2      |

Limits worth knowing:

- **A crash is not a deploy.** The two failures when a replica was killed are the seconds before Swarm and Traefik notice. Run at least 2 replicas.
- **The healthcheck cannot see routing.** A release that is healthy but listens on a different port than the Traefik label (`loadbalancer.server.port`) passes Swarm's check and then serves 502/503 to everyone; a rollback does not trigger. Keep `PORT` and the label in step, and add a post-deploy smoke test (`curl https://api.<domain>/readyz`) to your release process.
- **Long streams are cut** when their replica is replaced; clients should retry.
- **Databases are not rolled.** Valkey and Postgres run one replica with `stop-first`; an app release does not touch them. Use backwards-compatible (expand/contract) migrations so old and new replicas can run side by side.
- The numbers above are from one node serving traffic. Overlay networking across hosts is not verified (see below).

<!-- kit:begin github -->
## CI/CD

Three environments, one image. Which of them exist is the repository variable `ENVIRONMENTS` (default `dev,staging,prod`; use `dev` for a hackathon, `dev,prod` for a small team). Each app is released on its own:

| You do                                       | Result                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| merge to `main`                              | build once (scan, sign), deploy to **dev**, smoke test; no tag needed                                            |
| `git tag api-v1.3.0-rc.1 && git push --tags` | promote that commit's image to **staging** (any prerelease suffix), smoke test, mark it staged                   |
| `git tag api-v1.3.0 && git push --tags`      | promote the same image to **production** after checking it passed staging and its signature verifies, smoke test |

On a brand-new environment deploy `ai` first: the api's `/readyz` depends on it, so an api deployed before it fails its smoke test. <!-- kit:ai-service -->

All three environments share one Swarm by default and stay apart: stacks `kit-<app>-<env>`, hostnames `app-dev.` / `api-staging.` (production has no suffix), their own databases, Swarm secrets and gRPC alias (`infra/scripts/deploy.sh <app> <image@sha256:...> <dev|staging|prod>`). Use separate Swarms for production by giving each runner stack its own `DEPLOY_LABELS`. The release step first requires a successful `pnpm check` on the exact commit (waits for it if still running), so protect `main` and require CI. A failed smoke test (`infra/scripts/smoke.sh`: health, readiness, a burst of requests, the web runtime config, and an AI call when AI routes are open) rolls the app back automatically (`infra/scripts/rollback.sh`). The Trivy scan only warns in dev, so a new CVE never freezes a team mid-sprint; staging and production block on fixable HIGH and CRITICAL findings.

| Workflow                                            | Trigger                                   | Does                                                                                                                              |
| --------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`                                            | PRs and pushes to `main`                  | `pnpm check` and `pnpm infra:check` on GitHub-hosted runners                                                                      |
| `deploy-api.yml`, `deploy-web.yml`, `deploy-ai.yml` | push to `main`, tag `<app>-v*`, or manual | decides the target environment, gates on CI, calls `_deploy.yml`                                                                  |
| `_deploy.yml`                                       | called by the above                       | dev: build, push `:<sha>`, scan, sign. Staging and production: promote that digest. Then deploy, smoke test, roll back on failure |

Images are signed with cosign (key from Infisical) **without** a transparency log: cosign's default would publish your private image names to the public Rekor log permanently. Verify with `cosign verify --key cosign.pub --insecure-ignore-tlog <registry>/kit/kit-api@sha256:...`. Releasing one app never touches the others. Images carry both the version and the commit; the deploy itself uses the immutable digest. **Rollback or redeploy:** Actions > the app's workflow > Run workflow, choose an existing tag under "Use workflow from" and the environment. Run from a branch and it refuses.

Pull requests run on GitHub-hosted runners only; the self-hosted runners never execute PR code.

**Secrets never live in GitHub.** Jobs authenticate to Infisical with GitHub's OIDC token (a machine identity bound to this repository), then fetch what they need for that environment: Harbor and cosign credentials from `/ci`, the database password from `/api` or `/ai`. GitHub only stores non-secret _variables_:

| Where                 | Variable                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Repository variables  | `INFISICAL_DOMAIN`, `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG`, `REGISTRY`, `BASE_DOMAIN`, optional `ENVIRONMENTS` |
| Environment variables | `BASE_DOMAIN` (only to override the repository value)                                                                     |

Setup checklist: create Infisical environments `dev`, `staging` and `prod` with folders `/ci`, `/api`, `/ai`; create a machine identity with OIDC auth bound to your repository; create the GitHub environments `dev`, `staging` and `production` (add required reviewers to production); generate a cosign key pair (`cosign generate-key-pair`) and store `COSIGN_PRIVATE_KEY` and `COSIGN_PASSWORD` in `/ci`, plus `COSIGN_PUBLIC_KEY` so production verifies the signature before promoting.

### Self-hosted runners

`infra/runners/stack.yaml` runs ephemeral runners (one job per container) in two groups: `kit-ci` for builds on nodes labelled `ci=true`, and `kit-deploy-<environment>` on a manager, which is the runner that can reach the Swarm. Use one Swarm per environment and set `DEPLOY_LABELS` (`kit-deploy-staging` or `kit-deploy-production`, comma-separated if one lab Swarm serves both) when deploying its runner stack. `RUNNER_CI_REPLICAS` sets build capacity (default 2). Runners are ephemeral and re-register after every job, so `RUNNER_TOKEN` (valid one hour) is for quick tests only: when it expires the runners crash-loop and queued jobs wait forever. Use a fine-grained `RUNNER_ACCESS_TOKEN` for anything longer.

> **Security.** Both runner groups mount the Docker socket, which is root-equivalent on the host. Use this only for a **private** repository whose workflows you trust, never for public repositories or forks. Keep build runners on dedicated nodes, and keep the access token (`RUNNER_ACCESS_TOKEN`, a fine-grained token limited to this one repository) out of Infisical-bootstrap logs.

<!-- kit:end github -->

## Validating changes

`pnpm infra:check` renders every compose and stack file offline and fails if an image is not pinned by digest. `pnpm docs:check` verifies that every variable these files use is documented here.

**One image for every environment:** no app bakes environment-specific values into its image. The web app reads `API_URL` at runtime and the browser receives it from `/runtime-config.js` (`apps/web/src/app/runtime-config.js/route.ts`), so production deploys the very image staging built, scanned and signed for the same commit (found by its `:<sha>` tag). This skips the second build and means production runs exactly what staging tested. Promoting a commit that was never released to staging fails with a clear error. Mobile (Expo) still inlines its API URL at build time, because it ships as a store binary.

## Verified and not verified

Verified on a real Swarm (single manager node, a second docker-in-docker node for runners):

- All files render and `pnpm infra:check` passes.
- Traefik with a private-CA wildcard certificate; HTTP redirects to HTTPS; Harbor behind Traefik with push over verified TLS; Infisical bootstrapped through its API.
- The dev, staging and production flow end to end for all three apps: merge to `main` builds and deploys to dev; `-rc` tags promote that digest to staging; final tags promote it to production over SSH from a runner on a different node. The same digest runs in all three environments, the web app shows each environment's own API URL, and production refuses a commit that has not passed staging (tested) and verifies the cosign signature first. <!-- kit:github -->
- The smoke test rolls an app back on failure (it caught a real 503 on a first deploy), and the release gate refuses a commit without a green `pnpm check`.
- The Trivy gate really blocks: `ai-v1.0.0` failed on 18 fixable HIGH findings and passed after the runtime image applied security updates. <!-- kit:github -->
- Routing, readiness, streaming, rolling updates, automatic rollback, live scaling, per-replica gRPC balancing (see Zero-downtime deploys).
- The restricted SSH key works for `docker` over SSH; Keycloak, Infisical and the observability stack ran healthy as Compose projects and a trace was found in Tempo.

Not verified:

- **Cross-node overlay traffic.** On the test host a docker-in-docker worker joined the Swarm and its tasks scheduled correctly, but the manager could not reach tasks on it (VXLAN replies were lost; one real cause, a UDP checksum problem, was found and mitigated, the rest was not isolated). Repeat on two real machines or VMs before relying on multi-node.
- The production approval gate (GitHub's free plan does not offer required reviewers for private repositories), Let's Encrypt issuance, observability on Swarm (not Compose), and Harbor's built-in scanner.
- The 5-minute gRPC connection recycling (tested with 15 seconds).
