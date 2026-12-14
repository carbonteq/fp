import { Option as OldOption } from "./option.js"
import { ExperimentalOption } from "./option-experimental.js"
import { Result as OldResult } from "./result.js"
import { ExperimentalResult } from "./result-experimental.js"
import { STATE } from "./outcome.js"
import type { Join, Mode, ModeOf, Resolve } from "./mode.js"
import { isPromiseLike } from "./utils.js"

type MatchableValue = { readonly _tag: string }

// =============================================================================
// Type Utilities
// =============================================================================

/**
 * Extract the `_tag` values from a discriminated union.
 */
type GetTags<T> =
  T extends OldOption<unknown, Mode>
    ? "Some" | "None"
    : T extends OldResult<unknown, unknown, Mode>
      ? "Ok" | "Err"
      : T extends { readonly _tag: infer Tag extends string }
        ? Tag
        : never

/**
 * Extract the variant of T that has the given tag.
 */
type ExtractByTag<T, Tag> = T extends { readonly _tag: Tag } ? T : never

type IsPromiseLike<T> = T extends PromiseLike<unknown> ? true : false

/** Built-in containers expose payloads; custom unions expose their variant. */
type GetInnerType<T, Tag extends string> = T extends
  | OldOption<infer V, Mode>
  | ExperimentalOption<infer V>
  ? Tag extends "Some"
    ? V
    : T
  : T extends
        | OldResult<infer V, infer E, Mode>
        | ExperimentalResult<infer V, infer E>
    ? Tag extends "Ok"
      ? V
      : Tag extends "Err"
        ? E
        : T
    : ExtractByTag<T, Tag>

type MatchInput<T, Tag extends string> = GetInnerType<T, Tag>

type HasPromiseLikePayload<T> = true extends (
  T extends OldOption<unknown, infer M>
    ? M extends "sync"
      ? false
      : true
    : T extends OldResult<unknown, infer E, infer M>
      ? (M extends "sync" ? false : true) | IsPromiseLike<E>
      : T extends ExperimentalOption<infer V>
        ? IsPromiseLike<V>
        : T extends ExperimentalResult<infer V, infer E>
          ? IsPromiseLike<V> | IsPromiseLike<E>
          : false
)
  ? true
  : false

type SyncMatchable<T extends MatchableValue> =
  HasPromiseLikePayload<T> extends true ? never : T

function predicateAnd<T>(
  ...predicates: Array<(value: T) => boolean>
): (value: T) => boolean {
  return (value: T): boolean =>
    predicates.every((predicate) => predicate(value))
}

function predicateOr<T>(
  ...predicates: Array<(value: T) => boolean>
): (value: T) => boolean {
  return (value: T): boolean => predicates.some((predicate) => predicate(value))
}

/**
 * Represents a compile-time exhaustiveness error.
 * When pattern matching is incomplete, this type surfaces the missing cases.
 */
type ExhaustiveError<Missing extends string> = {
  readonly _tag: "ExhaustiveError"
  readonly error: "Pattern matching is not exhaustive"
  readonly missingCases: Missing
}

// =============================================================================
// Pattern Types
// =============================================================================

/** Base pattern interface */
interface BasePattern<Tag extends string> {
  readonly _patternTag: Tag
}

/** Pattern for matching Option.Some with optional predicate guard */
interface SomePattern<T = unknown> extends BasePattern<"Some"> {
  readonly predicate?: (val: T) => boolean
  readonly _hasPredicate: boolean
}

/** Pattern for matching Option.None */
interface NonePattern extends BasePattern<"None"> {
  readonly _hasPredicate: false
}

/** Pattern for matching Result.Ok with optional predicate guard */
interface OkPattern<T = unknown> extends BasePattern<"Ok"> {
  readonly predicate?: (val: T) => boolean
  readonly _hasPredicate: boolean
}

/** Pattern for matching Result.Err with optional predicate guard */
interface ErrPattern<E = unknown> extends BasePattern<"Err"> {
  readonly predicate?: (err: E) => boolean
  readonly _hasPredicate: boolean
}

/** Wildcard pattern that matches anything */
interface WildcardPattern extends BasePattern<"_"> {}

/** Union of all pattern types */
type Pattern<T = unknown, E = unknown> =
  | SomePattern<T>
  | NonePattern
  | OkPattern<T>
  | ErrPattern<E>
  | WildcardPattern

// =============================================================================
// Pattern Namespace (P)
// =============================================================================

