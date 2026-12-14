import { describe, expect, it, mock } from "bun:test"
import { Option } from "@/option.js"

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("Option async chain short-circuiting", () => {
  it("rejects when a promise-input mapper throws", async () => {
    const error = new Error("mapper failed")
    const opt = Option.Some(Promise.resolve(1)).flatMap(() => {
      throw error
    })

    await expect(opt.toPromise()).rejects.toBe(error)
  }, 1000)

  it("preserves input and async mapper rejection identity", async () => {
    const error = new Error("rejected")
    const mapper = mock(() => Option.Some(2))
    const rejectedInput = Option.Some(Promise.reject<number>(error)).flatMap(mapper)
    await expect(rejectedInput.toPromise()).rejects.toBe(error)
    expect(mapper).not.toHaveBeenCalled()

    const rejectedMapper = Option.Some(Promise.resolve(1)).flatMap(async () => {
      throw error
    })
    await expect(rejectedMapper.toPromise()).rejects.toBe(error)
  })

  it("propagates pending mapped absence without affecting sibling branches", async () => {
    const { promise, resolve } = Promise.withResolvers<Option<number>>()
    const entered = Promise.withResolvers<void>()
    const pending = Option.fromPromise(promise)
    const parent = Option.Some(Promise.resolve(1))
    const sideEffect = mock((n: number) => n + 1)
    const absent = parent.flatMap(() => {
      entered.resolve()
      return pending
    }).map(sideEffect)
    const present = parent.flatMap((n) => Option.Some(n + 1))
    const asyncPresent = parent.flatMap(async (n) => Option.Some(n + 2))
    await entered.promise
    resolve(Option.None)

    expect((await absent.toPromise()).isNone()).toBeTrue()
    expect(absent.isNone()).toBeFalse()
    expect(absent.isPending()).toBeTrue()
    expect(sideEffect).not.toHaveBeenCalled()
    expect((await present.toPromise()).unwrap()).toBe(2)
    expect((await asyncPresent.toPromise()).unwrap()).toBe(3)
    expect((await parent.toPromise()).unwrap()).toBe(1)
  })

  it("should not call map after async flatMap resolves to None", async () => {
    const sideEffect = mock((n: number) => n + 1)
    const opt = Option.Some(1)
      .flatMap(async () => {
        await delay(10)
        return Option.None
      })
      .map(sideEffect)

    const resolved = await opt.toPromise()

    expect(sideEffect).not.toHaveBeenCalled()
    expect(opt.isPending()).toBeTrue()
    expect(resolved.isNone()).toBeTrue()
  })

  it("should not call zip after async flatMap resolves to None", async () => {
    const sideEffect = mock((n: number) => n + 1)
    const opt = Option.Some(1)
      .flatMap(async () => {
        await delay(10)
        return Option.None
      })
      .zip(sideEffect)

    const resolved = await opt.toPromise()

    expect(sideEffect).not.toHaveBeenCalled()
    expect(opt.isPending()).toBeTrue()
    expect(resolved.isNone()).toBeTrue()
  })

  it("should not call flatZip after async flatMap resolves to None", async () => {
    const sideEffect = mock((n: number) => Option.Some(n + 1))
    const opt = Option.Some(1)
      .flatMap(async () => {
        await delay(1)
        return Option.None
      })
      .flatZip(sideEffect)

    const resolved = await opt.toPromise()

    expect(sideEffect).not.toHaveBeenCalled()
    expect(opt.isPending()).toBeTrue()
    expect(resolved.isNone()).toBeTrue()
  })
})

describe("Option immutable outcomes", () => {
  it("propagates late None through conversions and skips all success callbacks", async () => {
    const visit = mock((value: number) => value + 1)
    const source = Option.fromPromise(
      Promise.resolve(Option.None as Option<number>),
    )
    const result = source
      .map(visit)
      .filter((value) => value > 0)
      .zip(visit)
      .flatZip(() => Option.Some(1))
      .tap(() => visit(1))
      .toResult("missing")

    expect(source.isSome()).toBe(false)
    expect(source.isNone()).toBe(false)
    expect(source._tag).toBe("Pending")
    expect((await result.toPromise()).unwrapErr()).toBe("missing")
    expect(visit).not.toHaveBeenCalled()
    expect(source.isPending()).toBe(true)
    expect(await source.safeUnwrap()).toBeNull()
  })

  it("evaluates fallbacks only after settled absence", async () => {
    const fallback = mock(() => 9)
    const none = Option.fromPromise(
      Promise.resolve(Option.None as Option<number>),
    )
    expect(await none.unwrapOr(7)).toBe(7)
    expect(await none.unwrapOrElse(fallback)).toBe(9)
    expect(fallback).toHaveBeenCalledTimes(1)
    const some = Option.Some(Promise.resolve(3))
    expect(await some.unwrapOrElse(fallback)).toBe(3)
    expect(await none.match({ Some: (value) => value, None: () => 11 })).toBe(
      11,
    )
    expect(fallback).toHaveBeenCalledTimes(1)
  })

  it("awaits nested async flatZip values and async tap effects", async () => {
    const seen: number[] = []
    const option = Option.Some(2)
      .flatZip((value) => Option.Some(Promise.resolve(value * 3)))
      .tap(async ([left, right]) => {
        await Promise.resolve()
        seen.push(left + right)
      })
      .map(([left, right]) => left * right)
    expect(await option.unwrap()).toBe(12)
    expect(seen).toEqual([8])
  })

  it("all settles input values and retains late absence", async () => {
    const all = Option.all(Option.Some(1), Option.Some(Promise.resolve("two")))
    expect(await all.unwrap()).toEqual([1, "two"])
    const none = Option.fromPromise(
      Promise.resolve(Option.None as Option<number>),
    )
    expect((await Option.all(Option.Some(1), none).toPromise()).isNone()).toBe(
      true,
    )
  })

  it("all observes rejection even after an immediate None", async () => {
    const error = new Error("failed input")
    const all = Option.all(Option.None, Option.Some(Promise.reject(error)))
    await expect(all.toPromise()).rejects.toBe(error)
  })

  it("any chooses settled successes in input order across sync and async inputs", async () => {
    const first = Option.Some(Promise.resolve("first"))
    const second = Option.Some(2)
    expect(await Option.any(first, second).unwrap()).toBe("first")
    const none = Option.fromPromise(
      Promise.resolve(Option.None as Option<string>),
    )
    expect(await Option.any(none, second).unwrap()).toBe(2)
  })
})
