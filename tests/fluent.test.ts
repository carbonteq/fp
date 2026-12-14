import { expect, expectTypeOf, test } from "bun:test"
import { Flow, Option, plainData, Result } from "@/index.js"
import type {
  AsyncOption,
  AsyncResult,
  MaybeAsyncOption,
  MaybeAsyncResult,
} from "@/index.js"

test("one chain crosses sync, async, container and recovery boundaries", async () => {
  const events: string[] = []
  const value = Option.Some(" 12 ")
    .map((text) => text.trim())
    .flatMap(async (text) => Option.Some(Number(text)))
    .filter((n) => n > 0)
    .toResult("missing")
    .zip(async (id) => ({ id }))
    .flatMap(([id, user]) => Result.Ok(id + user.id))
    .filter(async (n) => n < 20, "too large")
    .tapErr(async (error) => {
      events.push(error)
    })
    .orElse((error) => Result.Ok(error.length))
    .map((length) => length * 2)
  expectTypeOf(value).toEqualTypeOf<Result<number, never, "async">>()
  expect(value.isPending()).toBe(true)
  expect((await value.toPromise()).unwrap()).toBe(18)
  expect(events).toEqual(["too large"])
})

test("pending failure stops each async driver and awaits cleanup", async () => {
  const failed = Result.Ok(1).flatMap(async () => Result.Err("failure"))
  const events: string[] = []
  const result = await Result.asyncGen(async function* () {
    try {
      yield* failed
      events.push("resumed")
    } finally {
      await Promise.resolve()
      events.push("closed")
    }
  })
  expect(result.unwrapErr()).toBe("failure")
  const option = await Option.asyncGenAdapter(async function* ($) {
    try {
      yield* $(failed.toOption())
      events.push("resumed")
    } finally {
      events.push("option closed")
    }
  })
  expect(option.isNone()).toBe(true)
  const flow = await Flow.asyncGen(async function* () {
    yield* failed
    events.push("resumed")
  })
  expect(flow.unwrapErr()).toBe("failure")
  expect(events).toEqual(["closed", "option closed"])
})

test("synchronous early returns close delegated generators exactly once", () => {
  const closed: string[] = []
  Option.gen(function* () {
    try {
      yield* Option.None
    } finally {
      closed.push("option")
    }
  })
  Result.genAdapter(function* ($) {
    try {
      yield* $(Result.Err("stop"))
    } finally {
      closed.push("result")
    }
  })
  expect(closed).toEqual(["option", "result"])
})

test("a thrown mapper rejects the chain and does not change sibling outcomes", async () => {
  const base = Result.Ok(Promise.resolve(2))
  const failure = base.flatMap(() => {
    throw new Error("mapper")
  })
  await expect(failure.toPromise()).rejects.toThrow("mapper")
  expect(await base.map((n) => n + 1).unwrap()).toBe(3)
})

test("constructors check resolved inputs and predicates, not promise truthiness", async () => {
  const missing = Result.fromNullable(Promise.resolve(null), "missing")
  expect((await missing.toPromise()).unwrapErr()).toBe("missing")
  const filtered = Option.fromPredicate(Promise.resolve(2), async (n) => n > 3)
  expect((await filtered.toPromise()).isNone()).toBe(true)
  const denied = Result.fromPredicate(0, async (n) => n > 0, "denied")
  expect((await denied.toPromise()).unwrapErr()).toBe("denied")
  const list = Option.fromNullable(Promise.resolve([1, 2])).innerMap(
    (n) => n + 1,
  )
  expect(await list.unwrap()).toEqual([2, 3])
})

test("ordered selection does not wait for or leak rejections from unused candidates", async () => {
  const stalled = new Promise<number>(() => {})
  const winner = Result.any(Result.Ok(Promise.resolve(1)), Result.Ok(stalled))
  expect(await winner.unwrap()).toBe(1)
  const ignored = Option.Some(Promise.reject(new Error("unused")))
  expect(await Option.any(Option.Some(2), ignored).unwrap()).toBe(2)
})

test("short circuits skip async work without promising an async terminal", () => {
  const skipped = Result.Err("bad").map(async () => 1)
  const recovered = skipped.orElse(() => Result.Ok(2)).unwrap()
  const flipped = skipped.flip().unwrap()
  expectTypeOf(recovered).toEqualTypeOf<number>()
  expectTypeOf(flipped).toEqualTypeOf<string>()
  expect(recovered).toBe(2)
  expect(flipped).toBe("bad")
})

