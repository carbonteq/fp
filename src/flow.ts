import { run, runAsync } from "./driver.js"
import { AsyncStep, decoder, YieldError } from "./flow-runtime.js"
import { type Option, UnwrappedNone } from "./option.js"
import { Result } from "./result.js"
import type { Outcome } from "./outcome.js"
import type { Mode } from "./mode.js"
import type { ReturnMode } from "./generators.js"
import { STATE } from "./outcome.js"

/** A domain error that can be yielded directly with `yield*`. */
export class FlowError extends YieldError {}

type Effect<M extends Mode = "sync"> =
  | Option<unknown, M>
  | Result<unknown, unknown, M>
  | FlowError
type ErrorOf<Y> =
  Y extends Option<unknown, Mode>
    ? UnwrappedNone
    : Y extends Result<infer _T, infer E, Mode>
      ? E
      : Y
const inspect = decoder("Flow", UnwrappedNone)
const adapt = Object.assign(<A extends Effect>(effect: A) => effect, {
  fail: <E extends Error>(error: E) => Result.Err(error),
})

interface AsyncAdapter {
  <A>(input: Option<A, Mode>): AsyncStep<A, UnwrappedNone>
  <A, E>(input: Result<A, E, Mode>): AsyncStep<A, E>
  <A, E>(
    input:
      | Option<A, Mode>
      | Result<A, E, Mode>
      | Promise<Option<A, Mode> | Result<A, E, Mode>>,
  ): AsyncStep<A, unknown>
  fail<E extends Error>(error: E): AsyncStep<never, E>
}
const adaptAsync: AsyncAdapter = Object.assign(
  <A, E>(input: unknown) => new AsyncStep<A, E>(input),
  {
    fail: <E extends Error>(error: E) =>
      new AsyncStep<never, E>(Result.Err(error)),
  },
)

function finish<T, E>(
  outcome: Outcome<T, unknown>,
): Result<Awaited<T>, E, ReturnMode<T, E>> {
  return (
    outcome.ok ? Result.Ok(outcome.value) : Result.Err(outcome.error)
  ) as Result<Awaited<T>, E, ReturnMode<T, E>>
}

/** Compose stable Options, Results and domain errors without nested branching. */
export class Flow {
  static gen<Y extends Effect, T>(
    fn: () => Generator<Y, T, unknown>,
  ): Result<Awaited<T>, ErrorOf<Y>, ReturnMode<T, ErrorOf<Y>>> {
    return finish(run(fn(), inspect.sync))
  }

  static genAdapter<Y extends Effect, T>(
    fn: (adapter: typeof adapt) => Generator<Y, T, unknown>,
  ): Result<Awaited<T>, ErrorOf<Y>, ReturnMode<T, ErrorOf<Y>>> {
    return finish(run(fn(adapt), inspect.sync))
  }

  static async asyncGen<Y extends Effect<Mode>, T>(
    fn: () => AsyncGenerator<Y, T, unknown>,
  ): Promise<Result<T, ErrorOf<Y>>> {
    return Result[STATE]<T, ErrorOf<Y>>(
      (await runAsync(fn(), inspect.async)) as Outcome<T, ErrorOf<Y>>,
    )
  }

  static async asyncGenAdapter<Y extends AsyncStep<unknown, unknown>, T>(
    fn: (adapter: AsyncAdapter) => AsyncGenerator<Y, T, unknown>,
  ): Promise<Result<T, Y["error"]>> {
    return Result[STATE]<T, Y["error"]>(
      (await runAsync(fn(adaptAsync), inspect.async)) as Outcome<T, Y["error"]>,
    )
  }
}