/** Pattern for Some without predicate - marks tag as fully consumed */
interface SomePatternNoPredicate<_T = unknown> extends BasePattern<"Some"> {
  readonly predicate: undefined
  readonly _hasPredicate: false
}

/** Pattern for Some with predicate - does NOT consume tag */
interface SomePatternWithPredicate<T = unknown> extends BasePattern<"Some"> {
  readonly predicate: (val: T) => boolean
  readonly _hasPredicate: true
}

/** Pattern for Ok without predicate - marks tag as fully consumed */
interface OkPatternNoPredicate<_T = unknown> extends BasePattern<"Ok"> {
  readonly predicate: undefined
  readonly _hasPredicate: false
}

/** Pattern for Ok with predicate - does NOT consume tag */
interface OkPatternWithPredicate<T = unknown> extends BasePattern<"Ok"> {
  readonly predicate: (val: T) => boolean
  readonly _hasPredicate: true
}

/** Pattern for Err without predicate - marks tag as fully consumed */
interface ErrPatternNoPredicate<_E = unknown> extends BasePattern<"Err"> {
  readonly predicate: undefined
  readonly _hasPredicate: false
}

/** Pattern for Err with predicate - does NOT consume tag */
interface ErrPatternWithPredicate<E = unknown> extends BasePattern<"Err"> {
  readonly predicate: (err: E) => boolean
  readonly _hasPredicate: true
}

/**
 * Pattern constructors for type-safe pattern matching.
 *
 * @example
 * ```ts
 * import { match, P } from "@carbonteq/fp";
 *
 * // Basic patterns
 * match(option)
 *   .with(P.Some(), (v) => v * 2)
 *   .with(P.None(), () => 0)
 *   .exhaustive();
 *
 * // With predicate guards
 * match(option)
 *   .with(P.Some((x) => x > 10), (v) => "big")
 *   .with(P.Some(), (v) => "small")
 *   .with(P.None(), () => "none")
 *   .exhaustive();
 * ```
 */
export const P = {
  /**
   * Predicate helper that checks if a value is in the `Some` state.
   *
   * @example
   * ```ts
   * match(option)
   *   .when(P.IsSome, () => "has value")
   *   .otherwise(() => "none");
   * ```
   */
  IsSome: (value: MatchableValue): boolean => getEffectiveTag(value) === "Some",

  /**
   * Predicate helper that checks if a value is in the `None` state.
   */
  IsNone: (value: MatchableValue): boolean => getEffectiveTag(value) === "None",

  /**
   * Predicate helper that checks if a value is in the `Ok` state.
   */
  IsOk: (value: MatchableValue): boolean => getEffectiveTag(value) === "Ok",

  /**
   * Predicate helper that checks if a value is in the `Err` state.
   */
  IsErr: (value: MatchableValue): boolean => getEffectiveTag(value) === "Err",

  /**
   * Predicate helper for exact equality checks.
   * Uses `Object.is` semantics.
   *
   * @example
   * ```ts
   * match(result)
   *   .with(P.Ok(P.eq(42)), () => "exactly 42")
   *   .with(P.Ok(), () => "other ok")
   *   .with(P.Err(), () => "err")
   *   .exhaustive();
   * ```
   */
  eq:
    <T>(expected: T) =>
    (actual: T): boolean =>
      Object.is(actual, expected),

  /**
   * Predicate helper for membership checks against a list of values.
   * Uses `Object.is` semantics.
   *
   * @example
   * ```ts
   * match(result)
   *   .with(P.Err(P.oneOf("timeout", "offline")), () => "retry")
   *   .with(P.Err(), () => "fail")
   *   .with(P.Ok(), () => "ok")
   *   .exhaustive();
   * ```
   */
  oneOf:
    <T>(...expected: readonly T[]) =>
    (actual: T): boolean =>
      expected.some((item) => Object.is(item, actual)),

  /**
   * Predicate helper that negates another predicate.
   *
   * @example
   * ```ts
   * match(result)
   *   .with(P.Ok(P.not(P.eq(42))), () => "not 42")
   *   .with(P.Ok(), () => "exactly 42")
   *   .with(P.Err(), () => "err")
   *   .exhaustive();
   * ```
   */
  not:
    <T>(predicate: (value: T) => boolean) =>
    (value: T): boolean =>
      !predicate(value),

  /**
   * Predicate helper that requires all predicates to match.
   */
  and: predicateAnd,

  /**
   * Alias of `P.and`.
   */
  all: predicateAnd,

  /**
   * Predicate helper that requires at least one predicate to match.
   */
  or: predicateOr,

  /**
   * Alias of `P.or`.
   */
  any: predicateOr,

  /**
   * Pattern that matches `Option.Some`.
   * Without predicate: consumes the tag for exhaustiveness.
   * With predicate: does NOT consume the tag (allows fallthrough).
   */
  Some: (<T = unknown>(predicate?: (val: T) => boolean) =>
    predicate
      ? ({ _patternTag: "Some", predicate, _hasPredicate: true } as const)
      : ({
          _patternTag: "Some",
          predicate: undefined,
          _hasPredicate: false,
        } as const)) as {
    <T = unknown>(): SomePatternNoPredicate<T>
    <T>(predicate: (val: T) => boolean): SomePatternWithPredicate<T>
  },

  /**
   * Pattern that matches `Option.None`.
   */
  None: (): NonePattern => ({
    _patternTag: "None",
    _hasPredicate: false,
  }),

  /**
   * Pattern that matches `Result.Ok`.
   * Without predicate: consumes the tag for exhaustiveness.
   * With predicate: does NOT consume the tag (allows fallthrough).
   */
  Ok: (<T = unknown>(predicate?: (val: T) => boolean) =>
    predicate
      ? ({ _patternTag: "Ok", predicate, _hasPredicate: true } as const)
      : ({
          _patternTag: "Ok",
          predicate: undefined,
          _hasPredicate: false,
        } as const)) as {
    <T = unknown>(): OkPatternNoPredicate<T>
    <T>(predicate: (val: T) => boolean): OkPatternWithPredicate<T>
  },

  /**
   * Pattern that matches `Result.Err`.
   * Without predicate: consumes the tag for exhaustiveness.
   * With predicate: does NOT consume the tag (allows fallthrough).
   */
  Err: (<E = unknown>(predicate?: (err: E) => boolean) =>
    predicate
      ? ({ _patternTag: "Err", predicate, _hasPredicate: true } as const)
      : ({
          _patternTag: "Err",
          predicate: undefined,
          _hasPredicate: false,
        } as const)) as {
    <E = unknown>(): ErrPatternNoPredicate<E>
    <E>(predicate: (err: E) => boolean): ErrPatternWithPredicate<E>
  },

  /**
   * Wildcard pattern that matches anything.
   * Use with `otherwise()` for catch-all handling.
   */
  _: { _patternTag: "_" } as WildcardPattern,
} as const

