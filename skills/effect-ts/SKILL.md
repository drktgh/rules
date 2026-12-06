---
name: effect-ts
description: >-
  Write idiomatic Effect-TS code using Effect.gen, Schema.TaggedError,
  Context.Service/Layer DI, BunRuntime.runMain, effect.solutions, and @effect/language-service.
---

# Effect-TS Idioms

Use this skill before writing or refactoring Effect-TS modules.

## Before Coding

- Inspect patterns via `bunx effect-solutions list` / `bunx effect-solutions show <topic>`.
- Reference `https://effect.website/llms.txt` (or `effect-smol/LLMS.md` for v4).
- Ensure `@effect/language-service` is active in `tsconfig.json`.

## Rules

1. Use `Effect.gen` / `Effect.fn` and always `yield*` effects.
2. Avoid tacit/point-free usage (`Effect.map((x) => fn(x))`, not `Effect.map(fn)`).
3. Model domain errors with `Schema.TaggedError`; never use raw `throw`, `try/catch`, or `new Promise(...)`.
4. Define services via `Context.Service` / `Effect.Service` with `R = never` methods and wire via `Layer`.
5. Use `effect/Schema` for validation/codecs and `BunRuntime.runMain` at entrypoints.

See `.rules/effect-ts/rules.md` for full examples.
