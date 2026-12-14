import { describe, expect, it } from "bun:test"
import { Result } from "../../src/result.js"

describe("Result settlement", () => {
  it("keeps pending observations immutable and settles independent recovery branches", async () => {
    const source = Result.fromPromise(Promise.resolve(Result.Err("missing")))
    const mapped = source.mapErr(async (error) => `${error}!`)
    const recovered = source.orElse(async () => Result.Ok(7))
    expect(source._tag).toBe("Pending")
    expect(source.isOk()).toBe(false)
    expect(source.isErr()).toBe(false)
    expect((await mapped.toPromise()).unwrapErr()).toBe("missing!")
    expect((await recovered.toPromise()).unwrap()).toBe(7)
    expect(source.isPending()).toBe(true)
    expect((await source.toPromise()).unwrapErr()).toBe("missing")
  })

  it("settles nested validator results and preserves error order", async () => {
    const checked = Result.Ok(3).validate([
      () => Result.fromPromise(Promise.resolve(Result.Err("first"))),
      async () => Result.Err("second"),
    ])
    expect((await checked.toPromise()).unwrapErr()).toEqual(["first", "second"])
  })

  it("runs error effects before the next fluent recovery", async () => {
    const seen: string[] = []
    const recovered = Result.fromPromise(Promise.resolve(Result.Err("bad")))
      .tapErr(async (error) => {
        await Promise.resolve()
        seen.push(error)
      })
      .orElse(() => Result.Ok(seen.join(",")))
    expect((await recovered.toPromise()).unwrap()).toBe("bad")
  })

  it("catches both rejected promises and synchronous throws in async compatibility constructor", async () => {
    const rejected = Result.tryCatch(async () => {
      throw "rejected"
    }, String)
    const thrown = Result.tryAsyncCatch(() => {
      throw "thrown"
    }, String)
    expect((await rejected.toPromise()).unwrapErr()).toBe("rejected")
    expect((await thrown.toPromise()).unwrapErr()).toBe("thrown")
  })

  it("filters resolved values and narrows synchronous values", async () => {
    const narrowed = Result.Ok<string | number>("text").filter(
      (value): value is string => typeof value === "string",
      "not text",
    )
    expect(narrowed.unwrap().toUpperCase()).toBe("TEXT")
    const filtered = Result.Ok(Promise.resolve(2)).filter(
      async (value) => value > 3,
      (value) => `too small: ${value}`,
    )
    expect((await filtered.toPromise()).unwrapErr()).toBe("too small: 2")
  })

  it("settles failure conversions and first-success selection in input order", async () => {
    const failed = Result.fromPromise(Promise.resolve(Result.Err("bad")))
    expect((await failed.toOption().toPromise()).isNone()).toBe(true)
    expect((await failed.flip().toPromise()).unwrap()).toBe("bad")
    const first = Result.any(Result.Ok(Promise.resolve(1)), Result.Ok(2))
    expect((await first.toPromise()).unwrap()).toBe(1)
  })
})
