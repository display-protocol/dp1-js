/**
 * The subset of `node:assert/strict` this suite uses, for the runtimes that have no Node
 * built-ins. The browser project aliases `node:assert/strict` to this file; Node and workerd run
 * the same tests against the real module.
 */
import { expect } from 'vitest';

type Expected = RegExp | ((error: unknown) => unknown) | object | string | undefined;

function fail(message: string | undefined, fallback: string): never {
  throw new Error(message ?? fallback);
}

function isErrorClass(value: unknown): value is new (...args: never[]) => unknown {
  return (
    typeof value === 'function' &&
    value.prototype !== undefined &&
    (value === Error || value.prototype instanceof Error)
  );
}

function checkError(error: unknown, expected: Expected, message?: string) {
  if (expected === undefined || typeof expected === 'string') return;
  if (expected instanceof RegExp) {
    if (!expected.test(String(error)))
      fail(message, `error ${String(error)} does not match ${expected}`);
    return;
  }
  if (typeof expected === 'function') {
    if (isErrorClass(expected)) {
      if (!(error instanceof expected)) fail(message, `error is not a ${expected.name}`);
      return;
    }
    if ((expected as (error: unknown) => unknown)(error) !== true)
      fail(message, `error validator did not return true for ${String(error)}`);
    return;
  }
  const keys = new Set(Object.keys(expected));
  if (expected instanceof Error) {
    keys.add('name');
    keys.add('message');
  }
  for (const key of keys) {
    const want = (expected as Record<string, unknown>)[key];
    const got = (error as Record<string, unknown> | null | undefined)?.[key];
    if (want instanceof RegExp && typeof got === 'string') {
      if (!want.test(got)) fail(message, `error.${key} does not match ${want}`);
    } else {
      expect(got, message ?? `error.${key}`).toStrictEqual(want);
    }
  }
}

function messageOf(expected: Expected, message?: string) {
  return typeof expected === 'string' ? expected : message;
}

function ok(value: unknown, message?: string): asserts value {
  if (!value) fail(message, `expected a truthy value, got ${String(value)}`);
}

const assert = Object.assign(ok, {
  ok,
  equal(actual: unknown, expected: unknown, message?: string) {
    if (!Object.is(actual, expected))
      fail(message, `expected ${String(actual)} to equal ${String(expected)}`);
  },
  notEqual(actual: unknown, expected: unknown, message?: string) {
    if (Object.is(actual, expected)) fail(message, `expected a value other than ${String(actual)}`);
  },
  deepEqual(actual: unknown, expected: unknown, message?: string) {
    expect(actual, message).toStrictEqual(expected);
  },
  match(value: string, pattern: RegExp, message?: string) {
    if (!pattern.test(value)) fail(message, `expected ${value} to match ${pattern}`);
  },
  doesNotMatch(value: string, pattern: RegExp, message?: string) {
    if (pattern.test(value)) fail(message, `expected ${value} not to match ${pattern}`);
  },
  throws(fn: () => unknown, expected?: Expected, message?: string) {
    let error: unknown;
    try {
      fn();
    } catch (err) {
      error = err;
      checkError(error, expected, messageOf(expected, message));
      return;
    }
    fail(messageOf(expected, message), 'expected the function to throw');
  },
  doesNotThrow(fn: () => unknown, message?: string) {
    try {
      fn();
    } catch (err) {
      fail(message, `expected the function not to throw, got ${String(err)}`);
    }
  },
  async rejects(
    promiseOrFn: Promise<unknown> | (() => Promise<unknown>),
    expected?: Expected,
    message?: string
  ) {
    let error: unknown;
    try {
      await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn);
    } catch (err) {
      error = err;
      checkError(error, expected, messageOf(expected, message));
      return;
    }
    fail(messageOf(expected, message), 'expected the promise to reject');
  },
});

export default assert;
