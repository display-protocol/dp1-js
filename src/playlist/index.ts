import { textOf, utf8Encode } from '../bytes.js';
import { nodeBuiltinAsync } from '../runtime.js';
import { stringifyDocument } from '../jcs/index.js';
import { PlaylistByFields } from '../validate/playlist-by-fields.js';
import type { RequireSignaturesOptions } from '../validate/index.js';
import { PlaylistItemWithPlaylistsAndContentRatingExtensions } from '../validate/index.js';

export {
  parseDisplayAt,
  parseDisplayAtNanoseconds,
  computeActiveSet,
  nextDisplayAt,
} from './schedule.js';

export const RoleCurator = 'curator';
export const RoleFeed = 'feed';
export const RoleAgent = 'agent';
export const RoleInstitution = 'institution';
export const RoleLicensor = 'licensor';
export const AlgEd25519 = 'ed25519';
export const AlgEIP191 = 'eip191';
export const AlgECDSASecp256k1 = 'ecdsa-secp256k1';
export const AlgECDSAP256 = 'ecdsa-p256';
export const ProfileHTTPSJSONV1 = 'https-json-v1';
export const ProfileGraphQLV1 = 'graphql-v1';

export const ErrDynamicQueryUnknownProfile = new Error('dynamicQuery: unknown profile');
export const ErrDynamicQueryHydration = new Error('dynamicQuery: hydration');
export const ErrDynamicQueryRequest = new Error('dynamicQuery: build request');
export const ErrDynamicQueryHTTP = new Error('dynamicQuery: http');
export const ErrDynamicQueryResponse = new Error('dynamicQuery: response');
export const ErrDynamicQueryItemInvalid = new Error('dynamicQuery: invalid playlist item');
export const ErrDynamicQueryEndpointPolicy = new Error('dynamicQuery: endpoint policy');

// Every `{{...}}`, well formed or not: the executor must replace them all or skip the query (§4.4).
const placeholderRE = /\{\{([^{}]*)\}\}/g;
const variableName = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const maxRedirects = 5;

type PlaylistLike =
  | {
      dpVersion?: unknown;
      title?: unknown;
      items?: unknown;
      DynamicQuery?: unknown;
      dynamicQuery?: unknown;
      Items?: unknown;
    }
  | null
  | undefined;

export type DynamicQueryOptions = {
  AllowInsecureHTTP?: boolean;
  /**
   * Called for each response item that is discarded because it is not a valid PlaylistItem;
   * `index` is its position in the response array. Defaults to `console.warn`.
   */
  onInvalidItem?: (error: Error, index: number) => void;
};

type NetAddressLike = { address?: string; family?: number | string } | null | undefined;
type DynamicQueryResponseMappingLike =
  | {
      ItemsPath?: string;
      itemsPath?: string;
      ItemMap?: Record<string, string>;
      itemMap?: Record<string, string>;
    }
  | undefined;
type DynamicQueryLike =
  | {
      Profile?: string;
      profile?: string;
      Endpoint?: string;
      endpoint?: string;
      Method?: string;
      method?: string;
      Headers?: HeadersInit;
      headers?: HeadersInit;
      Query?: string;
      query?: string;
      ResponseMapping?: DynamicQueryResponseMappingLike;
      responseMapping?: DynamicQueryResponseMappingLike;
    }
  | null
  | undefined;

/**
 * Validate an already-parsed playlist against the published DP-1 schema its fields require (core,
 * the playlists extension, the draft content-rating extension, or both) and return it.
 * Throws a validation error (with `details`) for any document the schema rejects.
 * Like `validate.Playlist`, signatures are required unless `{ requireSignatures: false }`.
 */
export function parsePlaylist(doc: PlaylistLike, options?: RequireSignaturesOptions) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc))
    throw new Error('dp1: playlist must be an object');
  PlaylistByFields(doc, options);
  return doc;
}

export function clonePlaylist(p: PlaylistLike) {
  return structuredClone(p);
}

export class PlaylistDocument {
  constructor(data: PlaylistLike = {}) {
    Object.assign(this, structuredClone(data));
  }

  static fromJSON(data: PlaylistLike) {
    return new PlaylistDocument(data);
  }

  ResolveDynamicQuery(
    ctx: unknown,
    params: Record<string, string>,
    client: { fetch?: typeof fetch } | undefined,
    opts: DynamicQueryOptions | null | undefined
  ) {
    return ResolveDynamicQuery(this as PlaylistLike, ctx, params, client, opts);
  }
}

