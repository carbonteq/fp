import { Result } from "./result.js"
import { UNIT } from "./unit.js"
import { OptionGenerators } from "./generators.js"
import {
  STATE,
  chain,
  normalize,
  success,
  failure,
  first,
  type State,
  type Outcome,
} from "./outcome.js"
import { isPromiseLike } from "./utils.js"
import type {
  Mode,
  Resolve,
  ModeOf,
  Join,
  Branch,
  Modes,
  ModeOfContainer,
  Optional,
} from "./mode.js"

export class UnwrappedNone extends Error {
  readonly name = "UnwrapError"
  constructor() {
    super("Attempted to unwrap Option::None")
  }
}
const UNWRAPPED_NONE_ERR = new UnwrappedNone()
declare const PRESENCE: unique symbol
type Falsy = false | 0 | "" | null | undefined
type Effect<S extends boolean, N extends Mode> = S extends true
  ? N
  : S extends false
    ? "sync"
    : never
type OnSome<S extends boolean, N extends Mode> = boolean extends S
  ? Branch<"sync", N>
  : Effect<S, N>
type OnNone<S extends boolean, N extends Mode> = boolean extends S
  ? Branch<"sync", N>
  : S extends false
    ? N
    : "sync"
type CallbackMode<U> = Join<ModeOf<U>, ModeOfContainer<Awaited<U>>>
type SomeValue<S extends boolean, T> = S extends false ? never : T
type NoneValue<S extends boolean, T> = S extends true ? never : T
type AnyOption = Option<unknown, Mode>
type Values<T extends readonly AnyOption[]> = {
  [K in keyof T]: UnwrapOption<T[K]>
}
type AllMode<T extends readonly AnyOption[]> = number extends T["length"]
  ? Optional<ModeOfContainer<T[number]>>
  : T extends readonly [
        infer H extends AnyOption,
        ...infer R extends AnyOption[],
      ]
    ? Join<ModeOfContainer<H>, AllMode<R>>
    : "sync"
type AnyMode<T extends readonly AnyOption[]> = number extends T["length"]
  ? Optional<ModeOfContainer<T[number]>>
  : T extends readonly [
        infer H extends AnyOption,
        ...infer R extends AnyOption[],
      ]
    ? H extends Option<unknown, infer N, infer P>
      ? P extends true
        ? N
        : P extends false
          ? Join<N, AnyMode<R>>
          : Join<N, Branch<"sync", AnyMode<R>>>
      : never
    : "sync"
export type AsyncOption<T> = Option<T, "async">
export type MaybeAsyncOption<T> = Option<T, Mode>
export type UnitOption = Option<UNIT>
export type UnwrapOption<T> =
  T extends Option<infer R, Mode, boolean> ? R : never

/** An immutable optional outcome. Async transformations remain fluent Options. */
export class Option<
  out T,
  out M extends Mode = "sync",
  out S extends boolean = boolean,
