# Fluent API review

The remaining limitation is erased `void` payloads. The other items have regression coverage in `tests/fluent.test.ts`.

## Generator cleanup after a rejected effect

Fixed. A rejected cleanup effect resumes with `undefined` so enclosing `finally` blocks can run. Cleanup preserves the original short circuit.

## Mapper signature complexity

Simplified. `Option.map` infers one receiver type instead of separate value, mode and presence parameters. Ambiguous overloads can use `.map(value => convert(value))` to select the applicable signature.

## Open-ended matcher tags

Fixed. A tag such as `user:${string}` represents many possible values. Registering one such tag requires a fallback or wildcard. Finite literal tags still support exhaustiveness checking.

## Open: callbacks annotated as void

TypeScript accepts `const fn: () => void = () => 42`. `map(fn)` retains `42` at runtime even though the annotation hides the payload. Mixed execution mode accounts for possible promises, not the erased value type. Use `tap` for effects and preserve the actual return type for data transformations. Do not silently discard a mapper's result.
