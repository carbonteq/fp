import { describe, expect, expectTypeOf, it, mock } from "bun:test"
import { Option, UnwrappedNone } from "@/option.js"
import type { Result } from "@/result.js"
import { expectSyncValue } from "../testUtils"

const doubleIt = (n: number) => n * 2
const doubleOptIt = (n: number) => Option.Some(n * 2)
const noneOptIt = (_n: number): Option<number> => Option.None

const asyncDoubleIt = async (n: number) => n * 2
const asyncDoubleOptIt = async (n: number) => Option.Some(n * 2)
const asyncOptNone = async (_n: number): Promise<Option<number>> => Option.None

describe("Option fallbacks", () => {
  it("waits for pending None and preserves promised shape after settlement", async () => {
    const { promise, resolve } = Promise.withResolvers<Option<number>>()
    const pendingNone = Option.fromPromise(promise)
    const plainFactory = mock(() => 3)
    const promisedFactory = mock(() => Promise.resolve(4))
    const plain = pendingNone.unwrapOr(1)
    const promised = pendingNone.unwrapOr(Promise.resolve(2))
    const lazyPlain = pendingNone.unwrapOrElse(plainFactory)
    const lazyPromised = pendingNone.unwrapOrElse(promisedFactory)
    expectTypeOf(plain).toEqualTypeOf<Promise<number>>()
    expectTypeOf(promised).toEqualTypeOf<Promise<number>>()
    expectTypeOf(lazyPlain).toEqualTypeOf<Promise<number>>()
    expectTypeOf(lazyPromised).toEqualTypeOf<Promise<number>>()
    expect(plain).toBeInstanceOf(Promise)
    expect(promised).toBeInstanceOf(Promise)
    expect(plainFactory).not.toHaveBeenCalled()
    expect(promisedFactory).not.toHaveBeenCalled()
    resolve(Option.None)
    expect(await Promise.all([plain, promised, lazyPlain, lazyPromised])).toEqual([
      1, 2, 3, 4,
    ])
    expect(plainFactory).toHaveBeenCalledTimes(1)
    expect(promisedFactory).toHaveBeenCalledTimes(1)

    const settledFactory = mock(() => 7)
    const settledPromisedFactory = mock(() => Promise.resolve(8))
    const settled = [
      pendingNone.unwrapOr(5),
      pendingNone.unwrapOr(Promise.resolve(6)),
      pendingNone.unwrapOrElse(settledFactory),
      pendingNone.unwrapOrElse(settledPromisedFactory),
    ]
    for (const value of settled) expect(value).toBeInstanceOf(Promise)
    expect(await Promise.all(settled)).toEqual([5, 6, 7, 8])
    expect(settledFactory).toHaveBeenCalledTimes(1)
    expect(settledPromisedFactory).toHaveBeenCalledTimes(1)
  })

  it("skips factories for Some and keeps synchronous receivers synchronous", async () => {
    const factory = mock(() => 9)
    const promisedFactory = mock(() => Promise.resolve(9))
    const some = Option.Some(Promise.resolve(42))
    expect(await some.unwrapOr(0)).toBe(42)
    expect(await some.unwrapOrElse(factory)).toBe(42)
    expect(await some.unwrapOrElse(promisedFactory)).toBe(42)
    const syncSome = Option.Some(42)
    const syncNone: Option<number> = Option.None
    expect(syncSome.unwrapOr(0)).toBe(42)
    expect(syncSome.unwrapOrElse(factory)).toBe(42)
    expect(factory).not.toHaveBeenCalled()
    expect(promisedFactory).not.toHaveBeenCalled()
    expect(syncNone.unwrapOr(0)).toBe(0)
    expect(syncNone.unwrapOrElse(factory)).toBe(9)
    expect(factory).toHaveBeenCalledTimes(1)
    expectTypeOf(syncSome.unwrapOr(0)).toEqualTypeOf<number>()
    expectTypeOf(syncNone.unwrapOrElse(() => 0)).toEqualTypeOf<number>()
  })

  it("keeps pending containers immutable while exposing settled absence", async () => {
    const source = Option.fromPromise(Promise.resolve<Option<number>>(Option.None))
    const settled = await source.toPromise()
    expect(source.isPending()).toBe(true)
    expect(source.isNone()).toBe(false)
    expect(settled.isNone()).toBe(true)
    const fallback = source.unwrapOr(0)
    const lazyFallback = source.unwrapOrElse(() => 1)
    expectTypeOf(fallback).toEqualTypeOf<Promise<number>>()
    expectTypeOf(lazyFallback).toEqualTypeOf<Promise<number>>()
    expectTypeOf(source.unwrapOr(Promise.resolve(2))).toEqualTypeOf<Promise<number>>()
    expectTypeOf(source.unwrapOrElse(() => Promise.resolve(3))).toEqualTypeOf<Promise<number>>()
    expect(fallback).toBeInstanceOf(Promise)
    expect(lazyFallback).toBeInstanceOf(Promise)
    expect(await fallback).toBe(0)
    expect(await lazyFallback).toBe(1)
    if (settled.isNone()) {
      expectTypeOf(settled.unwrapOr(0)).toEqualTypeOf<number>()
      expectTypeOf(settled.unwrapOrElse(() => 1)).toEqualTypeOf<number>()
      expect(settled.unwrapOr(0)).toBe(0)
      expect(settled.unwrapOrElse(() => 1)).toBe(1)
    }
    const none = Option.None
    if (none.isNone()) {
      expectTypeOf(none.unwrapOr(0)).toEqualTypeOf<number>()
      expectTypeOf(none.unwrapOrElse(() => 1)).toEqualTypeOf<number>()
      expect(none.unwrapOr(0)).toBe(0)
      expect(none.unwrapOrElse(() => 1)).toBe(1)
    }
  })

  it("types fallbacks independently from payloads and tracks their async mode", async () => {
    const widenedNone: Option<number> = Option.None
    const plain = widenedNone.unwrapOr(1)
    const lazy = widenedNone.unwrapOrElse(() => 2)
    const promised = widenedNone.unwrapOr(Promise.resolve(3))
    const lazyPromised = widenedNone.unwrapOrElse(() => Promise.resolve(4))
    expectTypeOf(plain).toEqualTypeOf<number>()
    expectTypeOf(lazy).toEqualTypeOf<number>()
    expectTypeOf(promised).toEqualTypeOf<number | Promise<number>>()
    expectTypeOf(lazyPromised).toEqualTypeOf<number | Promise<number>>()
    expect(plain).toBe(1)
    expect(lazy).toBe(2)
    expect(promised).toBeInstanceOf(Promise)
    expect(lazyPromised).toBeInstanceOf(Promise)
    expect(await promised).toBe(3)
    expect(await lazyPromised).toBe(4)
    const none = Option.None
    expectTypeOf(none.unwrapOr("missing")).toEqualTypeOf<string>()
    expectTypeOf(none.unwrapOrElse(() => "missing")).toEqualTypeOf<string>()
    expectTypeOf(none.unwrapOr(Promise.resolve(0))).toEqualTypeOf<Promise<number>>()
    expectTypeOf(none.unwrapOrElse(() => Promise.resolve(0))).toEqualTypeOf<Promise<number>>()
    const union = (value: number | Promise<number>) => {
      expectTypeOf(widenedNone.unwrapOr(value)).toEqualTypeOf<number | Promise<number>>()
      expectTypeOf(widenedNone.unwrapOrElse(() => value)).toEqualTypeOf<number | Promise<number>>()
    }
    union(0)
    union(Promise.resolve(0))

    const independentFallbacks = (asyncOption: Option<number, "async">, syncOption: Option<number>) => {
      expectTypeOf(asyncOption.unwrapOr("missing")).toEqualTypeOf<Promise<number | string>>()
      expectTypeOf(asyncOption.unwrapOr(Promise.resolve("missing"))).toEqualTypeOf<Promise<number | string>>()
      expectTypeOf(asyncOption.unwrapOrElse(() => "missing")).toEqualTypeOf<Promise<number | string>>()
      expectTypeOf(asyncOption.unwrapOrElse(() => Promise.resolve("missing"))).toEqualTypeOf<Promise<number | string>>()
      expectTypeOf(syncOption.unwrapOr(Promise.resolve(0))).toEqualTypeOf<number | Promise<number>>()
      expectTypeOf(syncOption.unwrapOrElse(() => "missing")).toEqualTypeOf<number | string>()
    }
    independentFallbacks(Option.Some(Promise.resolve(1)), Option.Some(1))
    independentFallbacks(Option.fromPromise(Promise.resolve<Option<number>>(Option.None)), Option.None)
    const nested = Option.Some(Promise.resolve(Promise.resolve(5)))
    expectTypeOf(nested.unwrapOr(0)).toEqualTypeOf<Promise<number>>()
    expectTypeOf(nested.unwrapOr(Promise.resolve(0))).toEqualTypeOf<Promise<number>>()
    expectTypeOf(nested.unwrapOrElse(() => 0)).toEqualTypeOf<Promise<number>>()
    expectTypeOf(nested.unwrapOrElse(() => Promise.resolve(0))).toEqualTypeOf<Promise<number>>()
    expect(await nested.unwrap()).toBe(5)
    expect(await widenedNone.unwrapOr("missing")).toBe("missing")
    expect(await widenedNone.unwrapOrElse(() => Promise.resolve("missing"))).toBe("missing")
  })

  it("preserves raw rejection without invoking the fallback factory", async () => {
    const { promise, reject } = Promise.withResolvers<Option<number>>()
    const source = Option.fromPromise(promise)
    const factory = mock(() => 0)
    const error = new Error("raw rejection")
    const plain = Promise.resolve(source.unwrapOr(0)).catch((reason: unknown) => reason)
    const promised = source.unwrapOr(Promise.resolve(0)).catch((reason: unknown) => reason)
    const lazy = Promise.resolve(source.unwrapOrElse(factory)).catch((reason: unknown) => reason)
    reject(error)
    expect(await plain).toBe(error)
    expect(await promised).toBe(error)
    expect(await lazy).toBe(error)
    expect(factory).not.toHaveBeenCalled()
  })
})