export function HydrateDynamicQueryString(query: string, params: Record<string, string> = {}) {
  if (!query) return '';
  // A `{{` that opens no well-formed span is an unresolved placeholder (`{{{{a}}}}`, `{{a{b}}`):
  // sending it would reach the endpoint unreplaced. A lone `}}` stays data (GraphQL closes with it).
  if (query.replace(placeholderRE, ' ').includes('{{'))
    throw new Error(`${ErrDynamicQueryHydration.message}: unmatched or nested placeholder`);
  const names = [...new Set([...query.matchAll(placeholderRE)].map(m => m[1]))];
  // Own members only: `{{constructor}}` must not resolve to `Object.prototype`.
  const missing = names.filter(name => !variableName.test(name) || !Object.hasOwn(params, name));
  if (missing.length)
    throw new Error(
      `${ErrDynamicQueryHydration.message}: missing params for placeholders: ${missing.join(', ')}`
    );
  return query.replace(placeholderRE, (_, name) => params[name]);
}

function defaultHTTPMethod(profile: string, explicit?: string) {
  if (explicit) return explicit;
  return profile === ProfileGraphQLV1 ? 'POST' : 'GET';
}

function isPublicIPv4Address(address: string) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255))
    return false;
  if (parts[0] === 10 || parts[0] === 127) return false;
  if (parts[0] === 169 && parts[1] === 254) return false;
  if (parts[0] === 192 && parts[1] === 168) return false;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
  if (parts[0] === 0) return false;
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return false; // CGNAT
  if (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)) return false; // benchmarking
  if (parts[0] >= 224) return false; // multicast, reserved and broadcast
  return true;
}

function ipv4MappedAddress(address: string) {
  const match = /^::ffff:(.+)$/.exec(address);
  if (!match) return null;
  const tail = match[1];
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(tail)) return tail;
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(tail);
  if (!hex) return null;
  const high = Number.parseInt(hex[1], 16);
  const low = Number.parseInt(hex[2], 16);
  if (!Number.isFinite(high) || !Number.isFinite(low)) return null;
  return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
}

/** The IPv4 address a NAT64 address (`64:ff9b::/96`, RFC 6052) is translated to. */
function nat64Address(address: string) {
  if (!address.startsWith('64:ff9b:')) return null;
  // The URL parser gives one spelling, whether the input was dotted or not.
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const match = /^64:ff9b::(?:(?:([0-9a-f]{1,4}):)?([0-9a-f]{1,4}))?$/.exec(canonical);
  if (!match) return null;
  const high = Number.parseInt(match[1] ?? '0', 16);
  const low = Number.parseInt(match[2] ?? '0', 16);
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

function endpointIPAllowedProduction(addr: NetAddressLike) {
  if (!addr || !addr.address) return false;
  const fam = addr.family;
  if (fam === 4) {
    return isPublicIPv4Address(addr.address);
  }
  if (fam === 6) {
    const a = addr.address.toLowerCase();
    if (a === '::1') return false;
    if (a === '::') return false;
    if (a.startsWith('ff')) return false;
    if (a.startsWith('fc') || a.startsWith('fd') || /^fe[89ab]/.test(a)) return false;
    const mapped = ipv4MappedAddress(a) ?? nat64Address(a);
    return mapped ? isPublicIPv4Address(mapped) : true;
  }
  return false;
}

type DNSPromisesLike = {
  lookup(host: string, options: { all: true }): Promise<NetAddressLike[]>;
};

/**
 * Literal-address family of a WHATWG `URL.hostname` with any brackets removed: 4, 6, or 0 for a
 * name. The URL parser has already normalized the host — an IPv6 literal is the only host that
 * can contain a colon, and every IPv4 spelling is rewritten to dotted decimal — so this needs
 * none of `net.isIP`'s parsing.
 */
function hostIPFamily(host: string): 0 | 4 | 6 {
  if (host.includes(':')) return 6;
  const parts = host.split('.');
  if (parts.length === 4 && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255))
    return 4;
  return 0;
}

/**
 * Refuse a host name that resolves to a non-public address. This needs the system resolver,
 * which only Node-like runtimes have (a Worker under `nodejs_compat` among them). A browser, or
 * a Worker without it, has none and no way to learn the address `fetch` will connect to, so there the check cannot run and the request is governed by
 * the platform's own network rules; the scheme, user-info, fragment and literal-address checks
 * above still apply everywhere.
 */
async function validateDNSHostProduction(_ctx: unknown, host: string) {
  const dns = await nodeBuiltinAsync<DNSPromisesLike>('node:dns/promises');
  if (typeof dns?.lookup !== 'function') return;
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length)
    throw new Error(`${ErrDynamicQueryEndpointPolicy.message}: host has no addresses`);
  for (const ip of addrs) {
    if (!endpointIPAllowedProduction(ip))
      throw new Error(
        `${ErrDynamicQueryEndpointPolicy.message}: host resolves to non-public address`
      );
  }
}