test("uncertain branches expose both terminal modes without interrupting chaining", async () => {
  const run = (input: Result<number, string>) =>
    input
      .map(async (n) => n * 2)
      .orElse(() => Result.Ok(0))
      .map((n) => n + 1)
      .unwrap()
  expectTypeOf(run).returns.toEqualTypeOf<number | Promise<number>>()
  expect(run(Result.Err("missing"))).toBe(1)
  const pending = run(Result.Ok(2))
  expect(pending).toBeInstanceOf(Promise)
  expect(await pending).toBe(5)
})

test("structural thenables and decorated promises expose only normalized promises", async () => {
  const thenable = {
    then(resolve: (n: number) => void) {
      resolve(1)
    },
  }
  const augmented = Object.assign(Promise.resolve(3), { cancel() {} })
  const a = Result.Ok(thenable)
    .map((n) => n + 1)
    .unwrap()
  const b = Option.Some(thenable)
    .map((n) => n + 2)
    .unwrap()
  const c = Result.Ok(augmented).unwrap()
  const d = Option.Some(augmented).unwrap()
  expectTypeOf(a).toEqualTypeOf<Promise<number>>()
  expectTypeOf(b).toEqualTypeOf<Promise<number>>()
  expectTypeOf(c).toEqualTypeOf<Promise<number>>()
  expectTypeOf(d).toEqualTypeOf<Promise<number>>()
  expect(await Promise.all([a, b, c, d])).toEqual([2, 3, 3, 3])
})

test("public aliases accept widened inputs without losing the settlement boundary", async () => {
  const evaluate = (input: MaybeAsyncResult<number, string>) =>
    input.map((n) => n + 1).unwrap()
  const fallback = (input: MaybeAsyncOption<number>) => input.unwrapOr(0)
  const result: AsyncResult<number> = Result.Ok(Promise.resolve(2))
  const option: AsyncOption<number> = Option.Some(Promise.resolve(5))
  expectTypeOf(evaluate).returns.toEqualTypeOf<number | Promise<number>>()
  expectTypeOf(fallback).returns.toEqualTypeOf<number | Promise<number>>()
  expectTypeOf(result).not.toMatchTypeOf<Result<number>>()
  expectTypeOf(option).not.toMatchTypeOf<Option<number>>()
  expect(evaluate(Result.Ok(2))).toBe(3)
  expect(await evaluate(result)).toBe(3)
  expect(fallback(Option.None)).toBe(0)
  expect(await fallback(option)).toBe(5)
})

test("map accepts a union of callbacks without wrapping it in another function", async () => {
  function run(fn: ((n: number) => number) | ((n: number) => Promise<number>)) {
    const option = Option.Some(2)
      .map(fn)
      .map((n) => n + 1)
    const result = Result.Ok(2)
      .map(fn)
      .map((n) => n + 1)
    expectTypeOf(option).toEqualTypeOf<Option<number, "mixed", true>>()
    expectTypeOf(result).toEqualTypeOf<Result<number, never, "mixed">>()
    return [option.unwrap(), result.unwrap()]
  }
  expect(run((n: number) => n * 2)).toEqual([5, 5])
  const pending = run(async (n: number) => n * 3)
  for (const value of pending) expect(value).toBeInstanceOf(Promise)
  expect(await Promise.all(pending)).toEqual([7, 7])
})

test("plainData rejects hidden thenables before constructors or callbacks assimilate them", () => {
  const dto: { label: string } = Object.assign(Promise.resolve(42), {
    label: "ready",
  })
  expect(() => Option.Some(plainData(dto))).toThrow(TypeError)
  expect(() => Result.Ok(plainData(dto))).toThrow(TypeError)
  expect(() =>
    Flow.gen(function* () {
      return plainData(dto)
    }),
  ).toThrow(TypeError)
  expect(() =>
    Result.Ok(1).match({ Ok: () => plainData(dto), Err: () => null }),
  ).toThrow(TypeError)
  const record = { label: "ready", then: "later" }
  expect(plainData(record)).toBe(record)
  const input = { label: "ready" }
  const output = Option.Some(plainData(input))
    .map((item) => item.label)
    .unwrap()
  expectTypeOf(output).toEqualTypeOf<string>()
  expect(output).toBe("ready")
})