// =============================================================================
// Match Builder Types
// =============================================================================

/**
 * Handler function type for pattern matching.
 */
type MatchHandler<T, R> = (value: T) => R

// Open key sets (string or a template index signature) require no particular key.
// One dynamic registration cannot cover such a set or a union of literal tags.
type Covered<Tag extends string, Whole = Tag> =
  {} extends Record<Tag, unknown>
    ? never
    : Tag extends unknown
      ? [Whole] extends [Tag]
        ? Tag
        : never
      : never

const WHEN = Symbol("when")
const WILDCARD = Symbol("wildcard")

/**
 * Internal case representation stored by the builder.
 */
interface MatchCase<T, R> {
  readonly tag: string | typeof WHEN | typeof WILDCARD
  readonly predicate?: (val: unknown) => boolean
  readonly handler: MatchHandler<T, R>
}

/**
 * Builder interface for fluent pattern matching.
 *
 * @template T - The type being matched
 * @template Matched - Union of tags that have been matched
 * @template Returns - Union of return types from handlers
 */
interface MatchBuilder<T, Matched extends string, Returns> {
  /**
   * Add a pattern match case using a string tag.
   *
   * @example
   * ```ts
   * match(option)
   *   .with("Some", (v) => v * 2)
   *   .with("None", () => 0)
   *   .exhaustive();
   * ```
   */
  with<Tag extends Exclude<GetTags<T>, Matched>, R>(
    tag: Tag,
    handler: MatchHandler<MatchInput<T, Tag>, R>,
  ): MatchBuilder<T, Matched | Covered<Tag>, Returns | R>

  /**
   * Add a pattern match case using a Pattern object without predicate.
   * This variant fully consumes the tag for exhaustiveness checking.
   *
   * @example
   * ```ts
   * match(option)
   *   .with(P.Some(), (v) => v * 2)
   *   .with(P.None(), () => "none")
   *   .exhaustive();
   * ```
   */
  with<Tag extends Exclude<GetTags<T>, Matched>, R>(
    pattern: BasePattern<Tag> & { readonly _hasPredicate: false },
    handler: MatchHandler<MatchInput<T, Tag>, R>,
  ): MatchBuilder<T, Matched | Covered<Tag>, Returns | R>

