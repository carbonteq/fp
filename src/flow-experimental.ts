import { run, runAsync } from "./driver.js"
import { AsyncStep, decoder, YieldError } from "./flow-runtime.js"
import {
  type ExperimentalOption as Option,
  UnwrappedNone,
} from "./option-experimental.js"
import { ExperimentalResult as Result } from "./result-experimental.js"
import type { Outcome } from "./outcome.js"

/** A domain error yieldable in ExperimentalFlow. */
export class ExperimentalFlowError extends YieldError {}

type Effect = Option<unknown> | Result<unknown, unknown> | ExperimentalFlowError
type ErrorOf<Y> =
  Y extends Option<unknown>
    ? UnwrappedNone
    : Y extends Result<infer _T, infer E>
      ? E
      : Y
const inspect = decoder("ExperimentalFlow", UnwrappedNone)
const adapt = Object.assign(<A extends Effect>(effect: A) => effect, {
  fail: <E extends Error>(error: E) => Result.Err(error),
})

interface AsyncAdapter {
  <A>(input: Option<A>): AsyncStep<A, UnwrappedNone>
  <A, E>(input: Result<A, E>): AsyncStep<A, E>
  <A, E>(
    input: Option<A> | Result<A, E> | Promise<Option<A> | Result<A, E>>,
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

function finish<T, E>(outcome: Outcome<T, unknown>): Result<T, E> {
  return outcome.ok ? Result.Ok(outcome.value) : Result.Err(outcome.error as E)
}

/** Compose experimental Options, Results and domain errors. */
export class ExperimentalFlow {
  static gen<Y extends Effect, T>(
    fn: () => Generator<Y, T, unknown>,
  ): Result<T, ErrorOf<Y>> {
    return finish(run(fn(), inspect.sync))
  }

  static genAdapter<Y extends Effect, T>(
    fn: (adapter: typeof adapt) => Generator<Y, T, unknown>,
  ): Result<T, ErrorOf<Y>> {
    return finish(run(fn(adapt), inspect.sync))
  }

  static async asyncGen<Y extends Effect, T>(
    fn: () => AsyncGenerator<Y, T, unknown>,
  ): Promise<Result<T, ErrorOf<Y>>> {
    return finish(await runAsync(fn(), inspect.async))
  }

  static async asyncGenAdapter<Y extends AsyncStep<unknown, unknown>, T>(
    fn: (adapter: AsyncAdapter) => AsyncGenerator<Y, T, unknown>,
  ): Promise<Result<T, Y["error"]>> {
    return finish(await runAsync(fn(adaptAsync), inspect.async))
  }
}
