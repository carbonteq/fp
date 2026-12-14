import { setImmediate } from "node:timers/promises"
import { expect, expectTypeOf, test } from "bun:test"
import { Flow, Option, plainData, Result, match, P } from "@/index.js"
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

test("a throwing validator does not leak earlier rejected work", async () => {
  const first = new Error("async")
  const second = new Error("sync")
  const validators = [
    async () => {
      throw first
    },
    () => {
      throw second
    },
  ]
  expect(() => Result.Ok(1).validate(validators)).toThrow(second)
  await expect(
    Result.Ok(Promise.resolve(1)).validate(validators).toPromise(),
  ).rejects.toBe(second)
  // Give unhandled rejections a turn to surface in the test runner.
  await setImmediate()
})

test("short circuits drive yielded cleanup to completion and retain the original failure", async () => {
  const events: number[] = []
  const sync = Flow.gen(function* () {
    try {
      yield* Result.Err("stop")
    } finally {
      events.push(yield* Result.Ok(1))
      events.push(yield* Option.Some(2))
    }
  })
  expect(sync.unwrapErr()).toBe("stop")
  const asyncResult = await Flow.asyncGenAdapter(async function* ($) {
    try {
      yield* $(Result.Err("stop"))
    } finally {
      events.push(yield* $(Result.Ok(Promise.resolve(3))))
      events.push(yield* $(Promise.resolve(Option.Some(4))))
    }
  })
  expect(asyncResult.unwrapErr()).toBe("stop")
  const option = Option.gen(function* () {
    try {
      yield* Option.None
    } finally {
      events.push(yield* Option.Some(5))
    }
  })
  expect(option.isNone()).toBe(true)
  const result = await Result.asyncGen(async function* () {
    try {
      yield* Result.Err("original")
    } finally {
      events.push(yield* Result.Ok(Promise.resolve(6)))
    }
  })
  expect(result.unwrapErr()).toBe("original")
  expect(events).toEqual([1, 2, 3, 4, 5, 6])
})

test("void callback annotations cannot guarantee synchronous effects", async () => {
  const seen: number[] = []
  const effect: (n: number) => void = async (n) => {
    seen.push(await Promise.resolve(n))
  }
  const left = Result.Ok(1).tap(effect).unwrap()
  const right = Option.Some(2).tap(effect).unwrap()
  const error = Result.Err(3).tapErr(effect).unwrapErr()
  expectTypeOf(left).toEqualTypeOf<number | Promise<number>>()
  expectTypeOf(right).toEqualTypeOf<number | Promise<number>>()
  expectTypeOf(error).toEqualTypeOf<number | Promise<number>>()
  expect(left).toBeInstanceOf(Promise)
  expect(right).toBeInstanceOf(Promise)
  expect(error).toBeInstanceOf(Promise)
  expect(await Promise.all([left, right, error])).toEqual([1, 2, 3])
  expect(seen).toEqual([1, 2, 3])
  expectTypeOf(
    Result.Ok(4)
      .tap(() => undefined)
      .unwrap(),
  ).toEqualTypeOf<number>()
})

test("dynamic patterns require a fallback even if their type includes all tags", () => {
  function run(tag: "Ok" | "Err") {
    const input = Result.Ok<number, string>(1)
    const byName = match(input).with(tag, () => "matched")
    const byPattern = match(input).with(
      tag === "Ok" ? P.Ok() : P.Err(),
      () => "matched",
    )
    if (false) {
      // @ts-expect-error Only one of the two cases was registered.
      byName.exhaustive()
      // @ts-expect-error Pattern objects have the same coverage rule.
      byPattern.exhaustive()
    }
    return [
      byName.otherwise(() => "fallback"),
      byPattern.otherwise(() => "fallback"),
    ]
  }
  expect(run("Err")).toEqual(["fallback", "fallback"])
  expect(run("Ok")).toEqual(["matched", "matched"])
})

test("literal underscore tags do not act as wildcard patterns", () => {
  type Event = { _tag: "_"; special: string } | { _tag: "other"; other: number }
  const run = (event: Event) =>
    match(event)
      .with("_", (item) => item.special.toUpperCase())
      .with(P._, (item) => item._tag)
      .exhaustive()
  expect(run({ _tag: "other", other: 1 })).toBe("other")
  expect(run({ _tag: "_", special: "ok" })).toBe("OK")
})

