import { UnwrappedErrWithOk, UnwrappedOkWithErr } from "./errors.js"
import { ResultGenerators } from "./generators.js"
import { Option } from "./option.js"
import {
  STATE,
  chain,
  normalize,
  success,
  failure,
  first,
  type State,
  type Outcome,
  type MaybePromise,
} from "./outcome.js"
import {
  type Mode,
  type Mapper,
  type Mapped,
  type Resolve,
  type ModeOf,
  type Join,
  type Branch,
  type Modes,
  type ModeOfContainer,
} from "./mode.js"
import type { MODE } from "./mode.js"
import { UNIT } from "./unit.js"
import { isPromiseLike } from "./utils.js"

export type AsyncResult<T, E = never> = Result<T, E, "async">
export type MaybeAsyncResult<T, E = never> = Result<T, E, Mode>
export type UnitResult<E = never> = Result<UNIT, E>
type ResultLike = Pick<
  MaybeAsyncResult<unknown, unknown>,
  typeof STATE | typeof MODE | "_tag"
>
export type UnwrapResult<R extends ResultLike> = R extends {
  readonly [STATE]: State<infer T, infer E>
}
  ? { ok: T; err: E }
  : never
type Value<R> = R extends ResultLike ? UnwrapResult<R>["ok"] : never
type ErrorOf<R> = R extends ResultLike ? UnwrapResult<R>["err"] : never
type Values<R extends readonly ResultLike[]> = { [K in keyof R]: Value<R[K]> }
type InputMode<R> = Join<ModeOf<R>, ModeOfContainer<Awaited<R>>>
type OnOk<T, E, N extends Mode> = [T] extends [never]
  ? "sync"
  : [E] extends [never]
    ? N
    : Branch<"sync", N>
type OnErr<T, E, N extends Mode> = [E] extends [never]
  ? "sync"
  : [T] extends [never]
    ? N
    : Branch<"sync", N>
type OkMode<T, E, M extends Mode, N extends Mode> = Join<M, OnOk<T, E, N>>
type ErrMode<T, E, M extends Mode, N extends Mode> = Join<M, OnErr<T, E, N>>
type Both<T, E, A extends Mode, B extends Mode> = [T] extends [never]
  ? B
  : [E] extends [never]
    ? A
    : Branch<A, B>
type Aggregate<R extends readonly ResultLike[]> = number extends R["length"]
  ? Branch<"sync", Modes<ModeOfContainer<R[number]>>>
  : R extends readonly [
        infer H extends ResultLike,
        ...infer Tail extends ResultLike[],
      ]
    ? Join<ModeOfContainer<H>, Aggregate<Tail>>
    : "sync"
type ValidationMode<R extends readonly unknown[]> = number extends R["length"]
  ? Branch<"sync", Modes<InputMode<R[number]>>>
  : R extends readonly [infer H, ...infer Tail]
    ? Join<InputMode<H>, ValidationMode<Tail>>
    : "sync"
type AnyMode<R extends readonly ResultLike[]> = number extends R["length"]
  ? Branch<"sync", Modes<ModeOfContainer<R[number]>>>
  : R extends readonly [
        infer H extends ResultLike,
        ...infer Tail extends ResultLike[],
      ]
    ? ModeOfContainer<H> extends "sync"
      ? [Value<H>] extends [never]
        ? AnyMode<Tail>
        : [ErrorOf<H>] extends [never]
          ? "sync"
          : Branch<"sync", AnyMode<Tail>>
      : ModeOfContainer<H>
    : "sync"
export type CombineResults<R extends ResultLike[]> = Result<
  Values<R>,
  ErrorOf<R[number]>,
  Aggregate<R>
>

/** A fluent success or failure with a resolved payload and a separate execution mode. */
export class Result<
  T,
  E = never,
  M extends Mode = "sync",
