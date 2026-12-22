/**
 * The cross-SDK fixtures under `tests/fixtures/dp1`, loaded through the bundler rather than the
 * file system so the same tests read them in Node, in a browser and in workerd.
 */
const files = import.meta.glob<string>('../fixtures/dp1/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const prefix = '../fixtures/dp1/';

/** The text of one fixture, by its path under `tests/fixtures/dp1`. */
export function fixtureText(path: string): string {
  const text = files[prefix + path];
  if (text === undefined) throw new Error(`no fixture at tests/fixtures/dp1/${path}`);
  return text;
}

export function fixtureJSON<T = any>(path: string): T {
  return JSON.parse(fixtureText(path)) as T;
}

/** File names (not paths) of the `.json` fixtures directly inside `dir`, sorted. */
export function fixtureNames(dir: string): string[] {
  const base = `${prefix}${dir.replace(/\/$/, '')}/`;
  return Object.keys(files)
    .filter(key => key.startsWith(base) && !key.slice(base.length).includes('/'))
    .map(key => key.slice(base.length))
    .sort();
}