  /**
   * Add a pattern match case using a Pattern object with predicate guard.
   * This variant does NOT consume the tag (allows multiple guarded patterns).
   *
   * @example
   * ```ts
   * match(option)
   *   .with(P.Some((x) => x > 10), () => "big")
   *   .with(P.Some(), () => "small")  // Still allowed
   *   .with(P.None(), () => "none")
   *   .exhaustive();
   * ```
   */
  with<Tag extends GetTags<T>, R>(
    pattern: BasePattern<Tag> & {
      readonly _hasPredicate: true
      readonly predicate: (value: MatchInput<T, NoInfer<Tag>>) => boolean
    },
    handler: MatchHandler<MatchInput<T, Tag>, R>,
  ): MatchBuilder<T, Matched, Returns | R>

  /**
   * Add a wildcard pattern case that matches any remaining value.
   *
   * This consumes all tags for exhaustiveness checking.
   */
  with<R>(
    pattern: WildcardPattern,
    handler: MatchHandler<T, R>,
  ): MatchBuilder<T, GetTags<T>, Returns | R>

  /**
   * Add a predicate-based match case.
   *
   * NOTE: `when()` predicates are evaluated before tag/pattern `.with(...)`
   * cases, regardless of declaration order.
   *
   * @example
   * ```ts
   * match(option)
   *   .when((v) => v.isSome() && v.unwrap() > 10, () => "big some")
   *   .otherwise(() => "other");
   * ```
   */
  when<R>(
    predicate: (value: T) => boolean,
    handler: MatchHandler<T, R>,
  ): MatchBuilder<T, Matched, Returns | R>

  /**
   * Finalize the match, requiring all cases to be handled.
   * Missing cases make this call invalid at compile time.
   *
   * @example
   * ```ts
   * // Compiles: all cases handled
   * match(option)
   *   .with("Some", (v) => v)
   *   .with("None", () => 0)
   *   .exhaustive();
   *
   * // Type error: missing "None" case
   * match(option)
   *   .with("Some", (v) => v)
   *   .exhaustive();
   * ```
   */
  exhaustive(
    ...missing: [Exclude<GetTags<T>, Matched>] extends [never]
      ? []
      : [error: ExhaustiveError<Exclude<GetTags<T>, Matched>>]
  ): Returns

  /**
   * Finalize the match with a fallback for unhandled cases.
   *
   * @example
   * ```ts
   * match(option)
   *   .with("Some", (v) => v * 2)
   *   .otherwise(() => 0);  // Handles None
   * ```
   */
  otherwise<R>(fallback: MatchHandler<T, R>): Returns | R
}

// =============================================================================
// Match Builder Implementation
// =============================================================================

/**
 * Internal builder class implementing the fluent API.
 * Uses looser internal types with explicit assertions for public API compliance.
 */
class MatchBuilderImpl<
  T extends MatchableValue,
  _Matched extends string,
  _Returns,
