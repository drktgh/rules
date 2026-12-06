# Effect-TS Rules

These rules extend [TypeScript Rules](../typescript/rules.md) for projects using **Effect** (targeting the Effect v3 ecosystem; for Effect v4 / `effect-smol`, also consult [effect-smol LLMS.md](https://github.com/Effect-TS/effect-smol/blob/main/LLMS.md)).

## Official References & IDE Tooling

Before guessing Effect APIs or combinator signatures, consult the official LLM-ready resources and tooling:

- **Effect Solutions**: Check idiomatic patterns via CLI:
  - `bunx effect-solutions list`
  - `bunx effect-solutions show <topic>`
  - Web: [https://www.effect.solutions](https://www.effect.solutions)
- **Effect Official Documentation (`llms.txt`)**:
  - Topic index: [https://effect.website/llms.txt](https://effect.website/llms.txt)
  - Full context: [https://effect.website/llms-full.txt](https://effect.website/llms-full.txt)
- **Effect Language Service (`@effect/language-service`)**:
  - Must be configured in `tsconfig.json` under `compilerOptions.plugins` (`{ "name": "@effect/language-service" }`) and the editor must use the workspace TypeScript version.
  - It catches floating/unyielded `Effect` values, missing `R` requirements, and invalid generator usage.

## Mandatory Idioms

1. **`Effect.gen` and `Effect.fn`**:
   - Use `Effect.gen(function* () { ... })` and `Effect.fn` for sequential workflows instead of deeply nested `.pipe(...)` chains.
   - Always `yield*` effects inside `Effect.gen`; never leave floating `Effect` values.
2. **Avoid tacit (point-free) usage**:
   - Write `Effect.map((x) => fn(x))` instead of `Effect.map(fn)` and avoid point-free `flow(...)` over overloaded functions.
   - Point-free style frequently erases generic type parameters across TypeScript overloads and obscures stack traces.
3. **Structured Error Handling (`Schema.TaggedError` / `Data.TaggedError`)**:
   - Model expected domain errors with `Schema.TaggedError` (or `Data.TaggedError`).
   - **Banned** (`ast-grep`): raw `throw` (`effect/no-raw-throw`), `try`/`catch` (`effect/no-try-catch`), and `new Promise(...)` (`effect/no-new-promise`).
   - Wrap synchronous/async foreign boundaries with `Effect.try`, `Effect.tryPromise`, or `Effect.async`, and handle errors via `Effect.catchTag` / `Effect.catchAll`.
4. **Services & Dependency Injection (`Context.Tag` & `Layer`)**:
   - Define services using `Context.Tag` (or `Effect.Service`) with `readonly` methods.
   - Keep individual service method signatures free of leaked requirements (`R = never`); compose dependencies cleanly through `Layer`.
5. **Data Modeling (`effect/Schema`)**:
   - Use `Schema` (from `effect`) for validation, branded types, variants, and JSON codecs instead of third-party validators (`ast-grep`: `effect/no-zod-import` bans `zod`).
6. **Application Entrypoints (`runMain`)**:
   - Execute top-level programs with `BunRuntime.runMain(program)` (or `NodeRuntime.runMain(program)`) so `SIGINT`/interruption and resource finalization work cleanly.
   - Avoid calling `Effect.runPromise` / `Effect.runSync` inside library or service modules (`ast-grep`: `effect/no-effect-run-promise` enforces this outside entrypoints, `cli/`, and tests).
7. **Testing**:
   - Use `@effect/vitest` (or Bun tests backed by a managed `ManagedRuntime` and `TestClock`) instead of mocking internals ad-hoc.

## Examples

### Good

```ts
import { BunRuntime } from "@effect/platform-bun";
import { Context, Effect, Layer, Schema } from "effect";

class FetchError extends Schema.TaggedError<FetchError>()("FetchError", {
  url: Schema.String,
  cause: Schema.Unknown,
}) {}

class UsersRepo extends Context.Tag("UsersRepo")<
  UsersRepo,
  {
    readonly findById: (id: string) => Effect.Effect<string, FetchError>;
  }
>() {}

const UsersRepoLive = Layer.succeed(UsersRepo, {
  findById: (id) =>
    Effect.tryPromise({
      try: (signal) => fetch(`/api/users/${id}`, { signal }).then((r) => r.text()),
      catch: (cause) => new FetchError({ url: `/api/users/${id}`, cause }),
    }),
});

const program = Effect.gen(function* () {
  const repo = yield* UsersRepo;
  const raw = yield* repo.findById("42");
  return yield* Effect.succeed(raw).pipe(Effect.map((text) => text.trim()));
}).pipe(
  Effect.catchTag("FetchError", (err) => Effect.logError(`Failed ${err.url}`)),
  Effect.provide(UsersRepoLive),
);

BunRuntime.runMain(program);
```

### Bad

```ts
// Fails effect/no-try-catch, effect/no-raw-throw, effect/no-new-promise, and tacit style
async function badFetch(id: string): Promise<string> {
  try {
    return await new Promise((resolve) => resolve(id));
  } catch {
    throw new Error("failed");
  }
}
```