> extends OptionGenerators<T, M> {
  declare readonly [PRESENCE]: S
  readonly [STATE]: State<T, undefined>
  readonly _tag: "Some" | "None" | "Pending"
  private constructor(state: State<T, undefined>) {
    super()
    this[STATE] = state
    this._tag = isPromiseLike(state) ? "Pending" : state.ok ? "Some" : "None"
  }
  /** @internal */
  static [STATE]<T, M extends Mode = "sync", S extends boolean = boolean>(
    state: State<T, undefined>,
  ): Option<T, M, S> {
    return new Option<T, M, S>(state)
  }
  static readonly None: Option<never, "sync", false> = new Option<
    never,
    "sync",
    false
  >(failure(undefined))
  static Some<T>(this: void, value: T): Option<Awaited<T>, ModeOf<T>, true> {
    return Option[STATE]<Awaited<T>, ModeOf<T>, true>(
      chain(value, success) as State<Awaited<T>, undefined>,
    )
  }
  static fromNullable<T>(value: T): Option<NonNullable<Awaited<T>>, ModeOf<T>> {
    return Option.Some(value).filter(
      (item): item is NonNullable<Awaited<T>> => item != null,
    )
  }
  static fromFalsy<T>(value: T | Falsy): Option<Awaited<T>, ModeOf<T | Falsy>> {
    return Option.Some(value).filter(Boolean) as Option<
      Awaited<T>,
      ModeOf<T | Falsy>
    >
  }
  static fromPredicate<T, U extends boolean | PromiseLike<boolean> = boolean>(
    value: T,
    predicate: (value: Awaited<T>) => U,
  ): Option<Awaited<T>, Join<ModeOf<T>, ModeOf<U>>> {
    return Option.Some(value).filter(predicate)
  }
  static fromPromise<T, M extends Mode, S extends boolean>(
    value: PromiseLike<Option<T, M, S>>,
  ): Option<T, "async", S> {
    return Option[STATE]<T, "async", S>(chain(value, (option) => option[STATE]))
  }
  static all<T extends AnyOption[]>(
    ...options: T
  ): Option<Values<T>, AllMode<T>> {
    const states = options.map((option) => option[STATE])
    const collect = (
      outcomes: readonly Outcome<unknown, undefined>[],
    ): Outcome<unknown[], undefined> => {
      const values: unknown[] = []
      for (const outcome of outcomes) {
        if (!outcome.ok) return outcome
        values.push(outcome.value)
      }
      return success(values)
    }
    const state = states.some(isPromiseLike)
      ? Promise.all(states).then(collect)
      : collect(states as Outcome<unknown, undefined>[])
    return Option[STATE]<Values<T>, AllMode<T>>(
      state as State<Values<T>, undefined>,
    )
  }
  static any<T extends AnyOption[]>(
    ...options: T
  ): Option<UnwrapOption<T[number]>, Modes<AnyMode<T>>> {
    return Option[STATE]<UnwrapOption<T[number]>, Modes<AnyMode<T>>>(
      chain(first(options.map((option) => option[STATE])), (outcome) =>
        outcome.ok ? outcome : failure(undefined),
      ) as State<UnwrapOption<T[number]>, undefined>,
    )
  }
  isSome(): this is Option<T, M, true> & { readonly _tag: "Some" } {
    return this._tag === "Some"
  }
  isNone(): this is Option<never, M, false> & { readonly _tag: "None" } {
    return this._tag === "None"
  }
  isPending(): boolean {
    return this._tag === "Pending"
  }
  isUnit(): this is Option<UNIT, M, true> {
    const state = this[STATE]
    return !isPromiseLike(state) && state.ok && state.value === UNIT
  }
  unwrap(): Resolve<M, T> {
    return chain(this[STATE], (outcome) => {
      if (!outcome.ok) throw UNWRAPPED_NONE_ERR
      return outcome.value
    }) as Resolve<M, T>
  }
  unwrapOr<U, P extends boolean = S>(
    this: Option<T, M, P>,
    defaultValue: U,
  ): Resolve<
    Join<M, OnNone<P, ModeOf<U>>>,
    SomeValue<P, T> | NoneValue<P, Awaited<U>>
  > {
    return chain(this[STATE], (outcome) =>
      normalize(outcome.ok ? outcome.value : defaultValue),
    ) as Resolve<
      Join<M, OnNone<P, ModeOf<U>>>,
      SomeValue<P, T> | NoneValue<P, Awaited<U>>
    >
  }
  unwrapOrElse<U, P extends boolean = S>(
    this: Option<T, M, P>,
    fn: () => U,
  ): Resolve<
    Join<M, OnNone<P, ModeOf<U>>>,
    SomeValue<P, T> | NoneValue<P, Awaited<U>>
  > {
    return chain(this[STATE], (outcome) =>
      normalize(outcome.ok ? outcome.value : fn()),
    ) as Resolve<
      Join<M, OnNone<P, ModeOf<U>>>,
      SomeValue<P, T> | NoneValue<P, Awaited<U>>
    >
  }
  safeUnwrap<P extends boolean = S>(
    this: Option<T, M, P>,
  ): Resolve<M, SomeValue<P, T> | NoneValue<P, null>> {
    return chain(this[STATE], (outcome) =>
      outcome.ok ? outcome.value : null,
    ) as Resolve<M, SomeValue<P, T> | NoneValue<P, null>>
  }
  match<U, V = U, P extends boolean = S>(
    this: Option<T, M, P>,
    cases: { Some: (value: T) => U; None: () => V },
  ): Resolve<
    Join<M, ModeOf<SomeValue<P, U> | NoneValue<P, V>>>,
    SomeValue<P, Awaited<U>> | NoneValue<P, Awaited<V>>
  > {
    return chain(this[STATE], (outcome) =>
      normalize(outcome.ok ? cases.Some(outcome.value) : cases.None()),
    ) as Resolve<
      Join<M, ModeOf<SomeValue<P, U> | NoneValue<P, V>>>,
      SomeValue<P, Awaited<U>> | NoneValue<P, Awaited<V>>
    >
  }
  map<U, P extends boolean = S>(
    this: Option<T, M, P>,
    mapper: (value: T) => U,
  ): Option<SomeValue<P, Awaited<U>>, Join<M, OnSome<P, ModeOf<U>>>, P>
  // Infer the whole function when a union has no single inferred return signature.
  map<F extends (value: T) => unknown, P extends boolean = S>(
    this: Option<T, M, P>,
    mapper: F,
  ): Option<
    SomeValue<P, Awaited<ReturnType<F>>>,
    Join<M, OnSome<P, ModeOf<ReturnType<F>>>>,
    P
  >
  map<U, P extends boolean = S>(
    this: Option<T, M, P>,
    mapper: (value: T) => U,
  ): Option<SomeValue<P, Awaited<U>>, Join<M, OnSome<P, ModeOf<U>>>, P> {
    return Option[STATE]<
      SomeValue<P, Awaited<U>>,
      Join<M, OnSome<P, ModeOf<U>>>,
      P
    >(
      chain(this[STATE], (outcome) =>
        outcome.ok ? chain(mapper(outcome.value), success) : outcome,
      ) as State<SomeValue<P, Awaited<U>>, undefined>,
    )
  }
  mapOr<U, V, P extends boolean = S>(
    this: Option<T, M, P>,
    defaultValue: U,
    mapper: (value: T) => V,
  ): Resolve<
    Join<
      M,
      Modes<P extends true ? ModeOf<V> : P extends false ? ModeOf<U> : never>
    >,
    SomeValue<P, Awaited<V>> | NoneValue<P, Awaited<U>>
  > {
    return this.match({
      Some: mapper,
      None: () => defaultValue,
    }) as unknown as Resolve<
      Join<
        M,
        Modes<P extends true ? ModeOf<V> : P extends false ? ModeOf<U> : never>
      >,
      SomeValue<P, Awaited<V>> | NoneValue<P, Awaited<U>>
    >
  }
  flatMap<U extends AnyOption | PromiseLike<AnyOption>, P extends boolean = S>(
    this: Option<T, M, P>,
    mapper: (value: T) => U,
  ): Option<
    SomeValue<P, UnwrapOption<Awaited<U>>>,
    Join<M, OnSome<P, CallbackMode<U>>>,
    P extends false ? false : boolean
  > {
    return Option[STATE]<
      SomeValue<P, UnwrapOption<Awaited<U>>>,
      Join<M, OnSome<P, CallbackMode<U>>>,
      P extends false ? false : boolean
    >(
      chain(this[STATE], (outcome) =>
        outcome.ok
          ? chain(mapper(outcome.value), (option) => option[STATE])
          : outcome,
      ) as State<SomeValue<P, UnwrapOption<Awaited<U>>>, undefined>,
    )
  }
  filter<U extends T, P extends boolean = S>(
    this: Option<T, M, P>,
    predicate: (value: T) => value is U,
  ): Option<SomeValue<P, U>, M, P extends false ? false : boolean>
  filter<U extends boolean | PromiseLike<boolean>, P extends boolean = S>(
    this: Option<T, M, P>,
    predicate: (value: T) => U,
  ): Option<
    SomeValue<P, T>,
    Join<M, OnSome<P, ModeOf<U>>>,
    P extends false ? false : boolean
  >
  filter<P extends boolean = S>(
    this: Option<T, M, P>,
    predicate: (value: T) => boolean | PromiseLike<boolean>,
  ): Option<T, Mode> {
    return Option[STATE]<T, Mode>(
      chain(this[STATE], (outcome) =>
        outcome.ok
          ? chain(predicate(outcome.value), (passed) =>
              passed ? outcome : failure(undefined),
            )
          : outcome,
      ),
    )
  }
  zip<U, P extends boolean = S>(
    this: Option<T, M, P>,
    fn: (value: T) => U,
  ): Option<SomeValue<P, [T, Awaited<U>]>, Join<M, OnSome<P, ModeOf<U>>>, P> {
    return this.map((value) =>
      chain(fn(value), (next) => [value, next] as [T, Awaited<U>]),
    ) as Option<SomeValue<P, [T, Awaited<U>]>, Join<M, OnSome<P, ModeOf<U>>>, P>
  }
  flatZip<U extends AnyOption | PromiseLike<AnyOption>, P extends boolean = S>(
    this: Option<T, M, P>,
    fn: (value: T) => U,
  ): Option<
    SomeValue<P, [T, UnwrapOption<Awaited<U>>]>,
    Join<M, OnSome<P, CallbackMode<U>>>,
    P extends false ? false : boolean
  > {
    return this.flatMap((value) =>
      Option[STATE]<[T, UnwrapOption<Awaited<U>>], Mode>(
        chain(fn(value), (option) =>
          chain(option[STATE], (outcome) =>
            outcome.ok
              ? success([value, outcome.value] as [T, UnwrapOption<Awaited<U>>])
              : outcome,
          ),
        ),
      ),
    ) as Option<
      SomeValue<P, [T, UnwrapOption<Awaited<U>>]>,
      Join<M, OnSome<P, CallbackMode<U>>>,
      P extends false ? false : boolean
    >
  }
  /** Runs the effect only for settled Some values; async effects are sequenced. */
  tap<U, P extends boolean = S>(
    this: Option<T, M, P>,
    fn: (value: T) => U,
  ): Option<T, Join<M, OnSome<P, ModeOf<U>>>, P> {
    const state = chain(this[STATE], (outcome) =>
      outcome.ok ? chain(fn(outcome.value), () => outcome) : outcome,
    )
    if (state === this[STATE])
      return this as unknown as Option<T, Join<M, OnSome<P, ModeOf<U>>>, P>
    return Option[STATE]<T, Join<M, OnSome<P, ModeOf<U>>>, P>(state)
  }
  toResult<E>(error: E): Result<T, E, M> {
    return Result[STATE]<T, E, M>(
      chain(this[STATE], (outcome) => (outcome.ok ? outcome : failure(error))),
    )
  }
  async toPromise<P extends boolean = S>(
    this: Option<T, M, P>,
  ): Promise<Option<T, "sync", P>> {
    return Option[STATE]<T, "sync", P>(await this[STATE])
  }
  innerMap<Out, P extends boolean = S>(
    this: Option<T, M, P>,
    mapper: [T] extends [never]
      ? (value: never) => Out
      : T extends unknown[]
        ? (value: T[number]) => Out
        : never,
  ): Option<Out[], M, P> {
    return this.map((values) => {
      if (!Array.isArray(values))
        throw new TypeError("innerMap can only be called on Option<Array<T>>")
      return values.map(mapper as (value: unknown) => Out)
    }) as unknown as Option<Out[], M, P>
  }
  toString(): string {
    const state = this[STATE]
    return isPromiseLike(state)
      ? "Option::Pending"
      : state.ok
        ? `Option::Some(${String(state.value)})`
        : "Option::None"
  }
}
