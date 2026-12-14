import { type Outcome, type State, success } from "./outcome.js"
import { closeAsyncGenerator, closeGenerator, isPromiseLike } from "./utils.js"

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
      closeGenerator(iterator, (effect) => {
        const outcome = settled(inspect(effect as Y))
        return outcome.ok ? outcome.value : undefined
      })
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
      await closeAsyncGenerator(iterator, async (effect) => {
        const outcome = await inspect(effect as Y)
        return outcome.ok ? outcome.value : undefined
      })
    }
  }
}
