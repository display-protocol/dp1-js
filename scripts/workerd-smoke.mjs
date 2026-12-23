/**
 * End-to-end smoke test of the published package on Cloudflare's workerd, with no Node
 * compatibility at all.
 *
 * Builds the package, installs it into a throwaway Worker project that sets no `nodejs_compat`
 * flag, runs `wrangler dev --local`, and asserts two things a Node test suite cannot:
 *
 * - building + validating a playlist answers 200 instead of `Code generation from strings
 *   disallowed for this context` (display-protocol/dp1-js#24) — `new Function` is legal in Node;
 * - the package bundles and signs, verifies and canonicalizes with no `node:` module and no
 *   `Buffer` — wrangler refuses to bundle a Node built-in for a Worker without the flag, and
 *   the Worker reports that it has no `Buffer` global.
 *
 * Usage: `node scripts/workerd-smoke.mjs` (needs network access for the wrangler install).
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.WORKERD_SMOKE_PORT ?? 8799);
const wranglerVersion = process.env.WRANGLER_VERSION ?? '^4';

const WORKER_SOURCE = `import {
  ContractBuilder,
  PlaylistBuilder,
  PlaylistItemBuilder,
  ProvenanceBuilder,
  ParseAndValidatePlaylist,
  ValidateRefManifest,
  JcsTransform,
  SignMultiEd25519,
  SignMultiEIP191,
  VerifyPlaylistSignatures,
  VerifyLegacyEd25519,
  SignLegacyEd25519,
} from 'dp1-js';

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const unhex = text => Uint8Array.from(text.match(/../g), pair => parseInt(pair, 16));
// PKCS#8 and SPKI DER of the RFC 8032 section 7.1 test key 1.
const seed = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
const privateKey = unhex('302e020100300506032b657004220420' + seed);
const publicKey = {
  key: unhex(
    '302a300506032b6570032100d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'
  ),
  format: 'der',
  type: 'spki',
};

const signatures = [
  {
    alg: 'ed25519',
    kid: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK',
    ts: '2025-01-01T00:00:00Z',
    payload_hash: 'sha256:' + 'a'.repeat(64),
    role: 'curator',
    sig: 'A'.repeat(86),
  },
];

function item(standard) {
  return new PlaylistItemBuilder()
    .source('https://cdn.example/artwork.html')
    .durationSeconds(30)
    .provenance(
      new ProvenanceBuilder().type('onChain').contract(
        new ContractBuilder()
          .chain('evm')
          .standard(standard)
          .address('0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d')
          .tokenId('1')
      )
    );
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);

    // Canonicalize, sign and verify with both algorithms, on a runtime with no Node built-ins.
    if (pathname === '/sign') {
      const body = { dpVersion: '1.1.0', title: 't', items: [{ source: 'https://a' }] };
      const raw = JSON.stringify(body);
      const ts = '2025-01-01T00:00:00Z';
      const ed = await SignMultiEd25519(raw, privateKey, 'curator', ts);
      const eth = await SignMultiEIP191(raw, new Uint8Array(32).fill(7), 1, 'feed', ts);
      const signed = JSON.stringify({ ...body, signatures: [ed, eth] });
      const tampered = signed.replace('"title":"t"', '"title":"u"');
      const legacy = SignLegacyEd25519(raw, privateKey);
      VerifyLegacyEd25519(raw, legacy, publicKey);
      const canonical = JcsTransform('{"b":1,"a":2}');
      return Response.json({
        hasBuffer: typeof globalThis.Buffer !== 'undefined',
        hasProcess: typeof globalThis.process !== 'undefined',
        canonical: new TextDecoder().decode(canonical),
        canonicalType: canonical.constructor.name,
        kid: ed.kid,
        legacy,
        verified: VerifyPlaylistSignatures(signed)[0],
        tamperedVerified: VerifyPlaylistSignatures(tampered)[0],
        parsed: ParseAndValidatePlaylist(signed).title,
        generatedId: new PlaylistBuilder()
          .dpVersion('1.1.0')
          .title('t')
          .addItem(item('erc721'))
          .build().id,
      });
    }

    // A rejection must still carry the { path, message } details consumers read.
    if (pathname === '/invalid') {
      try {
        new PlaylistBuilder().dpVersion('1.1.0').title('t').addItem(item('erc721a')).build();
      } catch (err) {
        return Response.json({ details: err.details, cause: String(err.cause?.message) });
      }
      return new Response('expected a validation error', { status: 500 });
    }

    // Formats are precompiled too; date-time must still be enforced.
    if (pathname === '/badformat') {
      try {
        ValidateRefManifest(
          JSON.stringify({ refVersion: '0.1.0', id: 'r', created: 'not-a-date', locale: 'en' })
        );
      } catch (err) {
        return Response.json({ details: err.details });
      }
      return new Response('expected a validation error', { status: 500 });
    }

    // build() validates against the derived unsigned variants; ParseAndValidate* the signed ones.
    const playlist = new PlaylistBuilder()
      .dpVersion('1.1.0')
      .title('t')
      .addItem(item('erc721'))
      .build();
    ParseAndValidatePlaylist(JSON.stringify({ ...playlist, signatures }));
    return Response.json(playlist);
  },
};
`;

const WRANGLER_CONFIG = `name = "dp1-worker-smoke"
main = "src/index.js"
compatibility_date = "2024-09-01"
`;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', stdio: 'pipe', ...options });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed (${result.status}):\n${result.stderr || result.stdout}`
    );
  }
  return result.stdout;
}

async function waitFor(url, logPath, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url);
      // Any answer means workerd is serving; the assertions below judge the content.
      return response;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  throw new Error(`wrangler dev never answered on ${url}\n${await readFile(logPath, 'utf8')}`);
}

function assert(condition, message, context) {
  if (!condition)
    throw new Error(`${message}${context ? `\n  got: ${JSON.stringify(context)}` : ''}`);
}

const sandbox = await mkdtemp(join(tmpdir(), 'dp1-js-workerd-'));
let wrangler;
try {
  console.log('workerd-smoke: building dp1-js');
  run('npm', ['run', 'build'], { cwd: repoRoot });

  console.log(`workerd-smoke: preparing Worker in ${sandbox}`);
  await mkdir(join(sandbox, 'src'), { recursive: true });
  await writeFile(join(sandbox, 'src/index.js'), WORKER_SOURCE, 'utf8');
  await writeFile(join(sandbox, 'wrangler.toml'), WRANGLER_CONFIG, 'utf8');
  await writeFile(
    join(sandbox, 'package.json'),
    `${JSON.stringify({ name: 'dp1-worker-smoke', private: true, type: 'module' }, null, 2)}\n`,
    'utf8'
  );

  run('npm', ['install', `wrangler@${wranglerVersion}`, repoRoot, '--no-audit', '--no-fund'], {
    cwd: sandbox,
  });

  const logPath = join(sandbox, 'wrangler.log');
  await writeFile(logPath, '', 'utf8');
  const { openSync } = await import('node:fs');
  const logFd = openSync(logPath, 'a');
  wrangler = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port)], {
    cwd: sandbox,
    stdio: ['ignore', logFd, logFd],
    detached: true,
    env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
  });

  const base = `http://127.0.0.1:${port}`;
  await waitFor(base, logPath);

  const ok = await fetch(base);
  const playlist = await ok.json().catch(() => null);
  assert(
    ok.status === 200,
    `GET / returned ${ok.status}; expected the built playlist`,
    playlist ?? (await readFile(logPath, 'utf8')).slice(-2000)
  );
  assert(
    playlist?.dpVersion === '1.1.0' && playlist?.items?.length === 1,
    'unexpected playlist',
    playlist
  );
  console.log(`workerd-smoke: GET / -> 200 ${JSON.stringify(playlist)}`);

  const invalid = await (await fetch(`${base}/invalid`)).json();
  assert(invalid?.details?.[0]?.path === '/standard', 'rejection lost its details path', invalid);
  console.log(`workerd-smoke: GET /invalid -> ${JSON.stringify(invalid)}`);

  const badFormat = await (await fetch(`${base}/badformat`)).json();
  assert(badFormat?.details?.[0]?.path === '/created', 'format check did not run', badFormat);
  console.log(`workerd-smoke: GET /badformat -> ${JSON.stringify(badFormat)}`);

  const signResponse = await fetch(`${base}/sign`);
  const sign = await signResponse.json().catch(() => null);
  assert(
    signResponse.status === 200,
    `GET /sign returned ${signResponse.status}`,
    sign ?? (await readFile(logPath, 'utf8')).slice(-2000)
  );
  assert(sign.hasBuffer === false, 'the Worker has a Buffer global: it is not Node-free', sign);
  assert(sign.canonical === '{"a":2,"b":1}', 'JCS output is wrong', sign);
  assert(sign.canonicalType === 'Uint8Array', 'JCS did not return a Uint8Array', sign);
  // did:key of the RFC 8032 test key, and its legacy signature over this document.
  assert(
    sign.kid === 'did:key:z6MktwupdmLXVVqTzCw4i46r4uGyosGXRnR3XjN4Zq7oMMsw',
    'unexpected did:key for the RFC 8032 test key',
    sign
  );
  assert(/^ed25519:[0-9a-f]{128}$/.test(sign.legacy), 'legacy signature is malformed', sign);
  assert(sign.verified === true, 'signatures made in the Worker did not verify', sign);
  assert(sign.tamperedVerified === false, 'a tampered document verified', sign);
  assert(sign.parsed === 't', 'the signed playlist did not parse', sign);
  console.log(`workerd-smoke: GET /sign -> ${JSON.stringify(sign)}`);

  console.log('workerd-smoke: OK');
} finally {
  if (wrangler?.pid) {
    try {
      process.kill(-wrangler.pid, 'SIGTERM');
    } catch {
      wrangler.kill('SIGTERM');
    }
  }
  await rm(sandbox, { recursive: true, force: true });
}
