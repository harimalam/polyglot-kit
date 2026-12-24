---
paths:
  - "apps/web/**"
  - "apps/desktop/**"
  - "packages/features/**"
  - "packages/api-client/**"
---

# Frontend rules

A folder named here may not exist in this project; skip what does not apply.

## Where code goes
- Call the backend only through `@kit/api-client`, never with `fetch` in a component.
- Declare request and response shapes in `@kit/contracts`.
- Data hooks go in `@kit/features`. UI stays in the app; do not share components between apps.

## Before writing code
- Look for an existing hook, component or helper and reuse it.
- Do not add a library unless the user asks.
- Check in the source that a function or prop exists before using it.
- Keep to the task and match the surrounding code. No unrelated changes.

## Behaviour
- Every screen that loads data handles loading, empty, error and success.
- Cancel a request that is replaced or whose screen closes.
- Do not fetch data in `useEffect`; use React Query. A streaming hook with an `AbortController` is the exception.
- Use `useEffect` only to sync with something outside React, and clean up after it.

## Accessibility and security
- Use native elements. Every control has a label, visible focus and keyboard support.
- Never render AI or user text as raw HTML.
- The server checks permissions. Hiding a button is not access control.
- No secrets in client code, `NEXT_PUBLIC_*` or `VITE_*`.

## Next.js (`apps/web`)
- Read `apps/web/AGENTS.md` and the docs bundled with the installed version before using a Next.js API.
- A Server Action checks login and permission itself; a page-level check does not cover it.
- The file is `proxy.ts`, not `middleware.ts`. It is not the only access control.
- Do not add webpack configuration.

## Desktop (`apps/desktop`)
- The renderer has no Node access. Do not turn off `sandbox`, `contextIsolation` or `webSecurity`.
- The same UI may run in Tauri, Electron or both. Keep shell-specific code in `src/lib`.
- Before adding IPC, permissions or secret storage, read `docs/desktop.md`.

## Done
- `pnpm check` passes.
