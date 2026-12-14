import { isPromiseLike } from "./utils.js"

/** Internal bridge for conversions and combinators. Never expose a raw async payload. */
export const STATE: unique symbol = Symbol("state")

export type MaybePromise<T> = T | Promise<T>
export type Outcome<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E }
export type State<T, E> = MaybePromise<Outcome<T, E>>

export function success<T>(value: T): Outcome<T, never> {
  return { ok: true, value }
}

export function failure<E>(error: E): Outcome<never, E> {
  return { ok: false, error }
}

/** Sync terminals preserve plain values but never expose a foreign thenable as a Promise. */
export function normalize<T>(value: T): MaybePromise<Awaited<T>> {
  return isPromiseLike(value) ? Promise.resolve(value) : (value as Awaited<T>)
}

/** Keep synchronous chains synchronous. Native promise chaining carries thrown exceptions. */
export function chain<A, B>(
  value: A | PromiseLike<A>,
  fn: (value: A) => MaybePromise<B>,
): MaybePromise<B> {
  return isPromiseLike<A>(value) ? Promise.resolve(value).then(fn) : fn(value)
}

/** Select by input order. Observe all started work, but never wait past a winner. */
export function first<T, E>(states: readonly State<T, E>[]): State<T, E[]> {
  const errors: E[] = []
  for (let i = 0; i < states.length; i++) {
    const state = states[i]
    if (isPromiseLike(state) || state.ok) {
      // A later rejection must not become unhandled while an earlier candidate is
      // pending, or after it wins. Await the original promise if we reach it.
      for (let j = i + 1; j < states.length; j++) {
        const later = states[j]
        if (isPromiseLike(later)) later.catch(() => undefined)
      }
      if (!isPromiseLike(state)) return state
      return firstPending(states, i, errors)
    }
    errors.push(state.error)
  }
  return failure(errors)
}

async function firstPending<T, E>(
  states: readonly State<T, E>[],
  start: number,
  errors: E[],
): Promise<Outcome<T, E[]>> {
  for (let i = start; i < states.length; i++) {
    const outcome = await states[i]
    if (outcome.ok) return outcome
    errors.push(outcome.error)
  }
  return failure(errors)
}