async function validateDynamicQueryRequestURL(
  ctx: unknown,
  u: URL,
  opts: DynamicQueryOptions | null | undefined
) {
  if (!u) throw new Error(`${ErrDynamicQueryEndpointPolicy.message}: nil URL`);
  const allowInsecure = !!opts?.AllowInsecureHTTP;
  if (!/^https?:$/.test(u.protocol))
    throw new Error(`${ErrDynamicQueryEndpointPolicy.message}: unsupported scheme "${u.protocol}"`);
  if (u.username || u.password)
    throw new Error(`${ErrDynamicQueryEndpointPolicy.message}: URL must not include user info`);
  if (u.hash)
    throw new Error(`${ErrDynamicQueryEndpointPolicy.message}: URL must not include a fragment`);
  if (u.protocol === 'http:' && !allowInsecure)
    throw new Error(
      `${ErrDynamicQueryEndpointPolicy.message}: only https is allowed (set AllowInsecureHTTP for http)`
    );
  if (allowInsecure) return;
  const host =
    u.hostname.startsWith('[') && u.hostname.endsWith(']') ? u.hostname.slice(1, -1) : u.hostname;
  const family = hostIPFamily(host);
  if (family) {
    if (!endpointIPAllowedProduction({ address: host, family })) {
      throw new Error(`${ErrDynamicQueryEndpointPolicy.message}: non-public endpoint address`);
    }
    return;
  }
  await validateDNSHostProduction(ctx, host);
}

async function buildDynamicQueryRequest(
  _ctx: unknown,
  dq: DynamicQueryLike,
  hydratedQuery: string
) {
  if (!dq) throw new Error(`${ErrDynamicQueryRequest.message}: nil dynamicQuery`);
  const profile = String(dq.Profile || dq.profile || '');
  const endpoint = dq.Endpoint || dq.endpoint;
  if (!endpoint) throw new Error(`${ErrDynamicQueryRequest.message}: missing endpoint`);
  const endpointURL = String(endpoint);
  const method = defaultHTTPMethod(profile, dq.Method || dq.method);
  const headers = new Headers(dq.Headers || dq.headers || {});
  if (profile === ProfileGraphQLV1) {
    if (method !== 'POST')
      throw new Error(`${ErrDynamicQueryRequest.message}: graphql-v1 expects POST`);
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    return {
      url: endpointURL,
      method,
      headers,
      body: JSON.stringify({ query: hydratedQuery || '' }),
    };
  }
  if (profile !== ProfileHTTPSJSONV1)
    throw new Error(`${ErrDynamicQueryUnknownProfile.message}: "${profile}"`);
  if (method === 'GET') {
    const u = new URL(endpointURL);
    if (hydratedQuery) {
      const extra = new URLSearchParams(hydratedQuery);
      for (const [k, v] of extra.entries()) u.searchParams.append(k, v);
    }
    return { url: u.toString(), method, headers, body: undefined };
  }
  if (method === 'POST') {
    if (hydratedQuery && !headers.has('Content-Type'))
      headers.set('Content-Type', 'application/json');
    return { url: endpointURL, method, headers, body: hydratedQuery || undefined };
  }
  throw new Error(
    `${ErrDynamicQueryRequest.message}: unsupported method ${method} for https-json-v1`
  );
}

type DynamicQueryRequest = Awaited<ReturnType<typeof buildDynamicQueryRequest>>;

/** The request a redirect leads to, changed the way `fetch` changes it when it follows one. */
function redirectedRequest(req: DynamicQueryRequest, status: number, next: URL) {
  const headers = new Headers(req.headers);
  let { method, body } = req;
  if (
    (status === 303 && method !== 'GET' && method !== 'HEAD') ||
    ((status === 301 || status === 302) && method === 'POST')
  ) {
    method = 'GET';
    body = undefined;
    headers.delete('Content-Type');
  }
  if (new URL(req.url).origin !== next.origin) {
    for (const name of ['Authorization', 'Cookie', 'Proxy-Authorization']) headers.delete(name);
  }
  return { url: next.toString(), method, headers, body };
}

/**
 * Send the request, holding every redirect target to the endpoint policy before it is requested.
 * A browser hides the target of a redirect it did not follow; there the platform follows it under
 * its own network rules, and only the address it ended at can be checked.
 */
