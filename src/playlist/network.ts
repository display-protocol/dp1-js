// Network helpers for `provenance.contract` (DP-1 core v1.2.0 §6 "Network").
//
// `contract.chain` names a family (`evm`, `tezos`, …): how to read `address` and `standard`. It
// names no network. `contract.chainId`, a CAIP-2 chain id, does. Everything here follows from one
// rule of the spec: where `chainId` is absent the network is unspecified, and `evm` is never read
// as Ethereum mainnet. No function in this module supplies a default network.

/** A parsed CAIP-2 chain id: `<namespace>:<reference>`. */
export interface ChainID {
  /** The chain family's namespace, e.g. `eip155`, `tezos`. */
  namespace: string;
  /** The network within the namespace, e.g. `1`, `42161`, `NetXdQprcVkpaWU`. */
  reference: string;
  /** The input, unchanged. */
  raw: string;
}

/** The part of a `provenance.contract` (or a `dependencies[]` entry) these helpers read. */
export interface ContractLike {
  chain?: string;
  chainId?: string;
  address?: string;
  tokenId?: string;
}

/** One contract that breaks the v1.2.0 producer rule; see {@link CheckChainIDs}. */
export interface ChainIDFinding {
  /** Position of the item in `items`. */
  index: number;
  /** The item's `id`, when it has one. */
  id?: string;
  /** What is missing, in words fit for an error message. */
  reason: string;
}

const CAIP2 = /^([-a-z0-9]{3,8}):([-_a-zA-Z0-9]{1,32})$/;

/**
 * Parse a CAIP-2 chain id such as `eip155:42161` or `tezos:NetXdQprcVkpaWU`.
 *
 * Checks the CAIP-2 shape only. Whether the namespace agrees with a contract's `chain`, and
 * whether the reference is well formed for that namespace (`tezos:mainnet` is not), are schema
 * rules: validate the document for those.
 *
 * @throws when `s` is not a CAIP-2 chain id.
 */
export function ParseChainID(s: string): ChainID {
  const match = typeof s === 'string' ? CAIP2.exec(s) : null;
  if (!match) throw new Error(`dp1: invalid CAIP-2 chain id: ${JSON.stringify(s)}`);
  return { namespace: match[1], reference: match[2], raw: s };
}

/**
 * The network a contract declares: its `chainId`, or `undefined` when it declares none.
 *
 * `undefined` means **unspecified**, and callers must handle it as that. A contract that says
 * `chain: "evm"` and no more — every document published before v1.2.0 — does not say Ethereum
 * mainnet, and this function never answers `eip155:1` for it. Spec §6 lets a consumer *try*
 * `eip155:1` as a legacy heuristic; the result of that is unverified and must not be recorded as
 * the item's network, in an identity, a cache key or a document. That choice belongs to the
 * caller, which is why it is not made here.
 *
 * An empty string states no network either.
 *
 * @throws when `chainId` is present, non-empty and not a CAIP-2 chain id.
 */
export function ContractNetwork(contract: ContractLike | null | undefined): string | undefined {
  const chainId = contract?.chainId;
  if (chainId === undefined || chainId === null || chainId === '') return undefined;
  return ParseChainID(chainId).raw;
}

/**
 * The identity of the token a contract names: `<chainId>:<address>:<tokenId>`.
 *
 * Spec §6 identifies a token by that triple and forbids deriving an identity, a cache key or an
 * equality test from `address` and `tokenId` alone, since the same address can hold a different
 * contract on another network. So this returns `undefined` whenever one of the three is missing
 * — including a contract with no `chainId`, whose network is unspecified and which therefore has
 * no identity to key on. An `eip155` address is lowercased, because EVM addresses compare
 * case-insensitively; other families are kept as written.
 *
 * @throws when `chainId` is present, non-empty and not a CAIP-2 chain id.
 */
export function TokenKey(contract: ContractLike | null | undefined): string | undefined {
  const network = ContractNetwork(contract);
  const address = contract?.address;
  const tokenId = contract?.tokenId;
  if (network === undefined || !address || !tokenId) return undefined;
  const evm = ParseChainID(network).namespace === 'eip155';
  return `${network}:${evm ? address.toLowerCase() : address}:${tokenId}`;
}

type ItemLike = {
  id?: unknown;
  provenance?: { type?: unknown; contract?: ContractLike | null } | null;
} | null;

/**
 * Items whose contract must carry `chainId` under the v1.2.0 producer rule and does not: an
 * `evm` contract on provenance of type `onChain` or `seriesRegistry`. Applied whatever the
 * document's `dpVersion`; {@link CheckChainIDs} decides whether the rule binds.
 */
export function missingChainIDs(items: readonly unknown[] | null | undefined): ChainIDFinding[] {
  const findings: ChainIDFinding[] = [];
  (items ?? []).forEach((raw, index) => {
    const item = raw as ItemLike;
    const provenance = item?.provenance;
    if (!provenance) return;
    if (provenance.type !== 'onChain' && provenance.type !== 'seriesRegistry') return;
    const contract = provenance.contract;
    if (!contract || contract.chain !== 'evm') return;
    // An empty string states no network either.
    if (contract.chainId !== undefined && contract.chainId !== null && contract.chainId !== '')
      return;
    findings.push({
      index,
      ...(typeof item?.id === 'string' ? { id: item.id } : {}),
      reason: `items[${index}].provenance.contract has chain "evm" and no chainId`,
    });
  });
  return findings;
}

/** True when a `dpVersion` is 1.2.0 or later, the version from which the producer rule binds. */
export function requiresChainID(dpVersion: unknown): boolean {
  const match = typeof dpVersion === 'string' ? /^(\d+)\.(\d+)\.(\d+)/.exec(dpVersion) : null;
  if (!match) return false;
  const major = Number(match[1]);
  return major > 1 || (major === 1 && Number(match[2]) >= 2);
}

/**
 * Check the v1.2.0 producer rule (spec §6): a document that declares `dpVersion` 1.2.0 or later
 * must carry `chainId` on every `evm` contract whose provenance `type` is `onChain` or
 * `seriesRegistry`. Returns one finding per contract that does not; an empty list means the
 * document conforms.
 *
 * A document that declares an earlier `dpVersion` is not bound by the rule and always returns an
 * empty list — its `evm` contracts simply have an unspecified network.
 *
 * The JSON Schema does not enforce this rule (a `PlaylistItem` is also validated alone, where no
 * `dpVersion` is in view), so a document can pass validation and still fail here. Producers
 * should run both.
 */
export function CheckChainIDs(
  playlist: { dpVersion?: unknown; items?: readonly unknown[] | null } | null | undefined
): ChainIDFinding[] {
  if (!playlist || !requiresChainID(playlist.dpVersion)) return [];
  return missingChainIDs(playlist.items);
}
