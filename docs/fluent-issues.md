# Fluent API review: open issues

These are static review findings, not four confirmed runtime failures. Keep the existing fluent API and avoid adding special cases for every TypeScript inference limitation.

## Generator cleanup after a rejected effect

`src/driver.ts` resumes successful yields from `finally`, but a rejection while inspecting a cleanup yield can leave the iterator suspended. A nested `finally` that releases a resource may never run. Check both direct generators and adapters. A cleanup exception must not disappear, and a successful cleanup must preserve the initial short circuit.

## Mapper signature complexity

`Option.map` has five generic parameters. Three describe the receiver so that `Some | None` and sync/async receiver unions remain callable. Simplify only if ordinary inference, explicit output types, callback unions, and receiver unions still work. Ambiguous overloads can use `.map(value => convert(value))`.

## Open-ended matcher tags

A tag such as `user:${string}` represents many possible values. Registering `user:created` through a variable of that type must not make `.exhaustive()` valid for `user:deleted`. Require a fallback or wildcard, without losing exhaustiveness for finite literal tags.

## Callbacks annotated as void

TypeScript accepts `const fn: () => void = () => 42`. `map(fn)` retains `42` at runtime even though the annotation hides the payload. Mixed execution mode accounts for possible promises, not the erased value type. Use `tap` for effects and preserve the actual return type for data transformations. Do not silently discard a mapper's result.
