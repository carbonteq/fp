import type { MODE, Mode, ModeOf, Optional } from "./mode.js"
import type { Option } from "./option.js"
import type { Result } from "./result.js"

import { run, runAsync } from "./driver.js"
import { STATE, type State, type MaybePromise } from "./outcome.js"
import { isPromiseLike } from "./utils.js"
type Options = Pick<
  typeof Option,
  "Some" | "None" | "gen" | "fromPromise" | typeof STATE
>
type Results = Pick<typeof Result, "Ok" | "Err" | "gen" | typeof STATE>
type ErrorOf<Y> = Y extends Result<unknown, infer E, Mode> ? E : never
// A generator can exit before reaching a promise-valued return statement.
export type ReturnMode<T, E> = [E] extends [never]
  ? ModeOf<T>
  : Optional<ModeOf<T>>

function inspect<E>(effect: { readonly [STATE]: State<unknown, E> }) {
  return effect[STATE]
}

/** A driver resumes a yield only after inspecting a successful outcome. */
abstract class Yieldable<T, M extends Mode> {
  declare readonly [MODE]: M;

  *[Symbol.iterator](): Generator<this, T, unknown> {
    return (yield this) as T
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<this, Awaited<T>, unknown> {
    return (yield this) as Awaited<T>
  }
}

export abstract class OptionGenerators<T, M extends Mode> extends Yieldable<
  T,
  M
> {
  static gen<T>(
    this: Options,
    fn: () => Generator<Option<unknown>, T, unknown>,
  ): Option<Awaited<T>, Optional<ModeOf<T>>> {
    const result = run(fn(), inspect)
    return (result.ok ? this.Some(result.value) : this.None) as Option<
      Awaited<T>,
      Optional<ModeOf<T>>
    >
  }

  static genAdapter<T>(
    this: Options,
    fn: (
      adapt: <A>(input: Option<A>) => Option<A>,
    ) => Generator<Option<unknown>, T, unknown>,
  ): Option<Awaited<T>, Optional<ModeOf<T>>> {
    return this.gen<T>(() => fn((value) => value))
  }

  static async asyncGen<T>(
    this: Options,
    fn: () => AsyncGenerator<Option<unknown, Mode>, T, unknown>,
  ): Promise<Option<T>> {
    const result = await runAsync(fn(), inspect)
    return result.ok ? this[STATE]<T>(result) : this.None
  }

  static async asyncGenAdapter<T>(
    this: Options,
    fn: (
      adapt: <A, N extends Mode, S extends boolean>(
        input: MaybePromise<Option<A, N, S>>,
      ) => Option<A, Mode, S>,
    ) => AsyncGenerator<Option<unknown, Mode>, T, unknown>,
  ): Promise<Option<T>> {
    const result = await runAsync(
      fn((input) => (isPromiseLike(input) ? this.fromPromise(input) : input)),
      inspect,
    )
    return result.ok ? this[STATE]<T>(result) : this.None
  }
}

export abstract class ResultGenerators<T, _E, M extends Mode> extends Yieldable<
  T,
  M
> {
  static gen<Y extends Result<unknown, unknown>, T>(
    this: Results,
    fn: () => Generator<Y, T, unknown>,
  ): Result<Awaited<T>, ErrorOf<Y>, ReturnMode<T, ErrorOf<Y>>> {
    const result = run(fn(), inspect)
    return (
      result.ok ? this.Ok(result.value) : this.Err(result.error)
    ) as Result<Awaited<T>, ErrorOf<Y>, ReturnMode<T, ErrorOf<Y>>>
  }

  static genAdapter<Y extends Result<unknown, unknown>, T>(
    this: Results,
    fn: (
      adapt: <A, F>(input: Result<A, F>) => Result<A, F>,
    ) => Generator<Y, T, unknown>,
  ): Result<Awaited<T>, ErrorOf<Y>, ReturnMode<T, ErrorOf<Y>>> {
    return this.gen<Y, T>(() => fn((value) => value))
  }

  static async asyncGen<Y extends Result<unknown, unknown, Mode>, T>(
    this: Results,
    fn: () => AsyncGenerator<Y, T, unknown>,
  ): Promise<Result<T, ErrorOf<Y>>> {
    return this[STATE]<T, ErrorOf<Y>>(
      (await runAsync(fn(), inspect)) as State<T, ErrorOf<Y>>,
    )
  }

  static async asyncGenAdapter<Y extends Result<unknown, unknown, Mode>, T>(
    this: Results,
    fn: (
      adapt: <A, F, N extends Mode>(
        input: MaybePromise<Result<A, F, N>>,
      ) => Result<A, F, Mode>,
    ) => AsyncGenerator<Y, T, unknown>,
  ): Promise<Result<T, ErrorOf<Y>>> {
    const result = await runAsync(
      fn(<A, F, N extends Mode>(input: MaybePromise<Result<A, F, N>>) =>
        isPromiseLike(input)
          ? this[STATE]<A, F, "async">(input.then((result) => result[STATE]))
          : input,
      ),
      inspect,
    )
    return this[STATE]<T, ErrorOf<Y>>(result as State<T, ErrorOf<Y>>)
  }
}
