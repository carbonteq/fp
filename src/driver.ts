import { type Outcome, type State, success } from "./outcome.js"
import { isPromiseLike } from "./utils.js"

function settled<E>(outcome: State<unknown, E>) {
  if (isPromiseLike(outcome))
    throw new TypeError("Pending computation: use asyncGen or Flow.asyncGen")
  return outcome
}

/** A return can yield from finally. Drive those effects without replacing the original failure. */
export function run<Y, T, E>(
  iterator: Generator<Y, T, unknown>,
  inspect: (effect: Y) => State<unknown, E>,
): Outcome<T, E> {
  let step = iterator.next()
  try {
    while (!step.done) {
      const outcome = settled(inspect(step.value))
      if (!outcome.ok) return outcome
      step = iterator.next(outcome.value)
    }
    return success(step.value)
  } finally {
    if (!step.done) {
      step = iterator.return(undefined as T)
      while (!step.done) {
        const cleanup = settled(inspect(step.value))
        step = cleanup.ok
          ? iterator.next(cleanup.value)
          : iterator.return(undefined as T)
      }
    }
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
    if (!step.done) {
      step = await iterator.return(undefined as T)
      while (!step.done) {
        const cleanup = await inspect(step.value)
        step = cleanup.ok
          ? await iterator.next(cleanup.value)
          : await iterator.return(undefined as T)
      }
    }
  }
}