async function fetchWithinPolicy(
  ctx: unknown,
  first: DynamicQueryRequest,
  fetchImpl: typeof fetch,
  opts: DynamicQueryOptions | null | undefined
) {
  let req = first;
  let redirect: 'manual' | 'follow' = 'manual';
  for (let hops = 0; ; ) {
    await validateDynamicQueryRequestURL(ctx, new URL(req.url), opts);
    let response: Response;
    try {
      response = await fetchImpl(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        redirect,
        signal: (ctx as { signal?: AbortSignal } | null | undefined)?.signal,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`${ErrDynamicQueryHTTP.message}: ${message}`);
    }
    if (response.type === 'opaqueredirect') {
      redirect = 'follow';
      continue;
    }
    // A client that followed a redirect on its own: the items still may not come from a refused address.
    if (response.redirected && response.url)
      await validateDynamicQueryRequestURL(ctx, new URL(response.url), opts);
    const location = [301, 302, 303, 307, 308].includes(response.status)
      ? response.headers.get('Location')
      : null;
    if (location === null) return response;
    if (++hops > maxRedirects)
      throw new Error(`${ErrDynamicQueryHTTP.message}: more than ${maxRedirects} redirects`);
    await response.body?.cancel();
    const next = new URL(location, req.url);
    next.hash = '';
    req = redirectedRequest(req, response.status, next);
  }
}

async function fetchDynamicQueryResponseBody(
  ctx: unknown,
  dq: DynamicQueryLike,
  params: Record<string, string> | undefined,
  client: { fetch?: typeof fetch } | undefined,
  opts: DynamicQueryOptions | null | undefined
) {
  const hydrated = HydrateDynamicQueryString(dq?.Query || dq?.query || '', params || {});
  const req = await buildDynamicQueryRequest(ctx, dq, hydrated);
  const fetchImpl =
    client && typeof client.fetch === 'function' ? client.fetch.bind(client) : fetch;
  const response = await fetchWithinPolicy(ctx, req, fetchImpl, opts);
  const body = new Uint8Array(await response.arrayBuffer());
  if (!response.ok) throw new Error(`${ErrDynamicQueryHTTP.message}: status ${response.status}`);
  return body;
}

function jsonAtDotPath(root: unknown, path: string) {
  let cur = root;
  for (const segment of path.split('.')) {
    if (!segment) continue;
    if (!cur || typeof cur !== 'object' || Array.isArray(cur))
      throw new Error(`expected object at segment "${segment}"`);
    if (!(segment in cur)) throw new Error(`missing key "${segment}"`);
    cur = (cur as Record<string, unknown>)[segment];
  }
  return cur;
}

function graphqlPayload(body: Uint8Array) {
  const env = JSON.parse(textOf(body)) as { errors?: unknown; data?: unknown };
  const errors = env.errors;
  // Anything but an absent, null or empty list is a failed response, whatever its shape.
  if (errors !== undefined && errors !== null && !(Array.isArray(errors) && !errors.length)) {
    const first = Array.isArray(errors) ? (errors[0] as { message?: string } | null) : null;
    throw new Error(
      `${ErrDynamicQueryResponse.message}: graphql: ${first?.message || 'graphql error'}`
    );
  }
  return env.data;
}

function extractDynamicItems(
  body: Uint8Array,
  profile: string,
  rm: { ItemsPath?: string; itemsPath?: string } | undefined
) {
  const root = JSON.parse(textOf(body));
  if (profile === ProfileGraphQLV1) graphqlPayload(body);
  const itemsPath = rm?.ItemsPath || rm?.itemsPath;
  if (!itemsPath) throw new Error(`${ErrDynamicQueryResponse.message}: missing itemsPath`);
  const at = jsonAtDotPath(root, itemsPath);
  if (!Array.isArray(at))
    throw new Error(`${ErrDynamicQueryResponse.message}: itemsPath "${itemsPath}" is not an array`);
  return at as unknown[];
}

/**
 * Each `itemMap` entry is DP-1 property name -> response property name (playlists extension §4.5).
 * Every source is read from the element as received, and all source names are removed before any
 * target is written, so a map that swaps or chains names puts every field where it says.
 */
function applyItemMap(raw: Uint8Array, itemMap: Record<string, string> = {}) {
  if (!itemMap || !Object.keys(itemMap).length) return raw;
  const obj: unknown = JSON.parse(textOf(raw));
  // Nothing to map on a non-object; the item validator rejects it as received.
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return raw;
  // A Map, and own properties only: names such as `constructor` or `__proto__` are plain fields.
  const received = new Map(Object.entries(obj));
  const out = new Map(received);
  for (const source of Object.values(itemMap)) out.delete(source);
  for (const [target, source] of Object.entries(itemMap)) {
    if (received.has(source)) out.set(target, received.get(source));
  }
  return utf8Encode(JSON.stringify(Object.fromEntries(out)));
}