describe("Option.toResult", () => {
  it("preserves pending None and skips success mappers before and after settlement", async () => {
    const { promise, resolve } = Promise.withResolvers<Option<number>>()
    const source = Option.fromPromise(promise)
    const error = new Error("absent")
    const converted = source.toResult(error)
    const mapper = mock((value: number) => value * 2)
    const mapped = converted.map(mapper)
    expectTypeOf(converted).toEqualTypeOf<Result<number, Error, "async">>()
    const unwrapRejection = converted.unwrap().catch((reason: unknown) => reason)

    resolve(Option.None)
    expect((await converted.toPromise()).unwrapErr()).toBe(error)
    expect(await unwrapRejection).toBe(error)
    expect(await converted.safeUnwrap()).toBeNull()
    expect((await mapped.toPromise()).unwrapErr()).toBe(error)
    expect(mapper).not.toHaveBeenCalled()
    expect((await source.toResult(error).toPromise()).unwrapErr()).toBe(error)
  })

  it("preserves pending successes, including null and undefined", async () => {
    for (const value of [42, null, undefined]) {
      const { promise, resolve } = Promise.withResolvers<Option<typeof value>>()
      const source = Option.fromPromise(promise)
      const converted = source.toResult("absent")
      resolve(Option.Some(value))
      const settled = await converted.toPromise()
      expect(settled.isOk()).toBe(true)
      expect(settled.unwrap()).toBe(value)
      expect(await converted.unwrap()).toBe(value)
      expect((await source.toResult("absent").toPromise()).unwrap()).toBe(value)
    }
  })

  it("propagates rejected payloads unchanged", async () => {
    const error = new Error("rejected")
    const converted = Option.Some(Promise.reject(error)).toResult("absent")
    await expect(converted.toPromise()).rejects.toBe(error)
    await expect(converted.unwrap()).rejects.toBe(error)
  })

  it("keeps synchronous conversions synchronous", () => {
    expect(Option.Some(undefined).toResult("absent").unwrap()).toBeUndefined()
    expect(Option.Some(null).toResult("absent").unwrap()).toBeNull()
    const error = new Error("absent")
    expect(Option.None.toResult(error).unwrapErr()).toBe(error)
  })
})

