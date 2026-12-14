import { describe, expect, expectTypeOf, it, mock } from "bun:test"
import { UnwrappedErrWithOk, UnwrappedOkWithErr } from "@/errors"
import { type Option, UnwrappedNone } from "@/option.js"
import { Result } from "@/result.js"

class DummyError extends Error {
  constructor() {
    super("dummyErr")
    this.name = "DummyError"
  }
}

describe("Result.toOption", () => {
  it("preserves pending Err and skips success mappers before and after settlement", async () => {
    const { promise, resolve } = Promise.withResolvers<Result<number, Error>>()
    const source = Result.fromPromise(promise)
    const converted = source.toOption()
    const mapper = mock((value: number) => value * 2)
    const mapped = converted.map(mapper)
    expectTypeOf(converted).toEqualTypeOf<Option<number, "async">>()
    const unwrapRejection = converted.unwrap().catch((reason: unknown) => reason)

    resolve(Result.Err(new Error("failed")))
    expect((await converted.toPromise()).isNone()).toBe(true)
    expect(await unwrapRejection).toBeInstanceOf(UnwrappedNone)
    expect(await converted.safeUnwrap()).toBeNull()
    expect((await mapped.toPromise()).isNone()).toBe(true)
    expect(mapper).not.toHaveBeenCalled()
    expect((await source.toOption().toPromise()).isNone()).toBe(true)
  })

  it("preserves pending successes, including null and undefined", async () => {
    for (const value of [42, null, undefined]) {
      const { promise, resolve } =
        Promise.withResolvers<Result<typeof value, string>>()
      const source = Result.fromPromise(promise)
      const converted = source.toOption()
      resolve(Result.Ok(value))
      const settled = await converted.toPromise()
      expect(settled.isSome()).toBe(true)
      expect(settled.unwrap()).toBe(value)
      expect(await converted.unwrap()).toBe(value)
      expect((await source.toOption().toPromise()).unwrap()).toBe(value)
    }
  })

  it("propagates rejected payloads unchanged", async () => {
    const error = new Error("rejected")
    const converted = Result.Ok(Promise.reject(error)).toOption()
    await expect(converted.toPromise()).rejects.toBe(error)
    await expect(converted.unwrap()).rejects.toBe(error)
  })

  it("keeps synchronous conversions synchronous", () => {
    expect(Result.Ok(undefined).toOption().unwrap()).toBeUndefined()
    expect(Result.Ok(null).toOption().unwrap()).toBeNull()
    expect(Result.Err("failed").toOption().isNone()).toBe(true)
  })
})

describe("Result construction", () => {
  it("ok result", () => {
    const r = Result.Ok("dummy")

    expect(r.toString()).toBe("Result::Ok<dummy>")
  })

  it("err result", () => {
    const r = Result.Err(new DummyError())

    expect(r.toString()).toBe("Result::Err<DummyError: dummyErr>")
  })
})

describe("unwrapping value from result", () => {
  it("on Ok should be...ok", () => {
    const r = Result.Ok(42)

    expect(r.unwrap()).toBe(42)
  })

  it("on Err should throw an error", () => {
    const r = Result.Err(new DummyError())

    expect(() => r.unwrap()).toThrow(DummyError)
  })

  it("on non-Error Err val should throw UnwrappedOkWithErr", () => {
    const r = Result.Err(3)

    expect(() => r.unwrap()).toThrow(UnwrappedOkWithErr)
  })
})

describe("unwrapping error from result", () => {
  it("on Err should be...ok", () => {
    const r = Result.Err(42)

    expect(r.unwrapErr()).toBe(42)
  })

  it("on Ok should throw UnwrappedErrWithOk", () => {
    const r = Result.Ok(3)

    expect(() => r.unwrapErr()).toThrow(UnwrappedErrWithOk)
  })
})

describe("unwrapping value from result safetly", () => {
  it("on Ok should return a non null value", () => {
    const r = Result.Ok(42)

    expect(r.safeUnwrap()).toBe(42)
  })

  it("on Err should return null", () => {
    const r = Result.Err(new DummyError())

    expect(r.safeUnwrap()).toBeNull()
  })
})