> {
  readonly #value: T
  readonly #cases: MatchCase<unknown, unknown>[]

  constructor(value: T, cases: MatchCase<unknown, unknown>[] = []) {
    this.#value = value
    this.#cases = cases
  }

  // biome-ignore lint/suspicious/noExplicitAny: internal implementation flexibility
  with(tagOrPattern: any, handler: any): any {
    const tag =
      typeof tagOrPattern === "string"
        ? tagOrPattern
        : tagOrPattern._patternTag === "_"
          ? WILDCARD
          : tagOrPattern._patternTag
    const predicate =
      typeof tagOrPattern === "object" && "predicate" in tagOrPattern
        ? (tagOrPattern.predicate as ((val: unknown) => boolean) | undefined)
        : undefined

    const newCase: MatchCase<unknown, unknown> = {
      tag,
      predicate,
      handler,
    }

    return new MatchBuilderImpl(this.#value, [...this.#cases, newCase])
  }

  // biome-ignore lint/suspicious/noExplicitAny: internal implementation flexibility
  when(predicate: any, handler: any): any {
    const newCase: MatchCase<unknown, unknown> = {
      tag: WHEN,
      predicate: predicate as (val: unknown) => boolean,
      handler: handler as MatchHandler<unknown, unknown>,
    }

    return new MatchBuilderImpl(this.#value, [...this.#cases, newCase])
  }

  exhaustive(): _Returns {
    return this.#execute() as _Returns
  }

  // biome-ignore lint/suspicious/noExplicitAny: internal implementation flexibility
  otherwise(fallback: any): any {
    return this.#execute(fallback as MatchHandler<unknown, unknown>)
  }

  #execute(fallback?: MatchHandler<unknown, unknown>): unknown {
    const value = this.#value
    const tag = getEffectiveTag(value)

    // First, try predicate-based cases (when)
    for (const c of this.#cases) {
      if (c.tag === WHEN && c.predicate?.(value)) {
        return c.handler(value)
      }
    }

    // Then, try tag-based cases
    for (const c of this.#cases) {
      if (c.tag === tag) {
        // Check predicate guard if present
        if (c.predicate) {
          // Extract the inner value for predicate check
          const innerValue = this.#extractInnerValue(value)
          if (c.predicate(innerValue)) {
            return c.handler(innerValue)
          }
        } else {
          // No predicate, just match by tag
          const innerValue = this.#extractInnerValue(value)
          return c.handler(innerValue)
        }
      }
    }

    // Check for wildcard pattern
    for (const c of this.#cases) {
      if (c.tag === WILDCARD) {
        return c.handler(value)
      }
    }

    // Use fallback if provided
    if (fallback) {
      return fallback(value)
    }

    // This should never happen if exhaustive() type checking works
    throw new UnmatchedCaseError(tag)
  }

  #extractInnerValue(value: T): unknown {
    if (value instanceof OldOption || value instanceof OldResult) {
      const state = value[STATE]
      if (state instanceof Promise) {
        throw new TypeError(
          "Settle the Option/Result via toPromise() before matching.",
        )
      }
      if (state.ok) return state.value
      return value instanceof OldResult ? state.error : value
    }
    if (value instanceof ExperimentalOption) {
      return value.isSome() ? value.unwrap() : value
    }
    if (value instanceof ExperimentalResult) {
      return value.isOk() ? value.unwrap() : value.unwrapErr()
    }
    return value
  }
}

// =============================================================================
// Error Types
// =============================================================================

/**
 * Error thrown when pattern matching fails at runtime.
 * This should rarely occur if compile-time exhaustiveness is properly enforced.
 */
export class UnmatchedCaseError extends Error {
  readonly name = "UnmatchedCaseError"

  constructor(tag: string) {
    super(`Unmatched case: ${tag}`)
  }
}

function getEffectiveTag(value: MatchableValue): string {
  if (
    (value instanceof OldOption || value instanceof OldResult) &&
    value.isPending()
  ) {
    throw new TypeError(
      "Settle the Option/Result via toPromise() before matching.",
    )
  }
  return value._tag
}

function hasPromiseLikeInnerValue(value: MatchableValue): boolean {
  if (value instanceof OldOption || value instanceof OldResult) {
    const state = value[STATE]
    return isPromiseLike(state) || (!state.ok && isPromiseLike(state.error))
  }
  if (value instanceof ExperimentalOption) {
    return value.isSome() && isPromiseLike(value.unwrap())
  }
  if (value instanceof ExperimentalResult) {
    return isPromiseLike(value.isOk() ? value.unwrap() : value.unwrapErr())
  }
  return false
}

// =============================================================================
// Main Entry Point
// =============================================================================

/**
 * Create a fluent pattern matcher for discriminated unions.
 *
 * Supports `Option`, `Result`, and any type with a `_tag` discriminant.
 *
 * `match()` is synchronous. Stable containers with async or mixed execution
 * modes must be settled via `toPromise()` first. Experimental containers must
 * not contain Promise-like payloads.
 *
 * @template T - The discriminated union type to match
 * @param value - The value to pattern match on
 * @returns A `MatchBuilder` for fluent pattern matching
 *
 * @example
 * ```ts
 * import { match, P, Option, Result } from "@carbonteq/fp";
 *
 * // Option matching
 * const doubled = match(Option.Some(21))
 *   .with("Some", (v) => v * 2)
 *   .with("None", () => 0)
 *   .exhaustive();
 * // 42
 *
 * // Result matching
 * const message = match(Result.Ok("success"))
 *   .with("Ok", (v) => `Got: ${v}`)
 *   .with("Err", (e) => `Error: ${e}`)
 *   .exhaustive();
 * // "Got: success"
 *
 * // With predicate guards
 * const category = match(Option.Some(75))
 *   .with(P.Some((x) => x >= 90), () => "A")
 *   .with(P.Some((x) => x >= 80), () => "B")
 *   .with(P.Some((x) => x >= 70), () => "C")
 *   .with(P.Some(), () => "F")
 *   .with(P.None(), () => "N/A")
 *   .exhaustive();
 * // "C"
 *
 * // With otherwise fallback
 * const safe = match(option)
 *   .with("Some", (v) => v)
 *   .otherwise(() => defaultValue);
 *
 * // Generic discriminated unions
 * type Shape =
 *   | { _tag: "circle"; radius: number }
 *   | { _tag: "rect"; width: number; height: number };
 *
 * const area = match(shape)
 *   .with("circle", (s) => Math.PI * s.radius ** 2)
 *   .with("rect", (s) => s.width * s.height)
 *   .exhaustive();
 * ```
 */