describe("option construction", () => {
  it("should construct Some opt", () => {
    const opt = Option.Some(123456)

    expect(opt).not.toBeUndefined()
  })

  it("should construct None opt", () => {
    const opt = Option.None

    expect(opt).not.toBeUndefined()
  })
})

describe("option unwrapping", () => {
  it("should return value for Some", () => {
    const opt = Option.Some(123456)

    expect(opt.unwrap()).toBe(123456)
  })

  it("should throw UnwrappedNone on None", () => {
    const opt = Option.None

    expect(() => opt.unwrap()).toThrow(UnwrappedNone)
  })
})

describe("map behavior", () => {
  it("should double if some", () => {
    const opt = Option.Some(2)
    const mockedDouble = mock(doubleIt)
    const mapped = opt.map(mockedDouble)

    expect(opt.isSome()).toBeTrue()
    expect(mockedDouble).toHaveBeenCalledTimes(1)
    expect(mapped.unwrap()).toBe(4)
  })

  it("should double if some async", async () => {
    const opt = Option.Some(2)
    const mapped = await opt.map(asyncDoubleIt).toPromise()

    expect(mapped.isSome()).toBeTrue()
    expect(mapped.unwrap()).toBe(4)
  })

  it("should not call mapper if None", () => {
    const opt: Option<number> = Option.None
    const mockedDouble = mock(doubleIt)
    const mapped = opt.map(mockedDouble)

    expect(mapped.isNone()).toBeTrue()
    expect(mockedDouble).not.toHaveBeenCalled()
  })

  it("should not call mapper if starting from None promise", async () => {
    const opt: Option<number> = Option.None

    const mockedDouble = mock(asyncDoubleIt)
    const mapped = await opt.map(mockedDouble).toPromise()

    expect(mapped.isNone()).toBeTrue()
    expect(mockedDouble).not.toHaveBeenCalled()
  })
})

