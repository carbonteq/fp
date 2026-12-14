/** Execution is independent of the resolved success and error types. */
export type Mode = "sync" | "async" | "mixed"

export type Resolve<M extends Mode, T> = M extends "async"
  ? Promise<Awaited<T>>
  : M extends "sync"
    ? T
    : T | Promise<Awaited<T>>

/** Alternatives are only definite when every possible path agrees. */
export type Modes<M extends Mode> = [M] extends ["sync"]
  ? "sync"
  : [M] extends ["async"]
    ? "async"
    : "mixed"
export type Branch<A extends Mode, B extends Mode> = Modes<A | B>
export type Optional<M extends Mode> = Branch<"sync", M>

/** Sequential work is asynchronous as soon as either step must suspend. */
export type Join<A extends Mode, B extends Mode> = Modes<
  A extends "async"
    ? "async"
    : B extends "async"
      ? "async"
      : A extends "sync"
        ? B
        : "mixed"
>

// Match runtime assimilation, including thenables without PromiseLike's generic signature.
type InputMode<T> = T extends { then: (...args: never[]) => unknown }
  ? "async"
  : unknown extends T
    ? "mixed"
    : T extends object
      ? "then" extends keyof T
        ? "mixed"
        : object extends T
          ? "mixed"
          : "sync"
      : "sync"
export type ModeOf<T> = Modes<InputMode<T>>

/** Type-only witness: a mixed container must not be assignable to a synchronous one. */
export declare const MODE: unique symbol
export type ModeOfContainer<C> = C extends {
  readonly [MODE]: infer M extends Mode
}
  ? M
  : never
