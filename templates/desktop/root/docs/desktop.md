# Desktop app (Tauri or Electron)

`apps/desktop` is one **Vite + React frontend** for **macOS (Apple silicon and Intel), Windows x64 and Linux x64** (Debian/Ubuntu `.deb` and `.AppImage`), wrapped by a **Tauri 2** shell, an **Electron** shell, or both. The frontend reuses `@kit/api-client`, `@kit/features` and `@kit/tokens`, so it calls the same NestJS API as web and mobile.

Why a separate frontend and not the Next.js app: a desktop app is a folder of static files loaded from disk. Next.js server features (server components, route handlers, image optimization) do not exist there.

## Pick a shell

|                       | Tauri 2                                                                                     | Electron                                                        |
| --------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Installer size        | a few MB (uses the system webview)                                                          | about 100 MB (ships Chromium and Node)                          |
| Rendering             | the OS webview: WebKit on macOS and Linux, WebView2 on Windows, so small differences per OS | the same Chromium on every OS, so one behaviour to test         |
| Native code           | Rust (`src-tauri`)                                                                          | TypeScript (`electron/`), plus any npm package                  |
| Needs on your machine | Rust toolchain, plus WebKit libraries on Linux                                              | nothing beyond Node; the Electron binary downloads on first run |
| Release tag           | `tauri-v1.2.3`                                                                              | `electron-v1.2.3`                                               |

Pick Tauri when download size and memory matter or you are comfortable with Rust. Pick Electron when your team writes only TypeScript, needs a native Node module, or wants identical rendering everywhere. The template ships both so you can try each; keep one:

```sh
pnpm kit remove tauri       # keep Electron
pnpm kit remove electron    # keep Tauri
pnpm kit init --without electron    # at project creation
```

Removing both removes the desktop app. `pnpm kit remove tauri --yes` also removes its Rust CI job, `lint:rust` and the Tauri origins from the CORS setting; removing Electron does the same for its job, workflow, dependencies and `app://bundle`.

## Develop

| Command                     | Opens                                                    |
| --------------------------- | -------------------------------------------------------- |
| `pnpm dev:tauri`            | a Tauri window with hot reload <!-- kit:tauri -->        |
| `pnpm dev:electron`         | an Electron window with hot reload <!-- kit:electron --> |
| `pnpm --filter desktop dev` | only the frontend, in a normal browser (Vite on :1420)   |

Start the API (`pnpm dev`) first. The window shows which shell it runs in and whether it can reach the API.

<!-- kit:begin tauri -->
Tauri prerequisites: Rust ([rustup](https://rustup.rs)) and, on Linux, `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`. On macOS install the Xcode command line tools; on Windows the WebView2 runtime ships with Windows 11 and recent Windows 10.
<!-- kit:end tauri -->

Electron prerequisites: none. The first Electron run downloads the Electron binary (about 100 MB, cached). <!-- kit:electron -->

## Configure

`VITE_API_URL` is baked into the bundle **at build time**, so it is public: anyone can unpack the app. Never put a secret in a `VITE_*` variable; secrets stay in `apps/api`.

The API must allow the desktop origins. `CORS_EXTRA_ORIGINS` is added to `CORS_ORIGINS` and the stacks set it to `tauri://localhost,http://tauri.localhost,app://bundle`: Tauri uses the first on macOS and Linux and the second on Windows, and Electron's packaged app is served from `app://bundle`. In development, `.env.example` also allows the Vite dev server (`http://localhost:1420`).

The content security policy allows `connect-src` to `https:` and `http://localhost:3001`: in `src-tauri/tauri.conf.json` for Tauri and the `CSP` constant in `electron/main.ts` for Electron. Tighten both to your API's origin before you ship.

<!-- kit:begin electron -->
## Electron security defaults

The renderer is sandboxed with context isolation on and no Node access. Navigation away from the app and new windows are blocked (an `https:` link opens in the system browser). The preload script exposes only `window.desktop` (shell, platform and, with sign-in, `auth`): never expose `ipcRenderer`; add one narrow function per capability and validate its arguments in the main process. The packaged app is single-instance. Permission requests (camera, microphone, location, notifications and so on) are all refused; allow one in `electron/main.ts` only for your own origin. The packaged app cannot be run as plain Node or with a debugger (`electronFuses` in `electron-builder.yml`).

When you add IPC:

- Use `ipcMain.handle` with `ipcRenderer.invoke`, and check `event.senderFrame.origin` against the app's origin in every handler. Refuse a missing frame.
- Check the type and size of every argument.
- To store a secret, use the async `safeStorage` methods (the sync ones are removed in Electron 46). If encryption is unavailable, or Linux reports the `basic_text` backend, do not save it as if it were protected.
<!-- kit:end electron -->

## Release

`pnpm --filter desktop electron:pack` builds an Electron installer for your own system, in `apps/desktop/release/`. Set `VITE_API_URL` (and `VITE_OIDC_ISSUER` for sign-in) to your production addresses first: they are baked in. <!-- kit:electron -->

<!-- kit:begin github -->
```sh
git tag tauri-v1.0.0          # or electron-v1.0.0; add -rc.1 for a prerelease
git push origin tauri-v1.0.0
```

The **Release desktop (Tauri)** or **Release desktop (Electron)** workflow builds all four targets on GitHub-hosted runners and attaches the installers to a **draft** GitHub Release. Review it, then publish. Set the repository variable `VITE_API_URL` to your production API first (Electron sign-in also needs `VITE_OIDC_ISSUER`). The app version comes from the tag.

<!-- kit:end github -->
Before you publish a `.deb`, replace the placeholder maintainer and author in `apps/desktop/electron-builder.yml` and `apps/desktop/package.json`.

CI runs, on every push: for Tauri `cargo fmt`, `cargo clippy -D warnings` and a full compile on Linux; for Electron a Linux package build and a smoke test that starts the packaged app under a virtual display and requires it to load the renderer. `pnpm check` runs only the fast `cargo fmt --check` and skips it with a message when Rust is not installed. <!-- kit:github -->

## Signing

Unsigned installers work but warn users (macOS Gatekeeper, Windows SmartScreen). Builds are unsigned until you set these: as environment variables for a local build, or as repository **secrets** for the release workflows. A local Electron build signs but does not notarize.

|                    | Tauri                                                                                       | Electron                                                   |
| ------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| macOS certificate  | `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` | `CSC_LINK` (base64 `.p12`), `CSC_KEY_PASSWORD`             |
| macOS notarization | `APPLE_ID`, `APPLE_PASSWORD` (app-specific), `APPLE_TEAM_ID`                                | `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` |
| Windows            | not wired: add your certificate vendor's step                                               | `WIN_CSC_LINK` (base64 `.pfx`), `WIN_CSC_KEY_PASSWORD`     |

## What is not here yet

- **Auto-update.** Tauri needs `tauri-plugin-updater` and an updater key pair; Electron needs `electron-updater` and a published update feed. Both need a signing key to protect them, so add them when you have one.
- **Sign-in in Tauri.** Only the Electron shell has it, and it asks again after a restart. <!-- kit:auth -->
- **Verified builds.** Only the Linux builds are compiled and run by the template's own CI. The Electron Linux package (`.deb`, unpacked app) was built and started here; macOS and Windows installers for both shells, and all signing, have not been run on those systems by the template's authors. Test an installer on each before you announce a release.
