# Cabinets

One set of screens, two builds. The demo is the same application: only the answers come from an API that
lives in the browser instead of the server.

| Build   | Command                                | Entry          | Data                                                      |
| ------- | -------------------------------------- | -------------- | --------------------------------------------------------- |
| Working | `pnpm build` (output `dist`)           | `src/main.tsx` | the server, one role of the signed-in person              |
| Demo    | `pnpm build:demo` (output `dist-demo`) | `src/demo.tsx` | `src/demo`: synthetic people in memory, a switch of roles |

Screens of a role are in `src/app/<role>`, parts common to staff in `src/app`, parts without data in `src/shared`,
tokens and layers of style in `src/styles`. Nothing in `src/app` knows about the demo.

`src/demo` answers the same requests as the server, with the same shapes and refusal codes; tests compare them with
the OpenAPI contract. A new endpoint on a screen needs an answer in the demo too.

The working build fails if a demo module gets into it. The root `vercel.json` publishes the working build,
`apps/manager-web/vercel.json` publishes the demo as a separate project.

## Rules of the working build

- Every read goes through `useData(key, request)`: loading, stale data and refresh are handled there.
- Every command goes through `useCommand().run(input, request)`. While the outcome is unknown the same
  input keeps its idempotency key, so a repeated click never makes a second operation.
- Texts of server errors live in `src/api/error-messages.ts`. An unknown code shows the request number.
- A route opens for its own role only, and the server checks every request again.
- A form sends the version of the record that the person saw when it opened (`version` of `Act`, `useSeen`). The page
  refreshes itself, so the current version would silently pass over a change made by somebody else.
- `Act` is a command behind a button, `Ready` shows the states of loaded data, `Panel` is a card.

## See it running

`pnpm stand` starts a disposable local database, the API, the worker and the cabinets, and prints
synthetic people for each role. See [tests](../../tests/README.md).
