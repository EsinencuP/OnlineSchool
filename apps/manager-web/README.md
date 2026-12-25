# Cabinets

Two builds share the design and nothing else.

| Build   | Command                                | Entry          | Data                                         |
| ------- | -------------------------------------- | -------------- | -------------------------------------------- |
| Working | `pnpm build` (output `dist`)           | `src/main.tsx` | the API through `src/api`, screens `src/app` |
| Demo    | `pnpm build:demo` (output `dist-demo`) | `src/demo.tsx` | synthetic people in memory, a role switch    |

The working build fails if a demo module gets into it. The root `vercel.json` publishes the working build,
`apps/manager-web/vercel.json` publishes the demo as a separate project.

## Rules of the working build

- Every read goes through `useData(key, request)`: loading, stale data and refresh are handled there.
- Every command goes through `useCommand().run(input, request)`. While the outcome is unknown the same
  input keeps its idempotency key, so a repeated click never makes a second operation.
- Texts of server errors live in `src/api/error-messages.ts`. An unknown code shows the request number.
- A route opens for its own role only, and the server checks every request again.
- `Act` is a command behind a button, `Ready` shows the states of loaded data, `Panel` is a card.

## See it running

`pnpm stand` starts a disposable local database, the API, the worker and the cabinets, and prints
synthetic people for each role. See [tests](../../tests/README.md).