test("innerMap requires a mapper for all possible array elements", () => {
  function format(items: number[] | string[]) {
    const source = Option.Some(items)
    if (false) {
      // @ts-expect-error The input might contain strings.
      source.innerMap((n: number) => n.toFixed())
      const scalarOrArray = (value: number[] | string) =>
        // @ts-expect-error The input might not be an array.
        Option.Some(value).innerMap((n: number) => n.toFixed())
    }
    return source.innerMap((item) => item.toString()).unwrap()
  }
  expect(format(["x"])).toEqual(["x"])
  expect(format([1])).toEqual(["1"])
})

test("map remains callable on inferred unions of container branches and modes", async () => {
  function run(flag: boolean) {
    const result = flag ? Result.Ok(1) : Result.Err("missing")
    const option = flag ? Option.Some(1) : Option.None
    const mixedResult = flag ? Result.Ok(2) : Result.Ok(Promise.resolve(3))
    const mixedOption = flag ? Option.Some(2) : Option.Some(Promise.resolve(3))
    const add = (n: number) => n + 1
    return [
      result.map(add).unwrapOr(0),
      option.map(add).unwrapOr(0),
      mixedResult.map(add).unwrap(),
      mixedOption.map(add).unwrap(),
    ]
  }
  expect(run(true)).toEqual([2, 2, 3, 3])
  expect(await Promise.all(run(false))).toEqual([0, 0, 4, 4])
})

test("an unrelated final overload cannot dictate a mapper's result", async () => {
  function identity(n: number): number
  function identity(n: string): string
  function identity(n: number | string) {
    return n
  }
  function convert(n: number): Promise<number>
  function convert(s: string): string
  function convert(value: number | string) {
    return typeof value === "number" ? Promise.resolve(value + 1) : value
  }
  if (false) {
    // @ts-expect-error The numeric overload cannot produce a string.
    const result: string = Result.Ok(1).map(identity).unwrap()
    // @ts-expect-error The numeric overload cannot produce a string.
    const option: string = Option.Some(1).map(identity).unwrap()
    // @ts-expect-error The numeric overload is asynchronous, not a string.
    Result.Ok(1).map(convert).unwrap().toUpperCase()
    // @ts-expect-error The numeric overload is asynchronous, not a string.
    Option.Some(1).map(convert).unwrap().toUpperCase()
  }
  expect(Result.Ok(1).map<number>(identity).unwrap()).toBe(1)
  expect(
    Option.Some(1)
      .map((n) => identity(n))
      .unwrap(),
  ).toBe(1)
  const pending = Result.Ok(1)
    .map((n) => convert(n))
    .unwrap()
  expectTypeOf(pending).toEqualTypeOf<Promise<number>>()
  expect(await pending).toBe(2)
  expect(await Option.Some(1).map<Promise<number>>(convert).unwrap()).toBe(2)
})

test("rejected cleanup effects unwind nested finally blocks", async () => {
  const failure = new Error("cleanup")
  const events: string[] = []
  const direct = Result.asyncGen(async function* () {
    try {
      yield* Result.Err("stop")
    } finally {
      try {
        yield* Result.Ok(Promise.reject(failure))
      } finally {
        events.push(yield* Result.Ok(Promise.resolve("direct")))
      }
    }
  })
  expect((await direct).unwrapErr()).toBe("stop")
  const adapted = Flow.asyncGenAdapter(async function* ($) {
    try {
      yield* $(Result.Err("stop"))
    } finally {
      try {
        yield* $(Result.Ok(Promise.reject(failure)))
      } finally {
        events.push("adapter")
      }
    }
  })
  expect((await adapted).unwrapErr()).toBe("stop")
  expect(events).toEqual(["direct", "adapter"])
})

test("an open template tag requires a fallback, unlike a finite set of tags", () => {
  type Event = { _tag: `user:${string}` }
  function run(event: Event, tag: Event["_tag"]) {
    const builder = match(event).with(tag, () => "hit")
    // @ts-expect-error One registered string cannot cover an open template.
    const incomplete = () => builder.exhaustive()
    return builder.otherwise(() => "miss")
  }
  expect(run({ _tag: "user:deleted" }, "user:created")).toBe("miss")
  expect(run({ _tag: "user:created" }, "user:created")).toBe("hit")
  function finite(event: { _tag: `user:${"created" | "deleted"}` }) {
    return match(event)
      .with("user:created", () => 1)
      .with("user:deleted", () => 2)
      .exhaustive()
  }
  expect(finite({ _tag: "user:deleted" })).toBe(2)
})
