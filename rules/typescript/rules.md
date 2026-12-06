# TypeScript Rules

## Toolchain & Runtime

- **Runtime & package manager**: Prefer **Bun** (`bun`, `bun test`, `bunx`).
- **Formatter & linter**: Use **Biome** or **Oxlint** with strict rules enabled.
- **Compiler strictness**: Enable `"strict": true`, `"noUncheckedIndexedAccess": true`, and `"exactOptionalPropertyTypes": true` in `tsconfig.json`.

## Language & Style Rules

1. **No `any`**: Never use explicit `any` (`ast-grep`: `ts/no-explicit-any`). Use `unknown` with type guards, schema parsing, or proper generics.
2. **No non-null assertions (`!`)**: Never use postfix `!` (`ast-grep`: `ts/no-non-null-assertion`). Handle `null`/`undefined` explicitly via narrowing, `??`, or typed errors.
3. **No raw `console.log` / `console.debug`**: Ban `console.log` and `console.debug` (`ast-grep`: `ts/no-console-log`) in committed code. Use a structured logger (or `Effect.log` in Effect-TS, or `process.stdout.write` / `process.stderr.write` in standalone CLIs).
4. **Immutability by default**: Prefer `readonly` properties, `ReadonlyArray<T>`, and `as const` over mutable structures.
5. **Discriminated unions over booleans**: Model mutually exclusive states with tagged/discriminated unions rather than optional fields or boolean flags.
6. **Explicit error handling**: Never swallow errors silently.
