/**
 * The one place the package asks which runtime it is on. The implementation is runtime-neutral;
 * what is left here is two capabilities that only some runtimes have at all and that no
 * portable code can stand in for: the operating system's DNS resolver, and Node's own key
 * containers (an encrypted PEM, a `CryptoKey`). Both are reached through `process`, never
 * through an `import` a bundler would have to resolve, so a browser or Workers bundle carries no
 * reference to a `node:` module.
 */

type ProcessLike = {
  versions?: { node?: string };
  getBuiltinModule?: (id: string) => unknown;
};

function currentProcess(): ProcessLike | undefined {
  return (globalThis as { process?: ProcessLike }).process;
}

/** A Node built-in module when this runtime can hand it over synchronously, else `undefined`. */
export function nodeBuiltin<T>(id: string): T | undefined {
  const proc = currentProcess();
  if (typeof proc?.getBuiltinModule !== 'function') return undefined;
  try {
    return (proc.getBuiltinModule(id) as T | undefined) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Like {@link nodeBuiltin}, for callers that can wait. Node 22.0–22.2 has no
 * `process.getBuiltinModule`, so on a Node-like runtime the module is imported instead. The
 * specifier is a variable so that no bundler tries to resolve it for a browser build.
 */
export async function nodeBuiltinAsync<T>(id: string): Promise<T | undefined> {
  const sync = nodeBuiltin<T>(id);
  if (sync) return sync;
  if (!currentProcess()?.versions?.node) return undefined;
  try {
    const specifier = id;
    return (await import(/* @vite-ignore */ /* webpackIgnore: true */ specifier)) as T;
  } catch {
    return undefined;
  }
}
