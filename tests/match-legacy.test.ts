import { describe, expect, expectTypeOf, it, mock } from "bun:test"
import { match, matchOpt, matchOption, matchRes, matchResult } from "@/index.js"
import { Option as OldOption } from "@/option.js"
import { Result as OldResult } from "@/result.js"

describe("match legacy wrappers (old Option/Result)", () => {
  it("matchRes handles OldResult.Ok", () => {
    const spy = mock((v: number) => v)
    const r = OldResult.Ok(10)
    const out = matchRes(r, { Ok: spy, Err: () => 0 })
    expect(out).toBe(10)
    expect(spy).toHaveBeenCalledWith(10)
  })

  it("matchRes handles OldResult.Err", () => {
    const spy = mock((e: string) => e)
    const r = OldResult.Err("fail")
    const out = matchRes(r, { Ok: () => "ok", Err: spy })
    expect(out).toBe("fail")
    expect(spy).toHaveBeenCalledWith("fail")
  })

  it("matchResult alias works with OldResult", () => {
    const r = OldResult.Ok(21)
    expect(matchResult(r, { Ok: (v) => v * 2, Err: () => 0 })).toBe(42)
  })

  it("matchOpt handles OldOption.Some", () => {
    const spy = mock((v: number) => v)
    const o = OldOption.Some(5)
    const out = matchOpt(o, { Some: spy, None: () => 0 })
    expect(out).toBe(5)
    expect(spy).toHaveBeenCalledWith(5)
  })

  it("matchOpt handles OldOption.None", () => {
    const spy = mock(() => 7)
    const o = OldOption.None as OldOption<number>
    const out = matchOpt(o, { Some: () => 0, None: spy })
    expect(out).toBe(7)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("matchOption alias works with OldOption", () => {
    const o = OldOption.Some(3)
    expect(matchOption(o, { Some: (v) => v + 1, None: () => 0 })).toBe(4)
  })

  it("match() rejects Promise-like inner values at runtime", () => {
    const asyncSome = OldOption.Some(Promise.resolve(1)) as unknown as {
      readonly _tag: string
    }

    expect(() => match(asyncSome)).toThrow(
      "match() does not support Promise-like inner values",
    )
  })

  it("keeps skipped async callbacks synchronous", () => {
    const skipped = mock(async (_value: never) => 99)
    const error = matchRes(OldResult.Err("failure"), {
      Ok: skipped,
      Err: (value) => value.length,
    })
    const none = matchOpt(OldOption.None, {
      Some: skipped,
      None: () => 7,
    })
    const some = matchOpt(OldOption.Some(5), {
      Some: (value) => value * 2,
      None: async () => 0,
    })
    const ok = matchRes(OldResult.Ok(3), {
      Ok: (value) => value + 1,
      Err: async () => 0,
    })
    expectTypeOf(error).toEqualTypeOf<number>()
    expectTypeOf(none).toEqualTypeOf<number>()
    expectTypeOf(some).toEqualTypeOf<number>()
    expectTypeOf(ok).toEqualTypeOf<number>()
    expect([error, none, some, ok]).toEqual([7, 7, 10, 4])
    expect(skipped).not.toHaveBeenCalled()
  })

  it("does not promote a failure just because an upstream mapper was async", () => {
    const option = matchOpt(
      OldOption.None.map(async () => 1),
      {
        Some: (value) => value,
        None: () => 0,
      },
    )
    const result = matchRes(
      OldResult.Err("bad").map(async () => 1),
      {
        Ok: (value) => value,
        Err: () => 0,
      },
    )
    expectTypeOf(option).toEqualTypeOf<number>()
    expectTypeOf(result).toEqualTypeOf<number>()
    expect(option).toBe(0)
    expect(result).toBe(0)
  })

  it("types selected async handlers and async sources as promises", async () => {
    const some = matchOpt(OldOption.Some(5), {
      Some: async (value) => value * 2,
      None: () => "none",
    })
    const error = matchRes(OldResult.Err("failure"), {
      Ok: () => 0,
      Err: async (value) => value.length,
    })
    const pending = matchRes(OldResult.Ok(Promise.resolve(3)), {
      Ok: (value) => value + 1,
      Err: () => "error",
    })
    expectTypeOf(some).toEqualTypeOf<Promise<number>>()
    expectTypeOf(error).toEqualTypeOf<Promise<number>>()
    expectTypeOf(pending).toEqualTypeOf<Promise<number>>()
    expect(await some).toBe(10)
    expect(await error).toBe(7)
    expect(await pending).toBe(4)
  })

  it("normalizes structural thenables and decorated promise handlers", async () => {
    const promise = Promise.resolve(6)
    const thenable: PromiseLike<number> = { then: promise.then.bind(promise) }
    const decorated = Object.assign(Promise.resolve(8), { label: "value" })
    const output = matchOpt(OldOption.Some(1), {
      Some: () => thenable,
      None: () => 0,
    })
    const result = matchRes(OldResult.Ok(1), {
      Ok: () => decorated,
      Err: () => 0,
    })
    expectTypeOf(output).toEqualTypeOf<Promise<number>>()
    expectTypeOf(result).toEqualTypeOf<Promise<number>>()
    expect(output).toBeInstanceOf(Promise)
    expect(result).toBeInstanceOf(Promise)
    expect(await output).toBe(6)
    expect(await result).toBe(8)
  })

  it("preserves mixed handler and source execution", async () => {
    const result: OldResult<number, string> = OldResult.Ok<number, string>(3)
    const output = matchRes(result, {
      Ok: async (value) => value + 1,
      Err: (value) => value.length,
    })
    const option: OldOption<number> = OldOption.Some(4)
    const optional = matchOpt(option, {
      Some: async (value) => value * 2,
      None: () => 0,
    })
    const mixed = result.map(async (value) => value * 2)
    const fromMixed = matchRes(mixed, {
      Ok: (value) => value + 1,
      Err: (value) => value.length,
    })
    expectTypeOf(output).toEqualTypeOf<number | Promise<number>>()
    expectTypeOf(optional).toEqualTypeOf<number | Promise<number>>()
    expectTypeOf(fromMixed).toEqualTypeOf<number | Promise<number>>()
    expect(await output).toBe(4)
    expect(await optional).toBe(8)
    expect(await fromMixed).toBe(7)
  })

  it("requires settlement before building a matcher for mixed input", async () => {
    const source: OldResult<number, string> = OldResult.Ok<number, string>(3)
    const mixed = source.map(async (value) => value * 2)
    // @ts-expect-error Mixed execution can contain pending state.
    expect(() => match(mixed)).toThrow(TypeError)
    const settled = await mixed.toPromise()
    expect(
      match(settled)
        .with("Ok", (value) => value)
        .with("Err", () => 0)
        .exhaustive(),
    ).toBe(6)
    expect(
      match(OldOption.None)
        .with("Some", () => 1)
        .with("None", () => 0)
        .exhaustive(),
    ).toBe(0)
    expect(
      match(OldResult.Ok(2))
        .with("Ok", (value) => value)
        .with("Err", () => 0)
        .exhaustive(),
    ).toBe(2)
  })
})
