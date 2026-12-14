import { describe, expect, expectTypeOf, it, mock } from "bun:test"
import { Result, type AsyncResult } from "@/result.js"

describe("Result execution modes", () => {
  it("keeps skipped async callbacks synchronous and allows immediate recovery", () => {
    const mapper = mock(async () => 1)
    const skipped = Result.Err("failure").map(mapper)
    expectTypeOf(skipped).toEqualTypeOf<Result<never, string>>()
    const recovered = skipped.orElse(() => Result.Ok(2))
    expectTypeOf(recovered.unwrap()).toEqualTypeOf<number>()
    expect(recovered.unwrap()).toBe(2)
    expect(mapper).not.toHaveBeenCalled()
    const untouched = Result.Ok(3).orElse(async () => Result.Ok(4))
    expectTypeOf(untouched).toEqualTypeOf<Result<number>>()
    expect(untouched.unwrap()).toBe(3)
  })

  it("models both runtime paths of a fallible synchronous source", async () => {
    const transform = (source: Result<number, string>) =>
      source.map(async (value) => value * 2)
    const success = transform(Result.Ok(2))
    const failure = transform(Result.Err("failure"))
    expectTypeOf(success).toEqualTypeOf<Result<number, string, "mixed">>()
    expect(success.unwrap()).toBeInstanceOf(Promise)
    expect(await success.unwrap()).toBe(4)
    expect(failure.unwrapErr()).toBe("failure")
    expect(failure.safeUnwrap()).toBeNull()
    const recovered = failure.orElse(() => Result.Ok(7))
    expect(await recovered.unwrap()).toBe(7)
  })

  it("retains asynchronous execution after a source settles into failure", async () => {
    const failed = Result.Ok(Promise.resolve(2)).flatMap(() =>
      Result.Err("failure"),
    )
    const recovered = failed.orElse(() => Result.Ok(5))
    expectTypeOf(recovered).toEqualTypeOf<AsyncResult<number>>()
    expect(recovered.unwrap()).toBeInstanceOf(Promise)
    expect(await recovered.unwrap()).toBe(5)
    expectTypeOf(await recovered.toPromise()).toEqualTypeOf<Result<number>>()
  })

  it("selects mapBoth modes without running impossible branches", async () => {
    const impossible = mock(async () => "unexpected")
    const ok = Result.Ok(2).mapBoth((value) => value + 1, impossible)
    expectTypeOf(ok).toEqualTypeOf<Result<number>>()
    expect(ok.unwrap()).toBe(3)
    const err = Result.Err("bad").mapBoth(
      impossible,
      async (error) => error.length,
    )
    expectTypeOf(err).toEqualTypeOf<AsyncResult<never, number>>()
    expect(await err.unwrapErr()).toBe(3)
    expect(impossible).not.toHaveBeenCalled()
  })

  it("keeps error promises opaque until flipped into success", async () => {
    const error = Promise.resolve(6)
    const failed = Result.Err(error)
    expectTypeOf(failed).toEqualTypeOf<Result<never, Promise<number>>>()
    expect(failed.unwrapErr()).toBe(error)
    const flipped = failed.flip()
    expectTypeOf(flipped).toEqualTypeOf<AsyncResult<number>>()
    expect(await flipped.unwrap()).toBe(6)
  })

  it("normalizes structural thenables and decorated promises", async () => {
    const thenable = {
      then(resolve: (value: number) => unknown) {
        resolve(8)
      },
    }
    const source = Result.Ok(thenable)
    expectTypeOf(source).toEqualTypeOf<AsyncResult<number>>()
    expect(source.unwrap()).toBeInstanceOf(Promise)
    expect(await source.unwrap()).toBe(8)
    const decorated = Object.assign(Promise.resolve(9), { label: "nine" })
    const nested = Result.Ok(1).flatMap(() => Result.Ok(decorated))
    expectTypeOf(nested).toEqualTypeOf<AsyncResult<number>>()
    expect(await nested.unwrap()).toBe(9)
    const matched = Result.Ok(1).match({
      Ok: () => thenable,
      Err: () => thenable,
    })
    expectTypeOf(matched).toEqualTypeOf<Promise<number>>()
    expect(matched).toBeInstanceOf(Promise)
    expect(await matched).toBe(8)
    const fallback = Result.Err("bad").unwrapOrElse(() => thenable)
    expectTypeOf(fallback).toEqualTypeOf<Promise<number>>()
    expect(fallback).toBeInstanceOf(Promise)
    expect(await fallback).toBe(8)
  })

  it("accounts for empty dynamic aggregates and skipped validators", async () => {
    const inputs: AsyncResult<number>[] = []
    const empty = Result.all(...inputs)
    expectTypeOf(empty).toEqualTypeOf<Result<number[], never[], "mixed">>()
    expect(empty.unwrap()).toEqual([])
    inputs.push(Result.Ok(Promise.resolve(3)))
    expect(await Result.all(...inputs).unwrap()).toEqual([3])
    const validator = mock(async () => Result.Err("invalid"))
    const skipped = Result.Err("original").validate([validator])
    expectTypeOf(skipped.unwrapErr()).toEqualTypeOf<string | string[]>()
    expect(skipped.unwrapErr()).toBe("original")
    expect(validator).not.toHaveBeenCalled()
    const validated = Result.Ok(2).validate([
      () => Result.Ok(1),
      () => Result.Ok(Promise.resolve(2)),
    ])
    expectTypeOf(validated).toEqualTypeOf<AsyncResult<number, never[]>>()
    expect(await validated.unwrap()).toBe(2)
    const validators: (() => AsyncResult<number>)[] = []
    const noValidators = Result.Ok(2).validate(validators)
    expectTypeOf(noValidators).toEqualTypeOf<Result<number, never[], "mixed">>()
    expect(noValidators.unwrap()).toBe(2)
    validators.push(() => Result.Ok(Promise.resolve(1)))
    expect(await Result.Ok(2).validate(validators).unwrap()).toBe(2)
    const firstPending = Result.any(Result.Ok(Promise.resolve(4)), Result.Ok(5))
    expectTypeOf(firstPending).toEqualTypeOf<AsyncResult<number, never[]>>()
    expect(await firstPending.unwrap()).toBe(4)
    const firstImmediate = Result.any(
      Result.Ok(5),
      Result.Ok(Promise.resolve(4)),
    )
    expectTypeOf(firstImmediate).toEqualTypeOf<Result<number, never[]>>()
    expect(firstImmediate.unwrap()).toBe(5)
  })

  it("handles synchronous throws from promise-returning callbacks soundly", async () => {
    const callback = (): Promise<number> => {
      throw new Error("failed")
    }
    const attempted = Result.tryCatch(callback)
    expectTypeOf(attempted).toEqualTypeOf<Result<number, unknown, "mixed">>()
    expect(attempted.isErr()).toBeTrue()
    const asynchronous = Result.tryAsyncCatch(callback)
    expectTypeOf(asynchronous).toEqualTypeOf<AsyncResult<number, unknown>>()
    expect(asynchronous.safeUnwrap()).toBeInstanceOf(Promise)
    expect(await asynchronous.safeUnwrap()).toBeNull()
  })
})
