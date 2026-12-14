import { describe, expect, test } from "bun:test"
import { Flow, FlowError } from "@/flow.js"
import { ExperimentalFlow } from "@/flow-experimental.js"
import { Option } from "@/option.js"
import { Result } from "@/result.js"
import { ExperimentalResult } from "@/result-experimental.js"

describe("Flow cleanup", () => {
  test("closes a short-circuited generator without changing caller errors", () => {
    const error = new FlowError("failure")
    const stack = error.stack
    let cleaned = false
    const result = Flow.gen(function* () {
      try {
        yield* error
        return 1
      } finally {
        cleaned = true
      }
    })
    expect(cleaned).toBe(true)
    expect(result.unwrapErr()).toBe(error)
    expect(error.stack).toBe(stack)
  })

  test("awaits cleanup when an adapter promise rejects", async () => {
    const error = new Error("rejection")
    const stack = error.stack
    let cleaned = false
    const result = await Flow.asyncGenAdapter(async function* ($) {
      try {
        yield* $(Promise.reject(error) as Promise<Result<number, never>>)
        return 1
      } finally {
        await Promise.resolve()
        cleaned = true
      }
    })
    expect(cleaned).toBe(true)
    expect(result.unwrapErr()).toBe(error)
    expect(error.stack).toBe(stack)
  })

  test("settles promise-backed adapter containers before resuming", async () => {
    const result = await Flow.asyncGenAdapter(async function* ($) {
      const a = yield* $(Option.Some(Promise.resolve(2)))
      const b = yield* $(Result.Ok(Promise.resolve(3)))
      return a + b
    })
    expect(result.unwrap()).toBe(5)
  })

  test("rejects pending containers in synchronous flows and closes them", () => {
    let cleaned = false
    expect(() =>
      Flow.genAdapter(function* ($) {
        try {
          // @ts-expect-error Synchronous flows reject pending effects at compile time too.
          return yield* $(Result.Ok(Promise.resolve(1)))
        } finally {
          cleaned = true
        }
      }),
    ).toThrow("Flow.asyncGen")
    expect(cleaned).toBe(true)
  })

  test("experimental flows share cleanup and preserve errors", async () => {
    const error = new Error("failure")
    const stack = error.stack
    let cleaned = false
    const result = await ExperimentalFlow.asyncGenAdapter(async function* ($) {
      try {
        yield* $(ExperimentalResult.Err(error))
        return 1
      } finally {
        await Promise.resolve()
        cleaned = true
      }
    })
    expect(cleaned).toBe(true)
    expect(result.unwrapErr()).toBe(error)
    expect(error.stack).toBe(stack)
  })
})
