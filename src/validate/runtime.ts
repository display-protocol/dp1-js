/**
 * Runtime support for the precompiled validators in `./generated/validators.js`.
 *
 * The generated code is plain JavaScript — it never compiles a schema — but it still needs
 * the format implementations and the couple of helper functions Ajv would otherwise inline
 * via `require(...)`. Keeping them behind this module means the generated file has a single,
 * bundler-friendly import and the package ships no runtime Ajv dependency.
 */
import { fullFormats } from 'ajv-formats/dist/formats.js';

const scheme = /^[a-z][a-z0-9+.-]*:/i;
// RFC 3986 appendix A, one expression per component: the characters each may carry.
const queryOrFragment = /^(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*$/i;
const path = /^(?:[a-z0-9\-._~!$&'()*+,;=:@/]|%[0-9a-f]{2})*$/i;
const userinfo = /^(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*$/i;
const regName = /^(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*$/i;
const ipFuture = /^v[0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+$/i;

function isIPLiteral(host: string) {
  if (ipFuture.test(host)) return true;
  if (!/^[0-9a-f:.]+$/i.test(host)) return false;
  try {
    new URL(`http://[${host}]`);
    return true;
  } catch {
    return false;
  }
}

function isAuthority(authority: string) {
  const at = authority.indexOf('@');
  if (at >= 0 && !userinfo.test(authority.slice(0, at))) return false;
  const hostPort = authority.slice(at + 1);
  const literal = /^\[([^\]]*)\](?::\d*)?$/.exec(hostPort);
  if (literal) return isIPLiteral(literal[1]);
  return regName.test(hostPort.replace(/:\d*$/, ''));
}

/**
 * The `uri` format: an RFC 3986 `URI`, which has a scheme. `ajv-formats` refuses an empty path
 * (`a:`) and reads `//host` as a path when the authority is malformed (`https://x:abc/`).
 */
function isURI(value: string) {
  const prefix = scheme.exec(value);
  if (!prefix) return false;
  let rest = value.slice(prefix[0].length);
  for (const delimiter of ['#', '?']) {
    const at = rest.indexOf(delimiter);
    if (at < 0) continue;
    if (!queryOrFragment.test(rest.slice(at + 1))) return false;
    rest = rest.slice(0, at);
  }
  if (!rest.startsWith('//')) return path.test(rest);
  const slash = rest.indexOf('/', 2);
  const end = slash < 0 ? rest.length : slash;
  return isAuthority(rest.slice(2, end)) && path.test(rest.slice(end));
}

// The RFC 3339 §5.6 shape. `ajv-formats` also takes a space for `T` and `+0000` / `+00` offsets.
const dateTimeShape = /^\d{4}-\d\d-\d\dt\d\d:\d\d:\d\d(?:\.\d+)?(?:z|[+-]\d\d:\d\d)$/i;
const ajvDateTime = fullFormats['date-time'] as {
  validate: (value: string) => boolean;
  compare: (a: string, b: string) => number | undefined;
};

/** Format map keyed exactly as the generated code indexes it (`formats["date-time"]`). */
export const formats = {
  ...fullFormats,
  uri: isURI,
  'date-time': {
    ...ajvDateTime,
    // ajv still checks the ranges: month lengths, hours, leap seconds.
    validate: (value: string) => dateTimeShape.test(value) && ajvDateTime.validate(value),
  },
};

/**
 * Unicode code point count, the length JSON Schema's `minLength` / `maxLength` are defined
 * over. Implemented here rather than imported from `ajv/dist/runtime/ucs2length.js`: that
 * module is CommonJS with a `default` export, and under Node ESM semantics a default import
 * yields `module.exports` instead of the function, which only shows up once the package is
 * bundled.
 */
export function ucs2length(str: string): number {
  let length = 0;
  for (let i = 0; i < str.length; i++, length++) {
    const code = str.charCodeAt(i);
    // A well-formed surrogate pair is one code point; a lone surrogate counts as one too.
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
  }
  return length;
}

// Helpers are added here only as the schemas start needing them: the generator fails the
// build when it emits a `require(...)` for one that is not mapped and re-exported.