describe("flatMap behavior", () => {
  it("should call flatMappers if starting from Some", () => {
    const mockerA = mock(doubleOptIt)
    const mockerB = mock(doubleOptIt)

    const opt = Option.Some(3)
    const mapped = opt.flatMap(mockerA).flatMap(mockerB)

    expect(mapped.isSome()).toBeTrue()
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mapped.unwrap()).toBe(12)
  })

  it("should not call flatMappers if starting from None", () => {
    const mockerA = mock(doubleOptIt)
    const mockerB = mock(doubleOptIt)

    const opt = Option.None
    const mapped = opt.flatMap(mockerA).flatMap(mockerB)

    expect(mapped.isNone()).toBeTrue()
    expect(mockerA).not.toHaveBeenCalled()
    expect(mockerB).not.toHaveBeenCalled()
  })

  it("should not call flatMappers after encountering None", () => {
    const mockerA = mock(noneOptIt)
    const mockerB = mock(doubleOptIt)

    const opt = Option.Some(3)
    const mapped = opt.flatMap(mockerA).flatMap(mockerB)

    expect(mapped.isNone()).toBeTrue()
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB, "called flatMap after None").not.toHaveBeenCalled()
  })
})

describe("filter behavior", () => {
  it("should propagate async filter None state", async () => {
    const opt = Option.Some(Promise.resolve(2))
    const filtered = opt.filter(async (n) => n > 10)
    const resolved = await filtered.toPromise()

    expect(filtered.isPending()).toBeTrue()
    expect(filtered.isSome()).toBeFalse()
    expect(resolved.isNone()).toBeTrue()
  })
})

