import { describe, expect, expectTypeOf, it, mock } from "bun:test"
import { Option, type AsyncOption, type MaybeAsyncOption } from "@/option.js"

describe("Option execution modes", () => {
  it("keeps skipped effects synchronous and preserves known absence", () => {
    const effect = mock(async (_value: never) => 1)
    const skipped = Option.None.map(effect).flatMap(async () => Option.Some(2)).tap(effect)
    expectTypeOf(skipped).toEqualTypeOf<Option<never, "sync", false>>()
    expectTypeOf(skipped.unwrapOr(3)).toEqualTypeOf<number>()
    expect(skipped.unwrapOr(3)).toBe(3)
    expect(effect).not.toHaveBeenCalled()
  })

  it("distinguishes a potentially skipped async mapper from a guaranteed one", async () => {
    const transform = (option: Option<number>) => option.map(async value => value + 1)
    const present = transform(Option.Some(1))
    const absent = transform(Option.None)
    expectTypeOf(present).toEqualTypeOf<Option<number, "mixed">>()
    expectTypeOf(present.unwrap()).toEqualTypeOf<number | Promise<number>>()
    expect(present.isPending()).toBe(true)
    expect(absent.isPending()).toBe(false)
    expect(absent.unwrapOr(0)).toBe(0)
    expect(await present.unwrap()).toBe(2)
    const guaranteed = Option.Some(1).map(async value => value + 1)
    expectTypeOf(guaranteed).toMatchTypeOf<AsyncOption<number>>()
    const broad: MaybeAsyncOption<number> = guaranteed
    expect(await broad.unwrap()).toBe(2)
  })

  it("normalizes structural thenables and decorated promises", async () => {
    const thenable = { then(resolve: (value: number) => unknown) { resolve(4) } }
    const structural = Option.Some(thenable)
    expectTypeOf(structural).toEqualTypeOf<Option<number, "async", true>>()
    expect(structural.unwrap()).toBeInstanceOf(Promise)
    expect(await structural.unwrap()).toBe(4)
    const decorated = Object.assign(Promise.resolve(5), { label: "value" })
    expectTypeOf(Option.Some(decorated)).toEqualTypeOf<Option<number, "async", true>>()
    expect(await Option.Some(decorated).unwrap()).toBe(5)
    const matched = Option.Some(1).match({ Some: () => thenable, None: () => 0 })
    expectTypeOf(matched).toEqualTypeOf<Promise<number>>()
    expect(matched).toBeInstanceOf(Promise)
    expect(await matched).toBe(4)
    const fallback = Option.None.unwrapOrElse(() => thenable)
    expectTypeOf(fallback).toEqualTypeOf<Promise<number>>()
    expect(fallback).toBeInstanceOf(Promise)
    expect(await fallback).toBe(4)
  })

  it("keeps async source execution after filtering and settling", async () => {
    const source = Option.Some(Promise.resolve(1)).filter(() => false).map(value => value + 1)
    expectTypeOf(source).toEqualTypeOf<Option<number, "async">>()
    expect(source.unwrapOr(2)).toBeInstanceOf(Promise)
    expect(await source.unwrapOr(2)).toBe(2)
    const settled = await source.toPromise()
    expectTypeOf(settled).toEqualTypeOf<Option<number>>()
    expect(settled.unwrapOr(2)).toBe(2)
  })

  it("allows empty dynamic async collections without claiming guaranteed async execution", async () => {
    const collect = (options: AsyncOption<number>[]) => Option.all(...options)
    const empty = collect([])
    expectTypeOf(empty).toEqualTypeOf<Option<number[], "mixed">>()
    expect(empty.unwrap()).toEqual([])
    expect(await collect([Option.Some(Promise.resolve(1))]).unwrap()).toEqual([1])
  })
})

it("types ordered alternatives according to reachable execution paths", async () => {
  const pending = Option.Some(Promise.resolve(2))
  const asynchronous = Option.any(Option.None, pending)
  expectTypeOf(asynchronous).toEqualTypeOf<Option<number, "async">>()
  expect(asynchronous.unwrap()).toBeInstanceOf(Promise)
  expect(await asynchronous.unwrap()).toBe(2)
  const immediate = Option.any(Option.Some(1), pending)
  expectTypeOf(immediate).toEqualTypeOf<Option<number>>()
  expect(immediate.unwrap()).toBe(1)
})
