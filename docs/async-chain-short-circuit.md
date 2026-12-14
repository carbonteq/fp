# Async Chain Short-Circuit Semantics

**Date:** January 7, 2026  
**Scope:** `Option<T>` and `Result<T, E>` async chains

## Summary

When a chain becomes asynchronous, downstream success callbacks must **not execute** if the upstream resolves to `None` or `Err`. The mode describes execution, not the payload: `AsyncOption<T>` and `AsyncResult<T, E>` settle before the next callback. A synchronous branch that skips async work can stay synchronous; a chain with both possibilities has mode `"mixed"`.

## Why this matters

```ts
Result.Ok(1)
  .flatMap(async () => Result.Err("boom"))
  .map((x) => x + 1);
```

At the time `.map(...)` is attached, the chain is still in the "Ok lane." Once the async `flatMap` resolves to `Err`, the `map` must **not run**.

The same applies to `Option`:

```ts
Option.Some(1)
  .flatMap(async () => Option.None)
  .zip((x) => x + 1);
```

`zip` must **not run** when the upstream resolves to `None`.

## Observing the outcome

Pending containers are immutable. They report `isPending()` rather than success or failure. Await `toPromise()` to obtain a settled container. Converting between `Option` and `Result` preserves eventual absence or failure. Recovery and error callbacks run only if the settled outcome is a failure.

## Test coverage

Dedicated test files ensure the following for both `Option` and `Result`:

- `map` does not run after async `None`/`Err`.
- `zip` does not run after async `None`/`Err`.
- `flatZip` does not run after async `None`/`Err`.
