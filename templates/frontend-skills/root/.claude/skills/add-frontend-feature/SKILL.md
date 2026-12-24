---
name: add-frontend-feature
description: Add a screen or a feature that calls the API, in the web or desktop app. Use when building UI that loads, sends or streams data.
---

# Add a frontend feature

Work in this order. Skip a step that the feature does not need.

Keep new code outside `kit:begin` / `kit:end` blocks: removing that feature deletes everything inside.

1. **Schema.** Add Zod schemas and types in `packages/contracts/src/`, export them from `index.ts`. Imports there end in `.js`.
2. **Endpoint.** Check `apps/api` has it. If not, add it, following `apps/api/AGENTS.md`. NestJS validates with the schema; FastAPI mirrors it in a Pydantic model. On NestJS, also add the route to `apps/api/src/docs/openapi.ts`.
3. **Client.** Add a method in `packages/api-client/src/index.ts`: parse the input, call `post` with the `signal`, parse the response. For a GET, add a sibling of `post` there.
4. **Hook.** Add it in `packages/features/src/` and export it from `index.ts`. Use `useQuery` to read and `useMutation` to write. Pass the query's `signal` to the client. For streaming, follow `use-generate-stream.ts` if the project has it.
5. **Screen.** Build it in the app (`apps/web` or `apps/desktop`). Show loading, empty, error and success. Label every control.
6. **Test.** Test the hook in `packages/features`: success, failure and, if it can be cancelled, cancel.
7. Run `pnpm check`.

If `apps/mobile` exists, it uses the same hooks; do not break them.
