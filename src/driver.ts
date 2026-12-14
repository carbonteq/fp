import { type Outcome, type State, success } from "./outcome.js"
import { isPromiseLike } from "./utils.js"

/** A short circuit leaves the iterator suspended. Close it even if decoding throws. */
export function run<Y, T, E>(
  iterator: Generator<Y, T, unknown>,
  inspect: (effect: Y) => State<unknown, E>,
): Outcome<T, E> {
  let step = iterator.next()
  try {
    while (!step.done) {
      const outcome = inspect(step.value)
      if (isPromiseLike(outcome))
        throw new TypeError(
          "Pending computation: use asyncGen or Flow.asyncGen",
        )
      if (!outcome.ok) return outcome
      step = iterator.next(outcome.value)
    }
    return success(step.value)
  } finally {
    if (!step.done) iterator.return(undefined as T)
  }
}

export async function runAsync<Y, T, E>(
  iterator: AsyncGenerator<Y, T, unknown>,
  inspect: (effect: Y) => State<unknown, E>,
): Promise<Outcome<T, E>> {
  let step = await iterator.next()
  try {
    while (!step.done) {
      const outcome = await inspect(step.value)
      if (!outcome.ok) return outcome
      step = await iterator.next(outcome.value)
    }
    return success(step.value)
  } finally {
    if (!step.done) await iterator.return(undefined as T)
  }
}