describe("branching map", () => {
  it("two chained branches of computation should not affect parent or each other", () => {
    const o = Option.Some(2)
    const mockerA = mock(doubleIt)
    const mockerB = mock(doubleIt)
    const mockerC = mock(noneOptIt)
    const o1 = o.map(mockerA)
    const o2 = o.map(mockerB)
    const o3 = o.flatMap(mockerC)

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(o2.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation should not affect parent or each other (async)", async () => {
    const o = Option.Some(2)
    const mockerA = mock(asyncDoubleIt)
    const mockerB = mock(asyncDoubleIt)
    const mockerC = mock(asyncOptNone)
    const o1 = await o.map(mockerA).toPromise()
    const o2 = await o.map(mockerB).toPromise()
    const o3 = await o.flatMap(mockerC).toPromise()

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(o2.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation starting from Promise should not affect parent or each other", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(doubleIt)
    const mockerB = mock(doubleIt)
    const mockerC = mock(noneOptIt)
    const o1 = await o.map(mockerA).toPromise()
    const o2 = await o.map(mockerB).toPromise()
    const o3 = await o.flatMap(mockerC).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(o2.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation starting from Promise should not affect parent or each other (async)", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(asyncDoubleIt)
    const mockerB = mock(asyncDoubleIt)
    const mockerC = mock(asyncOptNone)
    const o1 = await o.map(mockerA).toPromise()
    const o2 = await o.map(mockerB).toPromise()
    const o3 = await o.flatMap(mockerC).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(o2.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })
})

describe("branching flatMap", () => {
  it("two chained branches of computation should not affect parent or each other", () => {
    const o = Option.Some(2)
    const mockerA = mock(doubleOptIt)
    const mockerB = mock(noneOptIt)
    const o1 = o.flatMap(mockerA)
    const o2 = o.flatMap(mockerB)

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation should not affect parent or each other (async)", async () => {
    const o = Option.Some(2)
    const mockerA = mock(asyncDoubleOptIt)
    const mockerB = mock(asyncOptNone)
    const o1 = await o.flatMap(mockerA).toPromise()
    const o2 = await o.flatMap(mockerB).toPromise()

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation from Promise should not affect parent or each other", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(doubleOptIt)
    const mockerB = mock(noneOptIt)
    const o1 = await o.flatMap(mockerA).toPromise()
    const o2 = await o.flatMap(mockerB).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation from Promise should not affect parent or each other (async)", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(asyncDoubleOptIt)
    const mockerB = mock(asyncOptNone)
    const o1 = await o.flatMap(mockerA).toPromise()
    const o2 = await o.flatMap(mockerB).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(o1.unwrap()).toBe(4)
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })
})

describe("branching zip", () => {
  it("two chained branches of computation should not affect parent or each other", () => {
    const o = Option.Some(2)
    const mockerA = mock(doubleIt)
    const mockerB = mock(doubleIt)
    const mockerC = mock(noneOptIt)
    const o1 = o.zip(mockerA)
    const o2 = o.zip(mockerB)
    const o3 = o.flatMap(mockerC)

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(expectSyncValue(o1.unwrap())).toEqual([2, 4])
    expect(expectSyncValue(o2.unwrap())).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation should not affect parent or each other (async)", async () => {
    const o = Option.Some(2)
    const mockerA = mock(asyncDoubleIt)
    const mockerB = mock(asyncDoubleIt)
    const mockerC = mock(asyncOptNone)
    const o1 = await o.zip(mockerA).toPromise()
    const o2 = await o.zip(mockerB).toPromise()
    const o3 = await o.flatMap(mockerC).toPromise()

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toEqual([2, 4])
    expect(o2.unwrap()).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation starting from Promise should not affect parent or each other", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(doubleIt)
    const mockerB = mock(doubleIt)
    const mockerC = mock(noneOptIt)
    const o1 = await o.zip(mockerA).toPromise()
    const o2 = await o.zip(mockerB).toPromise()
    const o3 = await o.flatMap(mockerC).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(expectSyncValue(o1.unwrap())).toEqual([2, 4])
    expect(expectSyncValue(o2.unwrap())).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation starting from Promise should not affect parent or each other (async)", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(asyncDoubleIt)
    const mockerB = mock(asyncDoubleIt)
    const mockerC = mock(asyncOptNone)
    const o1 = await o.zip(mockerA).toPromise()
    const o2 = await o.zip(mockerB).toPromise()
    const o3 = await o.flatMap(mockerC).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isSome()).toBeTrue()
    expect(o3.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(expectSyncValue(o1.unwrap())).toEqual([2, 4])
    expect(expectSyncValue(o2.unwrap())).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
    expect(mockerC).toHaveBeenCalledTimes(1)
  })
})

describe("branching flatZip", () => {
  it("two chained branches of computation should not affect parent or each other", () => {
    const o = Option.Some(2)
    const mockerA = mock(doubleOptIt)
    const mockerB = mock(noneOptIt)
    const o1 = o.flatZip(mockerA)
    const o2 = o.flatZip(mockerB)

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation should not affect parent or each other (async)", async () => {
    const o = Option.Some(2)
    const mockerA = mock(asyncDoubleOptIt)
    const mockerB = mock(asyncOptNone)
    const o1 = await o.flatZip(mockerA).toPromise()
    const o2 = await o.flatZip(mockerB).toPromise()

    expect(o.isSome()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(o.unwrap()).toBe(2)
    expect(o1.unwrap()).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation from Promise should not affect parent or each other", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(doubleOptIt)
    const mockerB = mock(noneOptIt)
    const o1 = await o.flatZip(mockerA).toPromise()
    const o2 = await o.flatZip(mockerB).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(o1.unwrap()).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })

  it("two chained branches of computation from Promise should not affect parent or each other (async)", async () => {
    const o = Option.Some(Promise.resolve(2))
    const mockerA = mock(asyncDoubleOptIt)
    const mockerB = mock(asyncOptNone)
    const o1 = await o.flatZip(mockerA).toPromise()
    const o2 = await o.flatZip(mockerB).toPromise()

    expect(o.isPending()).toBeTrue()
    expect(o1.isSome()).toBeTrue()
    expect(o2.isNone()).toBeTrue()
    expect(await o.unwrap()).toBe(2)
    expect(o1.unwrap()).toEqual([2, 4])
    expect(mockerA).toHaveBeenCalledTimes(1)
    expect(mockerB).toHaveBeenCalledTimes(1)
  })
})

describe("Option type inference", () => {
  describe("construction", () => {
    it("should correctly type Some and None constructors", () => {
      expectTypeOf(Option.Some(42)).toEqualTypeOf<Option<number, "sync", true>>()
      expectTypeOf(Option.Some("hello")).toEqualTypeOf<Option<string, "sync", true>>()
      expectTypeOf(Option.None).toEqualTypeOf<Option<never, "sync", false>>()
    })

    it("should correctly type fromNullable", () => {
      const val: string | null = "hello"
      expectTypeOf(Option.fromNullable(val)).toEqualTypeOf<Option<string>>()

      // fromNullable strips null/undefined from the type
      const maybeNull: string | null | undefined = "test"
      expectTypeOf(Option.fromNullable(maybeNull)).toEqualTypeOf<
        Option<string>
      >()
    })

    it("should correctly type fromFalsy", () => {
      const val: string = "hello"
      expectTypeOf(Option.fromFalsy(val)).toEqualTypeOf<Option<string>>()
    })

    it("should correctly type fromPredicate", () => {
      expectTypeOf(Option.fromPredicate(42, (n) => n > 0)).toEqualTypeOf<
        Option<number>
      >()
    })

    it("should correctly type fromPromise", () => {
      const promiseOpt = Promise.resolve(Option.Some(42))
      expectTypeOf(Option.fromPromise(promiseOpt)).toEqualTypeOf<
        Option<number, "async", true>
      >()
    })
  })

  describe("type guards", () => {
    it("should narrow types with isSome", () => {
      const opt: Option<number> = Option.Some(42)

      if (opt.isSome()) {
        // After isSome(), _tag should be "Some"
        expectTypeOf(opt._tag).toEqualTypeOf<"Some">()
      }
    })

    it("should narrow types with isNone", () => {
      const opt: Option<number> = Option.Some(42)

      if (opt.isNone()) {
        // After isNone(), _tag should be "None"
        expectTypeOf(opt._tag).toEqualTypeOf<"None">()
      }
    })
  })

  describe("unwrapping", () => {
    it("should return correct types for unwrap methods", () => {
      const opt = Option.Some(42)

      expectTypeOf(opt.unwrap()).toEqualTypeOf<number>()
      expectTypeOf(opt.safeUnwrap()).toEqualTypeOf<number>()
      expectTypeOf(opt.unwrapOr(0)).toEqualTypeOf<number>()
      expectTypeOf(opt.unwrapOrElse(() => 0)).toEqualTypeOf<number>()
    })
  })

  describe("transformations", () => {
    it("should correctly type map with sync mapper", () => {
      const opt = Option.Some(42)

      // Sync mapper: Option<U>
      expectTypeOf(opt.map((n) => n.toString())).toEqualTypeOf<Option<string, "sync", true>>()
    })

    it("should correctly type map with async mapper", () => {
      const opt = Option.Some(42)

      // Async mapper: Option<U, "async">
      expectTypeOf(opt.map(async (n) => n.toString())).toEqualTypeOf<
        Option<string, "async", true>
      >()
    })

    it("should correctly type map on async Option with sync mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // Sync mapper on Promise<T>: Option<U, "async">
      expectTypeOf(opt.map((n) => n.toString())).toEqualTypeOf<
        Option<string, "async", true>
      >()
    })

    it("should correctly type map on async Option with async mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // Async mapper on Promise<T>: Option<U, "async">
      expectTypeOf(opt.map(async (n) => n.toString())).toEqualTypeOf<
        Option<string, "async", true>
      >()
    })

    it("should correctly type flatMap with sync mapper", () => {
      const opt = Option.Some(42)

      // Sync flatMap: Option<U>
      expectTypeOf(opt.flatMap((n) => Option.Some(n.toString()))).toEqualTypeOf<
        Option<string>
      >()
    })

    it("should correctly type flatMap with async mapper", () => {
      const opt = Option.Some(42)

      // Async flatMap: Option<U, "async">
      expectTypeOf(
        opt.flatMap(async (n) => Option.Some(n.toString())),
      ).toEqualTypeOf<Option<string, "async">>()
    })

    it("should correctly type flatMap on async Option with sync mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // flatMap on Promise<T>: Option<U, "async">
      expectTypeOf(opt.flatMap((n) => Option.Some(n.toString()))).toEqualTypeOf<
        Option<string, "async">
      >()
    })

    it("should correctly type flatMap on async Option with async mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // Async flatMap on Promise<T>: Option<U, "async">
      expectTypeOf(
        opt.flatMap(async (n) => Option.Some(n.toString())),
      ).toEqualTypeOf<Option<string, "async">>()
    })

    it("should correctly type filter with sync predicate", () => {
      const opt = Option.Some(42)

      // Sync predicate: Option<T>
      expectTypeOf(opt.filter((n) => n > 0)).toEqualTypeOf<Option<number>>()
    })

    it("should correctly type filter with async predicate", () => {
      const opt = Option.Some(42)

      // Async predicate: Option<T, "async">
      expectTypeOf(opt.filter(async (n) => n > 0)).toEqualTypeOf<
        Option<number, "async">
      >()
    })

    it("should correctly type mapOr", () => {
      const opt = Option.Some(42)

      // mapOr returns U directly (not Option<U>)
      expectTypeOf(
        opt.mapOr("default", (n) => n.toString()),
      ).toEqualTypeOf<string>()
    })

    it("should correctly type mapOr with async mapper", () => {
      const opt = Option.Some(42)

      expectTypeOf(
        opt.mapOr("default", async (n) => n.toString()),
      ).toEqualTypeOf<Promise<string>>()
    })

    it("should correctly type mapOr on async Option", () => {
      const opt = Option.Some(Promise.resolve(42))

      // mapOr on async Option returns Promise<U>
      expectTypeOf(opt.mapOr("default", (n) => n.toString())).toEqualTypeOf<
        Promise<string>
      >()
    })
  })

  describe("zip operations", () => {
    it("should correctly type zip with sync mapper", () => {
      const opt = Option.Some(42)

      // Sync zip: Option<[T, U]>
      expectTypeOf(opt.zip((n) => n.toString())).toEqualTypeOf<
        Option<[number, string], "sync", true>
      >()
    })

    it("should correctly type zip with async mapper", () => {
      const opt = Option.Some(42)

      // Async zip: Option<[T, U], "async">
      expectTypeOf(opt.zip(async (n) => n.toString())).toEqualTypeOf<
        Option<[number, string], "async", true>
      >()
    })

    it("should correctly type zip on async Option with sync mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // Sync zip on Promise<T>: Option<[T, U], "async">
      expectTypeOf(opt.zip((n) => n.toString())).toEqualTypeOf<
        Option<[number, string], "async", true>
      >()
    })

    it("should correctly type zip on async Option with async mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // Async zip on Promise<T>: Option<[T, U], "async">
      expectTypeOf(opt.zip(async (n) => n.toString())).toEqualTypeOf<
        Option<[number, string], "async", true>
      >()
    })

    it("should correctly type flatZip with sync mapper", () => {
      const opt = Option.Some(42)

      // Sync flatZip: Option<[T, U]>
      expectTypeOf(opt.flatZip((n) => Option.Some(n.toString()))).toEqualTypeOf<
        Option<[number, string]>
      >()
    })

    it("should correctly type flatZip with async mapper", () => {
      const opt = Option.Some(42)

      // Async flatZip: Option<[T, U], "async">
      expectTypeOf(
        opt.flatZip(async (n) => Option.Some(n.toString())),
      ).toEqualTypeOf<Option<[number, string], "async">>()
    })

    it("should correctly type flatZip on async Option with sync mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // flatZip on Promise<T>: Option<[T, U], "async">
      expectTypeOf(opt.flatZip((n) => Option.Some(n.toString()))).toEqualTypeOf<
        Option<[number, string], "async">
      >()
    })

    it("regression: flatZip tuple uses receiver inner type", () => {
      const opt: Option<number, "async"> = Option.Some(Promise.resolve(42))

      expectTypeOf(opt.flatZip((n) => Option.Some(`${n}`))).toEqualTypeOf<
        Option<[number, string], "async">
      >()
    })

    it("should correctly type flatZip on async Option with async mapper", () => {
      const opt = Option.Some(Promise.resolve(42))

      // Async flatZip on Promise<T>: Option<[T, U], "async">
      expectTypeOf(
        opt.flatZip(async (n) => Option.Some(n.toString())),
      ).toEqualTypeOf<Option<[number, string], "async">>()
    })
  })

  describe("pattern matching", () => {
    it("should correctly type match with same return types", () => {
      const opt = Option.Some(42)

      // match returns U (the return type of both branches)
      expectTypeOf(
        opt.match({
          Some: (n) => n.toString(),
          None: () => "nothing",
        }),
      ).toEqualTypeOf<string>()
    })

    it("should correctly type match returning numbers", () => {
      const opt = Option.Some(42)

      expectTypeOf(
        opt.match({
          Some: (n) => n * 2,
          None: () => -1,
        }),
      ).toEqualTypeOf<number>()
    })

    it("should correctly type match returning booleans", () => {
      const opt = Option.Some(42)

      expectTypeOf(
        opt.match({
          Some: () => true,
          None: () => false,
        }),
      ).toEqualTypeOf<boolean>()
    })
  })

  describe("static combinators", () => {
    it("should correctly type all with same types", () => {
      const o1 = Option.Some(1)
      const o2 = Option.Some(2)

      expectTypeOf(Option.all(o1, o2)).toEqualTypeOf<Option<[number, number]>>()
    })

    it("should correctly type all with different types", () => {
      const o1 = Option.Some(1)
      const o2 = Option.Some("hello")

      // all combines into tuple
      expectTypeOf(Option.all(o1, o2)).toEqualTypeOf<Option<[number, string]>>()
    })

    it("should correctly type all with three options", () => {
      const o1 = Option.Some(1)
      const o2 = Option.Some("hello")
      const o3 = Option.Some(true)

      expectTypeOf(Option.all(o1, o2, o3)).toEqualTypeOf<
        Option<[number, string, boolean]>
      >()
    })

    it("should correctly type any", () => {
      const o1 = Option.Some(1)
      const o2 = Option.Some(2)

      // any returns first Some
      expectTypeOf(Option.any(o1, o2)).toEqualTypeOf<Option<number>>()
    })

    it("selects pending successes before later synchronous candidates without waiting for suffixes", async () => {
      const { promise: first, resolve } = Promise.withResolvers<number>()
      const selected = Option.any(
        Option.Some(first),
        Option.Some(2),
        Option.Some(new Promise<number>(() => {})),
      )
      resolve(1)
      expect(await selected.unwrap()).toBe(1)
    })

    it("selects a later synchronous candidate after pending absence", async () => {
      const { promise, resolve } = Promise.withResolvers<Option<number>>()
      const first = Option.fromPromise(promise)
      const selected = Option.any(first, Option.Some(2))
      resolve(Option.None)
      expect(await selected.unwrap()).toBe(2)
    })

    it("preserves an encountered raw rejection and observes suffix rejections", async () => {
      const reason = new Error("raw")
      const { promise: first, reject } = Promise.withResolvers<number>()
      const selected = Option.any(Option.Some(first), Option.Some(Promise.reject(new Error("suffix"))))
      const outcome = Promise.resolve(selected.unwrap()).then(
        () => undefined,
        (error) => error,
      )
      reject(reason)
      expect(await outcome).toBe(reason)
    })

    it("keeps the synchronous fast path", () => {
      const first = Option.Some(1)
      const selected = Option.any(first, Option.Some(2))
      expectTypeOf(selected).toEqualTypeOf<Option<number>>()
      expect(selected.isPending()).toBe(false)
      expect(selected.unwrap()).toBe(1)
    })
  })

  describe("complex chains", () => {
    it("should correctly type chained map and flatMap", () => {
      const opt = Option.Some(42)

      // Chain: map -> flatMap
      const chained = opt
        .map((n) => n * 2)
        .flatMap((n) => Option.Some(n.toString()))

      expectTypeOf(chained).toEqualTypeOf<Option<string>>()
    })

    it("should correctly type chained transformations with zip", () => {
      const opt = Option.Some(42)

      // Chain: map -> flatMap -> zip
      const chained = opt
        .map((n) => n * 2)
        .flatMap((n) => Option.Some(n.toString()))
        .zip((s) => s.length)

      expectTypeOf(chained).toEqualTypeOf<Option<[string, number]>>()
    })

    it("should correctly type async chains with map", async () => {
      const opt = Option.Some(42)

      // Chain with async in the middle
      const chained = opt.map(async (n) => n * 2).map((n) => n.toString())

      expectTypeOf(chained).toEqualTypeOf<Option<string, "async", true>>()

      // After toPromise
      const resolved = await chained.toPromise()
      expectTypeOf(resolved).toEqualTypeOf<Option<string, "sync", true>>()
    })

    it("should correctly type async chains with flatMap", async () => {
      const opt = Option.Some(42)

      const chained = opt
        .flatMap(async (n) => Option.Some(n * 2))
        .map((n) => n.toString())

      expectTypeOf(chained).toEqualTypeOf<Option<string, "async">>()
    })

    it("should correctly type branching computations", () => {
      const opt = Option.Some(42)

      // Multiple branches from same source
      const branch1 = opt.map((n) => n * 2)
      const branch2 = opt.flatMap((n) => Option.Some(n.toString()))
      const branch3 = opt.zip((n) => n.toString())

      expectTypeOf(branch1).toEqualTypeOf<Option<number, "sync", true>>()
      expectTypeOf(branch2).toEqualTypeOf<Option<string>>()
      expectTypeOf(branch3).toEqualTypeOf<Option<[number, string], "sync", true>>()
    })

    it("should correctly type async flatZip chains", async () => {
      const opt = Option.Some(42)

      const chained = opt
        .flatZip(async (n) => Option.Some(n.toString()))
        .map(([num, str]) => `${num}: ${str}`)

      expectTypeOf(chained).toEqualTypeOf<Option<string, "async">>()
    })

    it("should correctly type mixed sync and async chains", async () => {
      const opt = Option.Some(42)

      const chained = opt
        .map((n) => n * 2) // sync
        .map(async (n) => n.toString()) // becomes async
        .map((s) => s.length) // stays async

      expectTypeOf(chained).toEqualTypeOf<Option<number, "async", true>>()
    })
  })

  describe("conversions", () => {
    it("should correctly type toResult", () => {
      const opt = Option.Some(42)
      expectTypeOf(opt.toResult(new Error())).toEqualTypeOf<
        Result<number, Error>
      >()
    })

    it("should correctly type toPromise on sync Option", async () => {
      const opt = Option.Some(42)
      expectTypeOf(opt.toPromise()).toEqualTypeOf<Promise<Option<number, "sync", true>>>()
    })

    it("should correctly type toPromise on async Option", async () => {
      const opt = Option.Some(Promise.resolve(42))
      expectTypeOf(opt.toPromise()).toEqualTypeOf<Promise<Option<number, "sync", true>>>()
    })

    it("should correctly type innerMap", () => {
      const opt = Option.Some([1, 2, 3])
      expectTypeOf(opt.innerMap((n) => n.toString())).toEqualTypeOf<
        Option<string[], "sync", true>
      >()
    })

    it("accounts for erased returns in void effects", () => {
      const opt = Option.Some(42)
      const sideEffect = mock((_n: number) => {})

      expectTypeOf(opt.tap(sideEffect)).toEqualTypeOf<Option<number, "mixed", true>>()
      expect(sideEffect).toHaveBeenCalledWith(42)
    })
  })

  describe("None behavior", () => {
    it("should correctly type operations on None", () => {
      const none: Option<number> = Option.None

      // map on None with typed Option returns Option<U>
      expectTypeOf(none.map((n) => n.toString())).toEqualTypeOf<
        Option<string>
      >()

      // flatMap on None returns Option<U>
      expectTypeOf(
        none.flatMap((n) => Option.Some(n.toString())),
      ).toEqualTypeOf<Option<string>>()

      // filter on None returns Option<T>
      expectTypeOf(none.filter((n) => n > 0)).toEqualTypeOf<Option<number>>()
    })

    it("should correctly type unwrapOr on None", () => {
      const none: Option<number> = Option.None

      // unwrapOr returns the default type
      expectTypeOf(none.unwrapOr(0)).toEqualTypeOf<number>()
    })

    it("should correctly type Option.None singleton", () => {
      // Option.None is Option<never>
      expectTypeOf(Option.None).toMatchTypeOf<Option<never>>()

      // Can be assigned to any Option<T>
      const numOpt: Option<number> = Option.None
      expectTypeOf(numOpt).toEqualTypeOf<Option<number>>()
    })
  })
})
