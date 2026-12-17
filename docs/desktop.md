# Desktop app (Tauri)

`apps/desktop` is a [Tauri 2](https://tauri.app) app for **macOS (Apple silicon and Intel), Windows x64 and Linux x64** (Debian/Ubuntu `.deb`, plus `.AppImage` and `.rpm`). It is a small Rust shell around a static Vite + React frontend. The frontend reuses `@kit/api-client`, `@kit/features` and `@kit/tokens`, so it calls the same NestJS API as web and mobile. Remove it with `pnpm kit remove desktop`.

Why a separate frontend and not the Next.js app: a desktop app is a folder of static files loaded from disk. Next.js server features (server components, route handlers, image optimization) do not exist there.

## Develop

Prerequisites: Rust ([rustup](https://rustup.rs)) and, on Linux, `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`. On macOS install the Xcode command line tools; on Windows the WebView2 runtime ships with Windows 11 and recent Windows 10.

```sh
pnpm dev:desktop             # Tauri window with hot reload (starts the Vite dev server on :1420)
pnpm --filter desktop dev    # only the frontend, in a normal browser
```

Start the API (`pnpm dev`) first. The window shows whether it can reach it.

## Configure

`VITE_API_URL` is baked into the bundle **at build time**, so it is public: anyone can unpack the app. Never put a secret in a `VITE_*` variable; secrets stay in `apps/api`.

The API must allow the desktop origins. `CORS_EXTRA_ORIGINS` is added to `CORS_ORIGINS` and the stacks set it to `tauri://localhost,http://tauri.localhost` (macOS and Linux use the first, Windows the second). In development, `.env.example` also allows the Vite dev server (`http://localhost:1420`).

The content security policy in `src-tauri/tauri.conf.json` allows `connect-src` to `https:` and `http://localhost:3001`. Tighten it to your API's origin before you ship.

## Release

```sh
git tag desktop-v1.0.0        # or desktop-v1.0.0-rc.1 for a prerelease
git push origin desktop-v1.0.0
```

The **Release desktop** workflow builds all four targets on GitHub-hosted runners and attaches the installers to a **draft** GitHub Release. Review it, then publish. Set the repository variable `VITE_API_URL` to your production API first. The app version comes from the tag.

CI (`desktop` job in `ci.yml`) runs `cargo fmt`, `cargo clippy -D warnings` and a full compile on Linux for every push. `pnpm check` runs only the fast `cargo fmt --check` and skips it with a message when Rust is not installed.

## Signing

Unsigned installers work but warn users (macOS Gatekeeper, Windows SmartScreen). The workflow signs and notarizes macOS builds when these repository **secrets** exist: `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), `APPLE_TEAM_ID`. Without them it builds unsigned. Windows signing is not wired up: it depends on your certificate vendor, so add the vendor's step to the workflow.

## What is not here yet

- **Auto-update.** It needs an updater key pair and a hosted update manifest. Add `tauri-plugin-updater` when you have a signing key to protect it.
- **Sign-in.** The Keycloak add-on's PKCE flow through the system browser is not implemented for desktop.
- **Verified builds.** Only the Linux target is compiled by CI on every push. macOS and Windows installers are built by the release workflow and have not been run on those systems by the template's authors; test an installer on each before you announce a release.