> extends ResultGenerators<T, E, M> {
  readonly [STATE]: State<T, E>
  readonly _tag: "Ok" | "Err" | "Pending"
  private constructor(state: State<T, E>) {
    super()
    this[STATE] = state
    this._tag = isPromiseLike(state) ? "Pending" : state.ok ? "Ok" : "Err"
  }
  static [STATE]<T, E, M extends Mode = "sync">(
    state: State<T, E>,
  ): Result<T, E, M> {
    return new Result<T, E, M>(state)
  }
  static readonly UNIT_RESULT: UnitResult = Result[STATE](success(UNIT))
  static Ok<T, E = never>(
    this: void,
    value: T,
  ): Result<Awaited<T>, E, ModeOf<T>> {
    return Result[STATE](chain(value, success) as State<Awaited<T>, E>)
  }
  static Err<E, T = never>(this: void, error: E): Result<T, E> {
    return Result[STATE](failure(error))
  }
  isOk(): this is Result<T, never, M> {
    return this._tag === "Ok"
  }
  isErr(): this is Result<never, E, M> {
    return this._tag === "Err"
  }
  isPending(): boolean {
    return this._tag === "Pending"
  }
  isUnit(): this is Result<T & UNIT, never, M> {
    const state = this[STATE]
    return !isPromiseLike(state) && state.ok && state.value === UNIT
  }
  toString(): string {
    const state = this[STATE]
    return isPromiseLike(state)
      ? "Result::Pending"
      : state.ok
        ? `Result::Ok<${String(state.value)}>`
        : `Result::Err<${String(state.error)}>`
  }
  unwrap(): Resolve<M, T> {
    return chain(this[STATE], (state) => {
      if (state.ok) return state.value
      if (state.error instanceof Error) throw state.error
      throw new UnwrappedOkWithErr(`Result::Err<${String(state.error)}>`)
    }) as Resolve<M, T>
  }
  unwrapErr(): Resolve<M, E> {
    return chain(this[STATE], (state) => {
      if (!state.ok) return state.error
      throw new UnwrappedErrWithOk(`Result::Ok<${String(state.value)}>`)
    }) as Resolve<M, E>
  }
  unwrapOr<U>(value: U): Resolve<ErrMode<T, E, M, ModeOf<U>>, T | Awaited<U>> {
    return chain(this[STATE], (state) =>
      state.ok ? state.value : normalize(value),
    ) as Resolve<ErrMode<T, E, M, ModeOf<U>>, T | Awaited<U>>
  }
  unwrapOrElse<U>(
    fn: (error: E) => U,
  ): Resolve<ErrMode<T, E, M, ModeOf<U>>, T | Awaited<U>> {
    return chain(this[STATE], (state) =>
      state.ok ? state.value : normalize(fn(state.error)),
    ) as Resolve<ErrMode<T, E, M, ModeOf<U>>, T | Awaited<U>>
  }
  safeUnwrap(): Resolve<M, T | null> {
    return chain(this[STATE], (state) =>
      state.ok ? state.value : null,
    ) as Resolve<M, T | null>
  }
  match<U, V = U>(cases: {
    Ok: (value: T) => U
    Err: (error: E) => V
  }): Resolve<Join<M, Both<T, E, ModeOf<U>, ModeOf<V>>>, Awaited<U | V>> {
    return chain(this[STATE], (state) =>
      normalize(state.ok ? cases.Ok(state.value) : cases.Err(state.error)),
    ) as Resolve<Join<M, Both<T, E, ModeOf<U>, ModeOf<V>>>, Awaited<U | V>>
  }
  map<U, F = unknown>(
    fn: Mapper<T, U, F>,
  ): Result<
    [T] extends [never] ? never : Awaited<Mapped<U, F>>,
    E,
    OkMode<T, E, M, ModeOf<Mapped<U, F>>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok ? chain(fn(state.value), success) : state,
      ),
    ) as Result<
      [T] extends [never] ? never : Awaited<Mapped<U, F>>,
      E,
      OkMode<T, E, M, ModeOf<Mapped<U, F>>>
    >
  }
  mapErr<U>(
    fn: (error: E) => U,
  ): Result<
    T,
    [E] extends [never] ? never : Awaited<U>,
    ErrMode<T, E, M, ModeOf<U>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok ? state : chain(fn(state.error), failure),
      ),
    ) as Result<
      T,
      [E] extends [never] ? never : Awaited<U>,
      ErrMode<T, E, M, ModeOf<U>>
    >
  }
  mapBoth<U, F>(
    ok: (value: T) => U,
    err: (error: E) => F,
  ): Result<
    [T] extends [never] ? never : Awaited<U>,
    [E] extends [never] ? never : Awaited<F>,
    Join<M, Both<T, E, ModeOf<U>, ModeOf<F>>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok
          ? chain(ok(state.value), success)
          : chain(err(state.error), failure),
      ),
    ) as Result<
      [T] extends [never] ? never : Awaited<U>,
      [E] extends [never] ? never : Awaited<F>,
      Join<M, Both<T, E, ModeOf<U>, ModeOf<F>>>
    >
  }
  flatMap<R extends MaybePromise<ResultLike>>(
    fn: (value: T) => R,
  ): Result<
    [T] extends [never] ? never : Value<Awaited<R>>,
    E | ([T] extends [never] ? never : ErrorOf<Awaited<R>>),
    OkMode<T, E, M, InputMode<R>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok ? chain(fn(state.value), (result) => result[STATE]) : state,
      ),
    ) as Result<
      [T] extends [never] ? never : Value<Awaited<R>>,
      E | ([T] extends [never] ? never : ErrorOf<Awaited<R>>),
      OkMode<T, E, M, InputMode<R>>
    >
  }
  zip<U>(
    fn: (value: T) => U,
  ): Result<
    [T] extends [never] ? never : [T, Awaited<U>],
    E,
    OkMode<T, E, M, ModeOf<U>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok
          ? chain(fn(state.value), (value) =>
              success([state.value, value] as [T, Awaited<U>]),
            )
          : state,
      ),
    ) as Result<
      [T] extends [never] ? never : [T, Awaited<U>],
      E,
      OkMode<T, E, M, ModeOf<U>>
    >
  }
  flatZip<R extends MaybePromise<ResultLike>>(
    fn: (value: T) => R,
  ): Result<
    [T] extends [never] ? never : [T, Value<Awaited<R>>],
    E | ErrorOf<Awaited<R>>,
    OkMode<T, E, M, InputMode<R>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok
          ? chain(fn(state.value), (result) =>
              chain(result[STATE], (next) =>
                next.ok ? success([state.value, next.value]) : next,
              ),
            )
          : state,
      ),
    ) as Result<
      [T] extends [never] ? never : [T, Value<Awaited<R>>],
      E | ErrorOf<Awaited<R>>,
      OkMode<T, E, M, InputMode<R>>
    >
  }
  zipErr<R extends MaybePromise<ResultLike>>(
    fn: (value: T) => R,
  ): Result<T, E | ErrorOf<Awaited<R>>, OkMode<T, E, M, InputMode<R>>> {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok
          ? chain(fn(state.value), (result) =>
              chain(result[STATE], (next) => (next.ok ? state : next)),
            )
          : state,
      ),
    ) as Result<T, E | ErrorOf<Awaited<R>>, OkMode<T, E, M, InputMode<R>>>
  }
  filter<S extends T, F>(
    predicate: (value: T) => value is S,
    error: F | ((value: T) => F),
  ): Result<S, E | F, M>
  filter<U extends MaybePromise<boolean>, F>(
    predicate: (value: T) => U,
    error: F | ((value: T) => F),
  ): Result<T, E | F, OkMode<T, E, M, ModeOf<U>>>
  filter<F>(
    predicate: (value: T) => MaybePromise<boolean>,
    error: F | ((value: T) => F),
  ): Result<T, E | F, Mode> {
    return Result[STATE]<T, E | F, Mode>(
      chain(this[STATE], (state) =>
        state.ok
          ? chain(predicate(state.value), (pass) =>
              pass
                ? state
                : failure(
                    typeof error === "function"
                      ? (error as (value: T) => F)(state.value)
                      : error,
                  ),
            )
          : state,
      ),
    )
  }
  validate<R extends readonly MaybePromise<ResultLike>[]>(validators: {
    [K in keyof R]: (value: T) => R[K]
  }): Result<
    T,
    E | ErrorOf<Awaited<R[number]>>[],
    OkMode<T, E, M, ValidationMode<R>>
  > {
    return Result[STATE]<unknown, unknown, Mode>(
      chain(this[STATE], (state) => {
        if (!state.ok) return state
        const started: State<unknown, unknown>[] = []
        try {
          for (const validate of validators) {
            started.push(
              chain(validate(state.value), (result) => result[STATE]),
            )
          }
        } catch (error) {
          // A synchronous throw prevents collect from observing earlier rejections.
          for (const pending of started) {
            if (isPromiseLike(pending)) pending.catch(() => undefined)
          }
          throw error
        }
        return chain(collect(started), (combined) =>
          combined.ok ? state : combined,
        )
      }),
    ) as Result<
      T,
      E | ErrorOf<Awaited<R[number]>>[],
      OkMode<T, E, M, ValidationMode<R>>
    >
  }
  static all<R extends ResultLike[]>(
    ...results: R
  ): Result<Values<R>, ErrorOf<R[number]>[], Aggregate<R>> {
    return Result[STATE](
      collect(results.map((result) => result[STATE])),
    ) as Result<Values<R>, ErrorOf<R[number]>[], Aggregate<R>>
  }
  static any<R extends ResultLike[]>(
    ...results: R
  ): Result<Value<R[number]>, ErrorOf<R[number]>[], AnyMode<R>> {
    return Result[STATE](
      first(results.map((result) => result[STATE])),
    ) as Result<Value<R[number]>, ErrorOf<R[number]>[], AnyMode<R>>
  }
  tap<U>(fn: (value: T) => U): Result<T, E, OkMode<T, E, M, ModeOf<U>>> {
    const state = chain(this[STATE], (state) =>
      state.ok ? chain(fn(state.value), () => state) : state,
    )
    return (state === this[STATE] ? this : Result[STATE](state)) as Result<
      T,
      E,
      OkMode<T, E, M, ModeOf<U>>
    >
  }
  tapErr<U>(fn: (error: E) => U): Result<T, E, ErrMode<T, E, M, ModeOf<U>>> {
    const state = chain(this[STATE], (state) =>
      state.ok ? state : chain(fn(state.error), () => state),
    )
    return (state === this[STATE] ? this : Result[STATE](state)) as Result<
      T,
      E,
      ErrMode<T, E, M, ModeOf<U>>
    >
  }
  flip(): Result<Awaited<E>, T, ErrMode<T, E, M, ModeOf<E>>> {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok ? failure(state.value) : chain(state.error, success),
      ),
    ) as Result<Awaited<E>, T, ErrMode<T, E, M, ModeOf<E>>>
  }
  toOption(): Option<T, M> {
    return Option[STATE]<T, M>(
      chain(this[STATE], (state) => (state.ok ? state : failure(undefined))),
    )
  }
  async toPromise(): Promise<Result<T, E>> {
    return Result[STATE](await this[STATE])
  }
  innerMap<In, Out>(
    this: Result<In[], E, M>,
    mapper: (value: NoInfer<In>) => Out,
  ): Result<Out[], E, M>
  innerMap(mapper: (value: unknown) => unknown): Result<unknown, E, M> {
    return this.map((value) => {
      if (!Array.isArray(value))
        throw new Error("Can only be called for Result<Array<T>, E>")
      return value.map(mapper)
    }) as Result<unknown, E, M>
  }
  orElse<R extends MaybePromise<ResultLike>>(
    fn: (error: E) => R,
  ): Result<
    T | ([E] extends [never] ? never : Value<Awaited<R>>),
    [E] extends [never] ? never : ErrorOf<Awaited<R>>,
    ErrMode<T, E, M, InputMode<R>>
  > {
    return Result[STATE](
      chain(this[STATE], (state) =>
        state.ok ? state : chain(fn(state.error), (result) => result[STATE]),
      ),
    ) as Result<
      T | ([E] extends [never] ? never : Value<Awaited<R>>),
      [E] extends [never] ? never : ErrorOf<Awaited<R>>,
      ErrMode<T, E, M, InputMode<R>>
    >
  }
  static fromNullable<T, E>(
    this: void,
    value: T,
    error: E,
  ): Result<NonNullable<Awaited<T>>, E, ModeOf<T>> {
    return Result[STATE](
      chain(value, (value) =>
        value == null ? failure(error) : success(value),
      ),
    ) as Result<NonNullable<Awaited<T>>, E, ModeOf<T>>
  }
  static fromPredicate<T, E, U extends MaybePromise<boolean> = boolean>(
    this: void,
    value: T,
    predicate: (value: Awaited<T>) => U,
    error: E,
  ): Result<Awaited<T>, E, Join<ModeOf<T>, ModeOf<U>>> {
    return Result.Ok(value).filter(predicate, () => error) as Result<
      Awaited<T>,
      E,
      Join<ModeOf<T>, ModeOf<U>>
    >
  }
  static fromPromise<R extends ResultLike>(
    this: void,
    promise: PromiseLike<R>,
  ): Result<Value<R>, ErrorOf<R>, "async"> {
    return Result[STATE](
      Promise.resolve(promise).then((result) => result[STATE]),
    ) as Result<Value<R>, ErrorOf<R>, "async">
  }
  static tryCatch<T>(
    this: void,
    fn: () => T,
  ): Result<Awaited<T>, unknown, Branch<"sync", ModeOf<T>>>
  static tryCatch<T, E>(
    this: void,
    fn: () => T,
    errorMapper: (error: unknown) => E,
  ): Result<Awaited<T>, E, Branch<"sync", ModeOf<T>>>
  static tryCatch<T, E>(
    this: void,
    fn: () => T,
    errorMapper?: (error: unknown) => E,
  ): Result<Awaited<T>, unknown, Mode> {
    const onError = (error: unknown) =>
      failure(errorMapper ? errorMapper(error) : error)
    try {
      const value = fn()
      return Result[STATE](
        isPromiseLike(value)
          ? Promise.resolve(value).then(success, onError)
          : success(value),
      ) as Result<Awaited<T>, unknown, Mode>
    } catch (error) {
      return Result[STATE](onError(error))
    }
  }
  static tryAsyncCatch<T>(
    this: void,
    fn: () => PromiseLike<T>,
  ): Result<Awaited<T>, unknown, "async">
  static tryAsyncCatch<T, E>(
    this: void,
    fn: () => PromiseLike<T>,
    errorMapper: (error: unknown) => E,
  ): Result<Awaited<T>, E, "async">
  static tryAsyncCatch<T, E>(
    this: void,
    fn: () => PromiseLike<T>,
    errorMapper?: (error: unknown) => E,
  ): Result<Awaited<T>, unknown, "async"> {
    return Result[STATE](
      Promise.resolve()
        .then(fn)
        .then(success, (error) =>
          failure(errorMapper ? errorMapper(error) : error),
        ),
    ) as Result<Awaited<T>, unknown, "async">
  }
}

function collect<T, E>(states: readonly State<T, E>[]): State<T[], E[]> {
  const finish = (outcomes: readonly Outcome<T, E>[]): Outcome<T[], E[]> => {
    const values: T[] = []
    const errors: E[] = []
    for (const outcome of outcomes) {
      if (outcome.ok) values.push(outcome.value)
      else errors.push(outcome.error)
    }
    return errors.length ? failure(errors) : success(values)
  }
  return states.some(isPromiseLike)
    ? Promise.all(states).then(finish)
    : finish(states as readonly Outcome<T, E>[])
}
