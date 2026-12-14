import { STATE, failure, success, type Outcome, type State } from "./outcome.js"
import { isCapturedTrace, isPromiseLike } from "./utils.js"

export abstract class YieldError extends Error {
  *[Symbol.iterator](): Generator<this, never, unknown> {
    return (yield this) as never
  }
}

/** An adapter may receive a rejected promise; the driver's error union then includes unknown. */
export class AsyncStep<T, E> {
  declare readonly error: E
  constructor(readonly input: unknown) {}
  async *[Symbol.asyncIterator](): AsyncGenerator<this, Awaited<T>, unknown> {
    return (yield this) as Awaited<T>
  }
}

type Effect = {
  readonly [STATE]?: State<unknown, unknown>
  isNone?: () => boolean
  isErr?: () => boolean
  unwrap(): unknown
  unwrapErr?(): unknown
}

/** Decode either container family without mutating yielded errors or their stacks. */
export function decoder(name: string, NoneError: new () => Error) {
  function inspect(input: unknown, async: boolean): State<unknown, unknown> {
    const value = isCapturedTrace(input) ? input.value : input
    if (value instanceof YieldError) return failure(value)
    if (typeof value === "object" && value !== null && "unwrap" in value) {
      const effect = value as Effect
      const state = effect[STATE]
      if (state) {
        if (!effect.isNone) return state
        const convert = (outcome: Outcome<unknown, unknown>) =>
          outcome.ok ? outcome : failure(new NoneError())
        return isPromiseLike(state) ? state.then(convert) : convert(state)
      }
      if (effect.isNone)
        return effect.isNone()
          ? failure(new NoneError())
          : success(effect.unwrap())
      if (effect.isErr && effect.unwrapErr)
        return effect.isErr()
          ? failure(effect.unwrapErr())
          : success(effect.unwrap())
    }
    throw new TypeError(
      `${name}.${async ? "asyncGen" : "gen"} yielded unknown type`,
    )
  }

  return {
    sync: (input: unknown) => inspect(input, false),
    async: async (input: unknown) => {
      if (input instanceof AsyncStep) {
        try {
          input = await input.input
        } catch (error) {
          return failure(error)
        }
      }
      const outcome = await inspect(input, true)
      return outcome.ok && isPromiseLike(outcome.value)
        ? success(await outcome.value)
        : outcome
    },
  }
}
