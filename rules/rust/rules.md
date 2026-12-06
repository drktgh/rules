# Rust Rules

## Toolchain & Verification

- **Formatting**: `cargo fmt --all -- --check` must pass with zero diff.
- **Linter**: Run `cargo clippy --all-targets --all-features -- -D warnings` with pedantic lints enabled (see `clippy.toml` template).
- **Tests**: Prefer `cargo nextest run` (or `cargo test --all-targets`).

## Mandatory Observability & Debugging (`tracing`)

- **`tracing` is mandatory** for all logging, diagnostics, and debugging (`tracing::trace!`, `tracing::debug!`, `tracing::info!`, `tracing::warn!`, `tracing::error!`, and `#[tracing::instrument]`).
- **Banned** in non-test code (`ast-grep`):
  - `println!` / `eprintln!` (`rust/no-println-use-tracing`)
  - `dbg!` (`rust/no-dbg-macro`)
  - `log::trace!` / `log::debug!` / `log::info!` / `log::warn!` / `log::error!` (`rust/no-log-crate-use-tracing`)

## Safety & Error Handling

1. **No `.unwrap()` in non-test code** (`ast-grep`: `rust/no-unwrap`): Propagate errors with `?`, convert `Option` with `.ok_or_else(...)`, or use explicit pattern matching. Avoid `.expect()` in production paths as well (enforced via Clippy `expect_used`).
2. **No `todo!()` or `unimplemented!()`** (`ast-grep`: `rust/no-todo-macro`): Complete the implementation or return a typed error.
3. **Typed Error Design**: Use `thiserror` for structured library/domain errors; reserve `anyhow` or `eyre` for binary entrypoints.
4. **`unsafe` Discipline**: Every `unsafe` block must carry an immediate `// SAFETY: ...` comment proving the invariants upheld.

## Examples

### Good

```rust
#[tracing::instrument(skip(raw))]
fn parse_port(raw: &str) -> Result<u16, std::num::ParseIntError> {
    tracing::debug!(bytes = raw.len(), "parsing port");
    let port = raw.trim().parse::<u16>()?;
    tracing::info!(port, "parsed port");
    Ok(port)
}
```

### Bad

```rust
// Fails rust/no-println-use-tracing, rust/no-dbg-macro, rust/no-log-crate-use-tracing, and rust/no-unwrap
fn parse_port_bad(raw: &str) -> u16 {
    println!("parsing port");
    log::info!("still using log crate");
    dbg!(raw);
    raw.trim().parse::<u16>().unwrap()
}
```
