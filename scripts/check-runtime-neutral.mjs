/**
 * Fails when the built package cannot be bundled for a runtime that has no Node built-ins.
 *
 * The test projects run the sources in a browser and in workerd; this checks the thing that is
 * published. It bundles each entry of `dist/` for a browser with esbuild, which refuses any
 * import it cannot resolve there (`node:crypto`, `buffer`, …), and then looks at what the
 * bundle still names: a bare `Buffer` or `require(` would only fail once it ran.
 *
 * Usage: `node scripts/check-runtime-neutral.mjs` (after `npm run build`).
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const entries = ['index.js', 'index.cjs'];
// Reached only through `process.getBuiltinModule` / a computed `import()`, on Node, at run time.
const allowedNodeIds = new Set(['node:crypto', 'node:dns/promises']);

let failed = false;
for (const entry of entries) {
  let result;
  try {
    result = await build({
      entryPoints: [`${dist}${entry}`],
      bundle: true,
      platform: 'browser',
      format: 'esm',
      write: false,
      logLevel: 'silent',
    });
  } catch (err) {
    failed = true;
    console.error(`check-runtime-neutral: dist/${entry} does not bundle for a browser`);
    for (const error of err.errors ?? [{ text: String(err) }])
      console.error(
        `  ${error.text}${error.location ? ` (${error.location.file}:${error.location.line})` : ''}`
      );
    continue;
  }
  const code = result.outputFiles[0].text;
  const problems = [];
  for (const [, id] of code.matchAll(/["'](node:[a-z_/]+)["']/g))
    if (!allowedNodeIds.has(id)) problems.push(`names the Node built-in ${id}`);
  if (/(^|[^.\w$])Buffer\.(from|alloc|concat|isBuffer)\(/m.test(code))
    problems.push('calls the Buffer global');
  if (/(^|[^.\w$])(__)?require\(["']/m.test(code)) problems.push('calls require()');
  if (problems.length) {
    failed = true;
    for (const problem of new Set(problems))
      console.error(`check-runtime-neutral: dist/${entry} ${problem}`);
  } else {
    console.log(
      `check-runtime-neutral: dist/${entry} bundles for a browser (${(code.length / 1024).toFixed(0)} kB)`
    );
  }
}
if (failed) process.exit(1);