describe.skip("unwrapping err from result safetly", () => {
  // it("on Err should return a non null value", () => {
  //   const r = Result.Err(42);
  //   assert.strictEqual(r.safeUnwrapErr(), 42);
  // });
  // it("on Ok should return null", () => {
  //   const r = Result.Ok(91);
  //   assert.strictEqual(r.safeUnwrapErr(), null);
  // });
})

// ============================================================================
// Type Inference Tests (compile-time only, verified by `bun run tc`)
// ============================================================================

class ErrorA extends Error {
  readonly _tag = "ErrorA" as const
}
class ErrorB extends Error {
  readonly _tag = "ErrorB" as const
}
class ErrorC extends Error {
  readonly _tag = "ErrorC" as const
}

describe("Result type inference", () => {
  describe("construction", () => {
    it("should correctly type Ok and Err constructors", () => {
      // Result.Ok<T, E=never> creates Result<T, E>
      expectTypeOf(Result.Ok(42)).toEqualTypeOf<Result<number, never>>()
      expectTypeOf(Result.Ok("hello")).toEqualTypeOf<Result<string, never>>()

      // Result.Err<E, T=never> creates Result<T, E>
      expectTypeOf(Result.Err(new DummyError())).toEqualTypeOf<
        Result<never, DummyError>
      >()
      expectTypeOf(Result.Err("error string")).toEqualTypeOf<
        Result<never, string>
      >()

      // Explicit type parameters
      expectTypeOf(Result.Ok<string, Error>("val")).toEqualTypeOf<
        Result<string, Error>
      >()
      expectTypeOf(Result.Err<Error, number>(new Error())).toEqualTypeOf<
        Result<number, Error>
      >()
    })
  })

  describe("type guards", () => {
    it("should narrow types with isOk and isErr", () => {
      const r: Result<number, Error> = Result.Ok(42)

      if (r.isOk()) {
        // After isOk(), type should be Result<number, never>
        expectTypeOf(r).toEqualTypeOf<Result<number, never>>()
      }

      if (r.isErr()) {
        // After isErr(), type should be Result<never, Error>
        expectTypeOf(r).toEqualTypeOf<Result<never, Error>>()
      }
    })
  })

  describe("unwrapping", () => {
    it("should return correct types for sync unwrap methods", () => {
      const okResult = Result.Ok<number, Error>(42)
      const errResult = Result.Err<Error, number>(new Error())

      // unwrap() returns T
      expectTypeOf(okResult.unwrap()).toEqualTypeOf<number>()

      // unwrapErr() returns E
      expectTypeOf(errResult.unwrapErr()).toEqualTypeOf<Error>()

      // safeUnwrap() returns T | null
      expectTypeOf(okResult.safeUnwrap()).toEqualTypeOf<number | null>()

      // unwrapOr(default) returns T
      expectTypeOf(okResult.unwrapOr(0)).toEqualTypeOf<number>()

      // unwrapOrElse(fn) returns T
      expectTypeOf(okResult.unwrapOrElse(() => 0)).toEqualTypeOf<number>()
    })

    it("should return Promise for async unwrap variants", () => {
      const asyncResult = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      // unwrap() on Promise value returns Promise<T>
      expectTypeOf(asyncResult.unwrap()).toEqualTypeOf<Promise<number>>()

      // Pending and synchronous failure branches have different terminal modes.
      expectTypeOf(asyncResult.safeUnwrap()).toEqualTypeOf<
        Promise<number | null>
      >()

      expectTypeOf(asyncResult.unwrapOr(0)).toEqualTypeOf<
        Promise<number>
      >()

      expectTypeOf(asyncResult.unwrapOrElse(() => 0)).toEqualTypeOf<
        Promise<number>
      >()
    })
  })

  describe("transformations", () => {
    it("should correctly type map with sync mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Sync mapper: Result<U, E>
      expectTypeOf(r.map((n) => n.toString())).toEqualTypeOf<
        Result<string, Error>
      >()
    })

    it("should correctly type map with async mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Async mapper: Result<Promise<U>, E>
      expectTypeOf(r.map(async (n) => n.toString())).toEqualTypeOf<
        Result<string, Error, "mixed">
      >()
    })

    it("should correctly type map on async Result with sync mapper", () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      // Sync mapper on Promise<T>: Result<Promise<U>, E>
      expectTypeOf(r.map((n) => n.toString())).toEqualTypeOf<
        Result<string, Error, "async">
      >()
    })

    it("should correctly type map on async Result with async mapper", () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      // Async mapper on Promise<T>: Result<Promise<U>, E>
      expectTypeOf(r.map(async (n) => n.toString())).toEqualTypeOf<
        Result<string, Error, "async">
      >()
    })

    it("should correctly type mapErr", () => {
      const r = Result.Ok<number, Error>(42)

      // mapErr transforms E -> E2
      expectTypeOf(r.mapErr((e) => e.message)).toEqualTypeOf<
        Result<number, string>
      >()
    })

    it("should correctly type flatMap with sync mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Sync flatMap: Result<U, E | E2>
      expectTypeOf(
        r.flatMap((n) => Result.Ok<string, TypeError>(n.toString())),
      ).toEqualTypeOf<Result<string, Error | TypeError>>()
    })

    it("should correctly type flatMap with async mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Async flatMap: Result<Promise<U>, E | E2>
      expectTypeOf(
        r.flatMap(async (n) => Result.Ok<string, TypeError>(n.toString())),
      ).toEqualTypeOf<Result<string, Error | TypeError, "mixed">>()
    })

    it("should correctly type flatMap on async Result", () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      // flatMap on Promise<T>: Result<Promise<U>, E | E2>
      expectTypeOf(
        r.flatMap((n) => Result.Ok<string, TypeError>(n.toString())),
      ).toEqualTypeOf<Result<string, Error | TypeError, "async">>()
    })

    it("should correctly type mapBoth", () => {
      const r = Result.Ok<number, Error>(42)

      expectTypeOf(
        r.mapBoth(
          (n) => n.toString(),
          (e) => e.message,
        ),
      ).toEqualTypeOf<Result<string, string>>()
    })

    it("should correctly type mapBoth with async mapper on sync Result", () => {
      const r = Result.Ok<number, Error>(42)

      const mapped: Result<string, string, "mixed"> = r.mapBoth(
        async (n) => n.toString(),
        (e) => e.message,
      )

      expectTypeOf(mapped).toEqualTypeOf<Result<string, string, "mixed">>()
    })

    it("should correctly type mapBoth on async Result", () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      const mapped: Result<string, string, "async"> = r.mapBoth(
        (n) => n.toString(),
        (e) => e.message,
      )

      expectTypeOf(mapped).toEqualTypeOf<Result<string, string, "async">>()
    })

    it("should correctly type mapBoth with async mapper on async Result", () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      const mapped: Result<string, string, "async"> = r.mapBoth(
        async (n) => n.toString(),
        (e) => e.message,
      )

      expectTypeOf(mapped).toEqualTypeOf<Result<string, string, "async">>()
    })
  })

  describe("zip operations", () => {
    it("should correctly type zip with sync mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Sync zip: Result<[T, U], E>
      expectTypeOf(r.zip((n) => n.toString())).toEqualTypeOf<
        Result<[number, string], Error>
      >()
    })

    it("should correctly type zip with async mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Async zip: Result<Promise<[T, U]>, E>
      expectTypeOf(r.zip(async (n) => n.toString())).toEqualTypeOf<
        Result<[number, string], Error, "mixed">
      >()
    })

    it("should correctly type zip on async Result", () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))

      // Sync zip on Promise<T>: Result<Promise<[T, U]>, E>
      expectTypeOf(r.zip((n) => n.toString())).toEqualTypeOf<
        Result<[number, string], Error, "async">
      >()
    })

    it("should correctly type flatZip with sync mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Sync flatZip: Result<[T, U], E | E2>
      expectTypeOf(
        r.flatZip((n) => Result.Ok<string, TypeError>(n.toString())),
      ).toEqualTypeOf<Result<[number, string], Error | TypeError>>()
    })

    it("should correctly type flatZip with async mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Async flatZip: Result<Promise<[T, U]>, E | E2>
      expectTypeOf(
        r.flatZip(async (n) => Result.Ok<string, TypeError>(n.toString())),
      ).toEqualTypeOf<Result<[number, string], Error | TypeError, "mixed">>()
    })

    it("should correctly type zipErr with sync mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // zipErr: Result<T, E | E2> (retains original value type)
      expectTypeOf(
        r.zipErr((_n) => Result.Ok<undefined, TypeError>(undefined)),
      ).toEqualTypeOf<Result<number, Error | TypeError>>()
    })

    it("should correctly type zipErr with async mapper", () => {
      const r = Result.Ok<number, Error>(42)

      // Async zipErr: Result<Promise<T>, E | E2>
      expectTypeOf(
        r.zipErr(async (_n) => Result.Ok<void, TypeError>(undefined)),
      ).toEqualTypeOf<Result<number, Error | TypeError, "mixed">>()
    })
  })

  describe("pattern matching", () => {
    it("should correctly type match with same return types", () => {
      const r = Result.Ok<number, Error>(42)

      // match returns U (the return type of both branches)
      expectTypeOf(
        r.match({
          Ok: (n) => n.toString(),
          Err: (e) => e.message,
        }),
      ).toEqualTypeOf<string>()
    })

    it("should correctly type match returning numbers", () => {
      const r = Result.Ok<number, Error>(42)

      // match can return numeric types
      expectTypeOf(
        r.match({
          Ok: (n) => n * 2,
          Err: () => -1,
        }),
      ).toEqualTypeOf<number>()
    })

    it("should correctly type match returning booleans", () => {
      const r = Result.Ok<number, Error>(42)

      expectTypeOf(
        r.match({
          Ok: () => true,
          Err: () => false,
        }),
      ).toEqualTypeOf<boolean>()
    })
  })

  describe("static methods", () => {
    it("should correctly type fromNullable", () => {
      const val: string | null = "hello"
      expectTypeOf(Result.fromNullable(val, new Error())).toEqualTypeOf<
        Result<string, Error>
      >()
    })

    it("should correctly type fromPredicate", () => {
      expectTypeOf(
        Result.fromPredicate(42, (n) => n > 0, new Error()),
      ).toEqualTypeOf<Result<number, Error>>()
    })

    it("should correctly type tryCatch without error mapper", () => {
      expectTypeOf(Result.tryCatch(() => 42)).toEqualTypeOf<
        Result<number, unknown>
      >()
    })

    it("should correctly type tryCatch with error mapper", () => {
      expectTypeOf(
        Result.tryCatch(
          () => 42,
          (e) => new Error(String(e)),
        ),
      ).toEqualTypeOf<Result<number, Error>>()
    })

    it("should correctly type tryAsyncCatch", () => {
      expectTypeOf(Result.tryAsyncCatch(async () => 42)).toEqualTypeOf<
        Result<number, unknown, "async">
      >()
    })

    it("should correctly type all", () => {
      const r1 = Result.Ok<number, Error>(1)
      const r2 = Result.Ok<string, TypeError>("hello")

      // all combines into tuple, errors become union array
      expectTypeOf(Result.all(r1, r2)).toEqualTypeOf<
        Result<[number, string], (Error | TypeError)[]>
      >()
    })

    it("should correctly type any", () => {
      const r1 = Result.Ok<number, Error>(1)
      const r2 = Result.Ok<number, Error>(2)

      // any returns first Ok type, collects errors into array
      expectTypeOf(Result.any(r1, r2)).toEqualTypeOf<Result<number, Error[]>>()
    })

    it("selects pending successes before later synchronous candidates without waiting for suffixes", async () => {
      const { promise: first, resolve } = Promise.withResolvers<number>()
      const selected = Result.any(
        Result.Ok(first),
        Result.Ok(2),
        Result.Ok(new Promise<number>(() => {})),
      )
      resolve(1)
      expect(await selected.unwrap()).toBe(1)
    })

    it("selects a later synchronous candidate after pending failure", async () => {
      const { promise, resolve } = Promise.withResolvers<Result<number, string>>()
      const first = Result.fromPromise(promise)
      const selected = Result.any(first, Result.Ok(2))
      resolve(Result.Err("first"))
      expect(await selected.unwrap()).toBe(2)
    })

    it("collects synchronous and pending failures in original input order", async () => {
      const { promise, resolve } = Promise.withResolvers<Result<number, string>>()
      const first = Result.fromPromise(promise)
      const selected = Result.any(first, Result.Err("second"), Result.fromPromise(Promise.resolve(Result.Err<string, number>("third"))))
      const settled = selected.unwrap().then(
        () => undefined,
        () => undefined,
      )
      resolve(Result.Err("first"))
      await settled
      expect(await selected.unwrapErr()).toEqual(["first", "second", "third"])
    })

    it("preserves an encountered raw rejection and observes suffix rejections", async () => {
      const reason = new Error("raw")
      const { promise: first, reject } = Promise.withResolvers<number>()
      const selected = Result.any(Result.Ok(first), Result.Ok(Promise.reject(new Error("suffix"))))
      const outcome = Promise.resolve(selected.unwrap()).then(
        () => undefined,
        (error) => error,
      )
      reject(reason)
      expect(await outcome).toBe(reason)
    })

    it("keeps the synchronous fast path", () => {
      const first = Result.Ok(1)
      const selected = Result.any(first, Result.Ok(2))
      expectTypeOf(selected).toEqualTypeOf<Result<number, never[]>>()
      expect(selected.isPending()).toBeFalse()
      expect(selected.isOk()).toBeTrue()
      expect(selected.unwrap()).toBe(1)
    })

    it("should correctly type fromPromise", () => {
      const promiseResult = Promise.resolve(Result.Ok<number, Error>(42))
      expectTypeOf(Result.fromPromise(promiseResult)).toEqualTypeOf<
        Result<number, Error, "async">
      >()
    })
  })

  describe("complex chains", () => {
    it("should correctly type chained map and flatMap", () => {
      const r = Result.Ok<number, Error>(42)

      // Chain: map -> flatMap
      const chained = r
        .map((n) => n * 2)
        .flatMap((n) => Result.Ok<string, TypeError>(n.toString()))

      expectTypeOf(chained).toEqualTypeOf<Result<string, Error | TypeError>>()
    })

    it("should correctly type chained transformations with zip", () => {
      const r = Result.Ok<number, Error>(42)

      // Chain: map -> flatMap -> zip
      const chained = r
        .map((n) => n * 2)
        .flatMap((n) => Result.Ok<string, TypeError>(n.toString()))
        .zip((s) => s.length)

      expectTypeOf(chained).toEqualTypeOf<
        Result<[string, number], Error | TypeError>
      >()
    })

    it("should correctly type async chains with map", async () => {
      const r = Result.Ok<number, Error>(42)

      // Chain with async in the middle
      const chained = r.map(async (n) => n * 2).map((n) => n.toString())

      expectTypeOf(chained).toEqualTypeOf<Result<string, Error, "mixed">>()

      // After toPromise
      const resolved = await chained.toPromise()
      expectTypeOf(resolved).toEqualTypeOf<Result<string, Error>>()
    })

    it("should accumulate error types through flatMap chain", () => {
      const r = Result.Ok<number, ErrorA>(42)
      const chained = r
        .flatMap((n) => Result.Ok<string, ErrorB>(n.toString()))
        .flatMap((s) => Result.Ok<boolean, ErrorC>(s.length > 0))

      expectTypeOf(chained).toEqualTypeOf<
        Result<boolean, ErrorA | ErrorB | ErrorC>
      >()
    })

    it("should correctly type branching computations", () => {
      const r = Result.Ok<number, Error>(42)

      const branch1 = r.map((n) => n * 2)
      const branch2 = r.flatMap((n) =>
        Result.Ok<string, TypeError>(n.toString()),
      )
      const branch3 = r.zip((n) => n.toString())

      expectTypeOf(branch1).toEqualTypeOf<Result<number, Error>>()
      expectTypeOf(branch2).toEqualTypeOf<Result<string, Error | TypeError>>()
      expectTypeOf(branch3).toEqualTypeOf<Result<[number, string], Error>>()
    })

    it("should correctly type async flatZip chains", async () => {
      const r = Result.Ok<number, Error>(42)

      const chained = r
        .flatZip(async (n) => Result.Ok<string, TypeError>(n.toString()))
        .map(([num, str]) => `${num}: ${str}`)

      expectTypeOf(chained).toEqualTypeOf<
        Result<string, Error | TypeError, "mixed">
      >()
    })
  })

  describe("conversions", () => {
    it("should correctly type toOption", () => {
      const r = Result.Ok<number, Error>(42)
      expectTypeOf(r.toOption()).toEqualTypeOf<Option<number>>()
    })

    it("should correctly type toPromise", async () => {
      const r = Result.Ok<Promise<number>, Error>(Promise.resolve(42))
      expectTypeOf(r.toPromise()).toEqualTypeOf<
        Promise<Result<number, Error>>
      >()
    })

    it("should correctly type flip", () => {
      const r = Result.Ok<number, Error>(42)
      expectTypeOf(r.flip()).toEqualTypeOf<Result<Error, number>>()
    })

    it("should correctly type orElse", () => {
      const r = Result.Err<Error, number>(new Error())
      expectTypeOf(
        r.orElse((_e) => Result.Ok<string, TypeError>("fallback")),
      ).toEqualTypeOf<Result<number | string, TypeError>>()
    })

    it("accounts for erased returns in void success effects", () => {
      const r = Result.Ok<number, Error>(42)
      const sideEffect = mock((_n: number) => {})

      expectTypeOf(r.tap(sideEffect)).toEqualTypeOf<Result<number, Error, "mixed">>()
      expect(sideEffect).toHaveBeenCalledWith(42)
    })

    it("accounts for erased returns in void error effects", () => {
      const r = Result.Ok<number, Error>(42)
      const sideEffect = mock((_e: Error) => {})

      expectTypeOf(r.tapErr(sideEffect)).toEqualTypeOf<Result<number, Error, "mixed">>()
      expect(sideEffect).not.toHaveBeenCalled()
    })

    it("should correctly type innerMap", () => {
      const r = Result.Ok<number[], Error>([1, 2, 3])
      expectTypeOf(r.innerMap((n) => n.toString())).toEqualTypeOf<
        Result<string[], Error>
      >()
    })
  })

  describe("validate", () => {
    it("should correctly type validate with sync validators", () => {
      const r = Result.Ok<number, Error>(42)

      const validated = r.validate([
        (n) => Result.Ok<boolean, ErrorA>(n > 0),
        (n) => Result.Ok<boolean, ErrorB>(n < 100),
      ])

      expectTypeOf(validated).toEqualTypeOf<
        Result<number, Error | (ErrorA | ErrorB)[]>
      >()
    })

    it("should correctly type validate with async validators", () => {
      const r = Result.Ok<number, Error>(42)

      const validated = r.validate([
        async (n) => Result.Ok<boolean, ErrorA>(n > 0),
        async (n) => Result.Ok<boolean, ErrorB>(n < 100),
      ])

      expectTypeOf(validated).toEqualTypeOf<
        Result<number, Error | (ErrorA | ErrorB)[], "mixed">
      >()
    })
  })
})