function warnInvalidItem(error: Error, index: number) {
  console.warn(`dp1: discarded dynamicQuery item ${index}: ${error.message}`);
}

/**
 * Turn a response body into PlaylistItems. A response that cannot be read as an item list throws;
 * a single item that is invalid is reported and discarded, and the valid ones are returned
 * (playlists extension §4.6.2).
 */
function playlistItemsFromDynamicQueryBody(
  body: Uint8Array,
  dq: DynamicQueryLike,
  onInvalidItem: (error: Error, index: number) => void = warnInvalidItem
) {
  const profile = dq?.Profile || dq?.profile;
  if (profile !== ProfileHTTPSJSONV1 && profile !== ProfileGraphQLV1)
    throw new Error(`${ErrDynamicQueryUnknownProfile.message}: "${profile}"`);
  const rm = dq?.ResponseMapping || dq?.responseMapping;
  if (!rm) throw new Error(`${ErrDynamicQueryRequest.message}: missing responseMapping`);
  const rawItems = extractDynamicItems(body, profile, rm);
  const out = [];
  for (const [index, element] of rawItems.entries()) {
    try {
      // `stringifyDocument` refuses `1e400`, which `JSON.stringify` would turn into `null`.
      const raw = utf8Encode(stringifyDocument(element));
      const itemJSON = applyItemMap(raw, rm.ItemMap || rm.itemMap || {});
      // The combined playlists + content-rating validator, so a dynamic item carrying a
      // malformed contentRating / contentReasons is rejected here rather than passing
      // through unrated (dp1-go v0.6.2 parity: "Dynamic-query items now use the combined
      // playlists + content-rating validator").
      PlaylistItemWithPlaylistsAndContentRatingExtensions(itemJSON);
      out.push(JSON.parse(textOf(itemJSON)));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      onInvalidItem(
        new Error(`${ErrDynamicQueryItemInvalid.message}: ${message}`, { cause: err }),
        index
      );
    }
  }
  return out;
}

export async function PlaylistItemsFromDynamicQuery(
  ctx: unknown,
  dq: DynamicQueryLike,
  params: Record<string, string> | undefined,
  client: { fetch?: typeof fetch } | undefined,
  opts: DynamicQueryOptions | null | undefined
) {
  if (!dq) throw new Error(`${ErrDynamicQueryRequest.message}: nil dynamicQuery`);
  const body = await fetchDynamicQueryResponseBody(ctx, dq, params, client, opts);
  return playlistItemsFromDynamicQueryBody(body, dq, opts?.onInvalidItem);
}

export async function clonePlaylistWithDynamicQuery(
  p: PlaylistLike,
  params: Record<string, string> | undefined,
  client: { fetch?: typeof fetch } | undefined,
  opts: DynamicQueryOptions | null | undefined
) {
  return clonePlaylistWithDynamicQueryCtx(p, undefined, params, client, opts);
}

async function clonePlaylistWithDynamicQueryCtx(
  p: PlaylistLike,
  ctx: unknown,
  params: Record<string, string> | undefined,
  client: { fetch?: typeof fetch } | undefined,
  opts: DynamicQueryOptions | null | undefined
) {
  if (!p) throw new Error(`${ErrDynamicQueryRequest.message}: nil playlist`);
  const out = clonePlaylist(p) as {
    items?: unknown[];
    Items?: unknown[];
  } & Record<string, unknown>;
  if (!p?.DynamicQuery && !p?.dynamicQuery) return out;
  const dq = (p.DynamicQuery || p.dynamicQuery) as DynamicQueryLike;
  const items = await PlaylistItemsFromDynamicQuery(ctx, dq, params, client, opts);
  const staticItems = Array.isArray((out as { Items?: unknown[] }).Items)
    ? ((out as { Items?: unknown[] }).Items as unknown[])
    : Array.isArray((out as { items?: unknown[] }).items)
      ? ((out as { items?: unknown[] }).items as unknown[])
      : [];
  (out as { items?: unknown[] }).items = [...staticItems, ...items];
  if ('Items' in out) delete (out as { Items?: unknown }).Items;
  return out;
}

export async function ResolveDynamicQuery(
  p: PlaylistLike,
  ctx: unknown,
  params: Record<string, string> | undefined,
  client: { fetch?: typeof fetch } | undefined,
  opts: DynamicQueryOptions | null | undefined
) {
  return clonePlaylistWithDynamicQueryCtx(p, ctx, params, client, opts);
}
