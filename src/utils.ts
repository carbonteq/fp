/** Type guard that checks whether a value is Promise-like (`thenable`). */
export function isPromiseLike<T = unknown>(
  value: unknown,
): value is PromiseLike<T> {
  return (
    !!value &&
    (typeof value === "object" || typeof value === "function") &&
    "then" in value &&
    typeof value.then === "function"
  )
}

/** Reject thenables hidden by a narrower data type before automatic promise assimilation. */
export function plainData<T>(value: T): T {
  if (isPromiseLike(value)) {
    throw new TypeError("Expected plain data, received a thenable")
  }
  return value
}

/** Wrapper used to preserve callsite stack traces across yielded values. */
export class CapturedTrace<T> {
  constructor(
    readonly value: T,
    readonly stack: string | undefined,
  ) {}
}

/** Type guard for `CapturedTrace` wrappers. */
export function isCapturedTrace(
  value: unknown,
): value is CapturedTrace<unknown> {
  return value instanceof CapturedTrace
}

/** Drain suspended cleanup without replacing the runner's primary failure. */
export function closeGenerator(
  iterator: Generator<unknown, unknown, unknown>,
  resolveYield: (yielded: unknown) => unknown,
): void {
  try {
    let state = iterator.return(undefined)
    while (!state.done) {
      let value: unknown
      try {
        value = resolveYield(state.value)
      } catch {
        value = undefined
      }
      state = iterator.next(value)
    }
  } catch {
    // Cleanup exceptions must not replace the primary failure.
  }
}

/** Await suspended cleanup without replacing the runner's primary failure. */
export async function closeAsyncGenerator(
  iterator: AsyncGenerator<unknown, unknown, unknown>,
  resolveYield: (yielded: unknown) => unknown | PromiseLike<unknown>,
): Promise<void> {
  try {
    let state = await iterator.return(undefined)
    while (!state.done) {
      let value: unknown
      try {
        value = await resolveYield(state.value)
      } catch {
        value = undefined
      }
      state = await iterator.next(value)
    }
  } catch {
    // Cleanup exceptions must not replace the primary failure.
  }
}