export function match<T extends MatchableValue>(
  value: SyncMatchable<T>,
): MatchBuilder<T, never, never> {
  if (hasPromiseLikeInnerValue(value)) {
    throw new TypeError(
      "match() does not support Promise-like inner values. Await via toPromise() first, then match the settled Option/Result.",
    )
  }

  return new MatchBuilderImpl<T, never, never>(value)
}

// =============================================================================
// Legacy Function Wrappers (for backward compatibility)
// =============================================================================

/**
 * Pattern match on a Result using an object with Ok and Err handlers.
 *
 * @deprecated Use `result.match()` instance method or `match(result)` builder instead.
 *
 * @example
 * ```ts
 * // Deprecated:
 * matchRes(result, { Ok: ..., Err: ... });
 *
 * // Preferred:
 * result.match({ Ok: ..., Err: ... });
 * // or
 * match(result).with("Ok", ...).with("Err", ...).exhaustive();
 * ```
 */
export function matchRes<T, E, M extends Mode, U, V>(
  r: OldResult<T, E, M>,
  branches: { Ok: (val: T) => U; Err: (err: E) => V },
): Resolve<
  Join<
    M,
    ModeOf<
      ([T] extends [never] ? never : U) | ([E] extends [never] ? never : V)
    >
  >,
  Awaited<([T] extends [never] ? never : U) | ([E] extends [never] ? never : V)>
>
export function matchRes<T, E, U>(
  r: ExperimentalResult<T, E>,
  branches: { Ok: (val: T) => U; Err: (err: E) => U },
): U
export function matchRes(r: unknown, branches: unknown): unknown {
  // The overloads guarantee that these branches belong to this container.
  const container = r as { match(branches: unknown): unknown }
  return container.match(branches)
}

/**
 * Pattern match on an Option using an object with Some and None handlers.
 *
 * @deprecated Use `option.match()` instance method or `match(option)` builder instead.
 *
 * @example
 * ```ts
 * // Deprecated:
 * matchOpt(option, { Some: ..., None: ... });
 *
 * // Preferred:
 * option.match({ Some: ..., None: ... });
 * // or
 * match(option).with("Some", ...).with("None", ...).exhaustive();
 * ```
 */
export function matchOpt<T, M extends Mode, S extends boolean, U, V>(
  o: OldOption<T, M, S>,
  branches: { Some: (val: T) => U; None: () => V },
): Resolve<
  Join<M, ModeOf<(S extends false ? never : U) | (S extends true ? never : V)>>,
  Awaited<(S extends false ? never : U) | (S extends true ? never : V)>
>
export function matchOpt<T, U>(
  o: ExperimentalOption<T>,
  branches: { Some: (val: T) => U; None: () => U },
): U
export function matchOpt(o: unknown, branches: unknown): unknown {
  // The overloads guarantee that these branches belong to this container.
  const container = o as { match(branches: unknown): unknown }
  return container.match(branches)
}

/**
 * Pattern match on a Result (alias for matchRes).
 *
 * @deprecated Use `result.match()` instance method or `match(result)` builder instead.
 */
export const matchResult = matchRes

/**
 * Pattern match on an Option (alias for matchOpt).
 *
 * @deprecated Use `option.match()` instance method or `match(option)` builder instead.
 */
export const matchOption = matchOpt

// =============================================================================
// Type Exports
// =============================================================================

export type {
  MatchBuilder,
  Pattern,
  SomePattern,
  NonePattern,
  OkPattern,
  ErrPattern,
  WildcardPattern,
  ExhaustiveError,
  SomePatternNoPredicate,
  SomePatternWithPredicate,
  OkPatternNoPredicate,
  OkPatternWithPredicate,
  ErrPatternNoPredicate,
  ErrPatternWithPredicate,
}
