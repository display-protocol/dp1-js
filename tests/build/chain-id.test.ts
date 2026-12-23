// DP-1 core v1.2.0 §6 "Network": provenance.contract.chainId (dp1#69, spec PR dp1#70).
// `chain` names a family and never a network; `chainId` (CAIP-2) names the network.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bytesOf, hexEncode, utf8Decode } from '../support/bytes.js';
import { utf8Encode } from '../../src/bytes.js';
import { generateEd25519KeyPair } from '../support/keys.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  ContractBuilder,
  DependencyBuilder,
  PlaylistBuilder,
  PlaylistItemBuilder,
  ProvenanceBuilder,
} from '../../src/build/index.js';
import type { Contract, PlaylistItem } from '../../src/build/index.js';
import {
  CheckChainIDs,
  ContractNetwork,
  ParseChainID,
  ParseAndValidatePlaylist,
  TokenKey,
} from '../../src/index.js';
import {
  Contract as ValidateContract,
  Dependency as ValidateDependency,
  PlaylistItem as ValidatePlaylistItem,
  PlaylistItemWithPlaylistsExtension,
} from '../../src/validate/index.js';
import {
  PayloadHashString,
  SignMultiEd25519,
  VerifyMultiEd25519,
  VerifyPlaylistSignatures,
} from '../../src/sign/index.js';
import { ErrValidation } from '../../src/errors.js';

function isValidationError(err: unknown): boolean {
  return err instanceof Error && err.cause === ErrValidation;
}

const ARB = '0x47a91457a3a1f700097199fd63c039c4784384ab';

function onChainItem(contract: Record<string, unknown>): PlaylistItem {
  return {
    source: 'https://example.com/a.html',
    provenance: { type: 'onChain', contract },
  } as unknown as PlaylistItem;
}

// --- schema: shape, and agreement between chain and chainId -------------------------------

const SOLANA = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';

test('contract schema accepts a chainId whose namespace agrees with chain', () => {
  const ok: Array<Record<string, unknown>> = [
    { chain: 'evm', chainId: 'eip155:1' },
    { chain: 'evm', chainId: 'eip155:8453' },
    { chain: 'evm', chainId: 'eip155:42161', address: ARB, tokenId: '0' },
    { chain: 'tezos', chainId: 'tezos:NetXdQprcVkpaWU' },
    { chain: 'other', chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' },
  ];
  for (const contract of ok) {
    assert.doesNotThrow(() => ValidateContract(contract), JSON.stringify(contract));
  }
});

test('contract schema still accepts a legacy evm contract with no chainId', () => {
  // Every document published before v1.2.0. It must stay valid; its network is unspecified.
  assert.doesNotThrow(() => ValidateContract({ chain: 'evm', address: ARB, tokenId: '0' }));
  assert.doesNotThrow(() =>
    ValidatePlaylistItem(onChainItem({ chain: 'evm', address: ARB, tokenId: '0' }))
  );
});

test('contract schema rejects a chainId that disagrees with chain or is malformed', () => {
  const bad: Array<[string, Record<string, unknown>]> = [
    ['eip155 under tezos', { chain: 'tezos', chainId: 'eip155:1' }],
    ['tezos under evm', { chain: 'evm', chainId: 'tezos:NetXdQprcVkpaWU' }],
    ['eip155 under other', { chain: 'other', chainId: 'eip155:42161' }],
    ['tezos under other', { chain: 'other', chainId: 'tezos:NetXdQprcVkpaWU' }],
    ['tezos alias, not the network chain id', { chain: 'tezos', chainId: 'tezos:mainnet' }],
    ['eip155 reference not decimal', { chain: 'evm', chainId: 'eip155:arbitrum' }],
    ['not CAIP-2', { chain: 'other', chainId: '42161' }],
    ['chainId without chain', { chainId: 'eip155:1' }],
    ['chainId not a string', { chain: 'evm', chainId: 1 }],
    ['any chainId under bitmark', { chain: 'bitmark', chainId: SOLANA }],
  ];
  for (const [name, contract] of bad) {
    assert.throws(() => ValidateContract(contract), isValidationError, name);
  }
});

test('the rule reaches items through the core and the playlists-extension item schemas', () => {
  const good = onChainItem({ chain: 'evm', chainId: 'eip155:42161', address: ARB, tokenId: '0' });
  const bad = onChainItem({ chain: 'tezos', chainId: 'eip155:42161', address: ARB, tokenId: '0' });
  assert.doesNotThrow(() => ValidatePlaylistItem(good));
  assert.doesNotThrow(() => PlaylistItemWithPlaylistsExtension(good));
  assert.throws(() => ValidatePlaylistItem(bad), isValidationError);
  assert.throws(() => PlaylistItemWithPlaylistsExtension(bad), isValidationError);
});

test('dependency schema applies the same agreement rule', () => {
  assert.doesNotThrow(() =>
    ValidateDependency({ chain: 'evm', chainId: 'eip155:42161', uri: 'https://example.com/p5.js' })
  );
  assert.throws(
    () => ValidateDependency({ chain: 'tezos', chainId: 'eip155:42161' }),
    isValidationError
  );
  assert.throws(() => ValidateDependency({ chainId: 'eip155:42161' }), isValidationError);
  assert.throws(() => ValidateDependency({ chain: 'bitmark', chainId: SOLANA }), isValidationError);
});

test('bitmark carries no chainId, and is valid without one', () => {
  // §6: the family has one network and no registered CAIP-2 namespace.
  assert.doesNotThrow(() => ValidateContract({ chain: 'bitmark', tokenId: '1' }));
  assert.doesNotThrow(() => ValidateDependency({ chain: 'bitmark', uri: 'https://example.com/a' }));
});

// --- builders ----------------------------------------------------------------------------

test('ContractBuilder and DependencyBuilder carry chainId through ProvenanceBuilder', () => {
  const provenance = new ProvenanceBuilder()
    .type('onChain')
    .contract(
      new ContractBuilder()
        .chain('evm')
        .chainId('eip155:42161')
        .standard('erc721')
        .address(ARB)
        .tokenId('0')
    )
    .addDependency(new DependencyBuilder().chain('evm').chainId('eip155:42161').standard('other'))
    .build();
  assert.deepEqual(provenance, {
    type: 'onChain',
    contract: {
      chain: 'evm',
      chainId: 'eip155:42161',
      standard: 'erc721',
      address: ARB,
      tokenId: '0',
    },
    dependencies: [{ chain: 'evm', chainId: 'eip155:42161', standard: 'other' }],
  });
});

test('ContractBuilder rejects a chainId without chain, or one that disagrees with it', () => {
  assert.throws(() => new ContractBuilder().chainId('eip155:1').build(), isValidationError);
  assert.throws(
    () => new ContractBuilder().chain('tezos').chainId('eip155:1').build(),
    isValidationError
  );
  assert.throws(
    () => new DependencyBuilder().chain('evm').chainId('tezos:NetXdQprcVkpaWU').build(),
    isValidationError
  );
});

// --- PlaylistBuilder: dpVersion follows the producer rule -------------------------------

function playlistWith(contract: Record<string, unknown>) {
  return new PlaylistBuilder().title('T').addItem(onChainItem(contract));
}

test('PlaylistBuilder defaults to 1.2.0 when every evm contract names its network', () => {
  const withChainId = playlistWith({
    chain: 'evm',
    chainId: 'eip155:1',
    address: ARB,
    tokenId: '0',
  }).build();
  assert.equal(withChainId.dpVersion, '1.2.0');

  const noProvenance = new PlaylistBuilder()
    .title('T')
    .addItem(new PlaylistItemBuilder().source('https://example.com/a.html'))
    .build();
  assert.equal(noProvenance.dpVersion, '1.2.0');

  // tezos is RECOMMENDED, not required, so it does not hold the version back.
  const tezos = playlistWith({ chain: 'tezos', address: 'KT1abc', tokenId: '1' }).build();
  assert.equal(tezos.dpVersion, '1.2.0');
});

test('PlaylistBuilder falls back to 1.1.0 when an evm contract has no chainId', () => {
  const legacy = playlistWith({ chain: 'evm', address: ARB, tokenId: '0' }).build();
  assert.equal(legacy.dpVersion, '1.1.0');
  // The builder never invents the network.
  assert.equal((legacy.items[0].provenance?.contract as Contract).chainId, undefined);
});

test('PlaylistBuilder refuses an explicit 1.2.0 that the items do not back', () => {
  assert.throws(
    () => playlistWith({ chain: 'evm', address: ARB, tokenId: '0' }).dpVersion('1.2.0').build(),
    err =>
      err instanceof Error &&
      /dpVersion 1\.2\.0 requires chainId/.test(err.message) &&
      err.message.includes('items[0].provenance.contract')
  );
  // An explicit earlier version always stands, with or without chainId.
  const pinned = playlistWith({ chain: 'evm', address: ARB, tokenId: '0' })
    .dpVersion('1.1.0')
    .build();
  assert.equal(pinned.dpVersion, '1.1.0');
  const pinnedWithId = playlistWith({ chain: 'evm', chainId: 'eip155:1' })
    .dpVersion('1.1.0')
    .build();
  assert.equal(pinnedWithId.dpVersion, '1.1.0');
  assert.equal((pinnedWithId.items[0].provenance?.contract as Contract).chainId, 'eip155:1');
});

// --- helpers ------------------------------------------------------------------------------

test('ParseChainID splits a CAIP-2 chain id and rejects anything else', () => {
  assert.deepEqual(ParseChainID('eip155:42161'), {
    namespace: 'eip155',
    reference: '42161',
    raw: 'eip155:42161',
  });
  assert.deepEqual(ParseChainID('tezos:NetXdQprcVkpaWU'), {
    namespace: 'tezos',
    reference: 'NetXdQprcVkpaWU',
    raw: 'tezos:NetXdQprcVkpaWU',
  });
  for (const bad of ['', '1', 'eip155', 'eip155:', ':1', 'EIP155:1', 'eip155:1:0xabc', 'ab:1']) {
    assert.throws(() => ParseChainID(bad), /invalid CAIP-2 chain id/, bad);
  }
  assert.throws(() => ParseChainID(1 as unknown as string), /invalid CAIP-2 chain id/);
});

test('ContractNetwork returns the declared chainId and never assumes one', () => {
  assert.equal(ContractNetwork({ chain: 'evm', chainId: 'eip155:8453' }), 'eip155:8453');
  // The whole point of dp1#69: evm alone is not Ethereum mainnet.
  assert.equal(ContractNetwork({ chain: 'evm', address: ARB, tokenId: '0' }), undefined);
  assert.equal(ContractNetwork({ chain: 'tezos' }), undefined);
  assert.equal(ContractNetwork(undefined), undefined);
  assert.equal(ContractNetwork(null), undefined);
  assert.throws(() => ContractNetwork({ chain: 'evm', chainId: 'mainnet' }), /invalid CAIP-2/);
});

test('TokenKey is the triple, and is undefined when any part is missing', () => {
  const upper = '0x47A91457A3A1F700097199FD63C039C4784384AB';
  assert.equal(
    TokenKey({ chain: 'evm', chainId: 'eip155:42161', address: upper, tokenId: '0' }),
    `eip155:42161:${ARB}:0`
  );
  // Same address and token id on two networks are two tokens.
  assert.notEqual(
    TokenKey({ chain: 'evm', chainId: 'eip155:1', address: ARB, tokenId: '0' }),
    TokenKey({ chain: 'evm', chainId: 'eip155:42161', address: ARB, tokenId: '0' })
  );
  // Tezos addresses are case-sensitive and kept as written.
  assert.equal(
    TokenKey({
      chain: 'tezos',
      chainId: 'tezos:NetXdQprcVkpaWU',
      address: 'KT1RJ6PbjHpwc3M5rw5s2Nbmefwbuwbdxton',
      tokenId: '152',
    }),
    'tezos:NetXdQprcVkpaWU:KT1RJ6PbjHpwc3M5rw5s2Nbmefwbuwbdxton:152'
  );
  assert.equal(TokenKey({ chain: 'evm', address: ARB, tokenId: '0' }), undefined);
  assert.equal(TokenKey({ chain: 'evm', chainId: 'eip155:1', tokenId: '0' }), undefined);
  assert.equal(TokenKey({ chain: 'evm', chainId: 'eip155:1', address: ARB }), undefined);
  assert.equal(TokenKey(undefined), undefined);
});

test('CheckChainIDs reports evm contracts without chainId, from dpVersion 1.2.0 only', () => {
  const items = [
    { id: 'a', ...onChainItem({ chain: 'evm', chainId: 'eip155:1', address: ARB, tokenId: '0' }) },
    { id: 'b', ...onChainItem({ chain: 'evm', address: ARB, tokenId: '1' }) },
    {
      source: 'https://example.com/c.html',
      provenance: { type: 'seriesRegistry', contract: { chain: 'evm', seriesId: 7 } },
    },
    // Outside the rule: tezos, an unminted offChainURI edition, and an item with no provenance.
    onChainItem({ chain: 'tezos', address: 'KT1abc', tokenId: '1' }),
    {
      source: 'https://example.com/e.html',
      provenance: { type: 'offChainURI', contract: { chain: 'evm', seriesId: 1, tokenId: '2' } },
    },
    { source: 'https://example.com/f.html' },
  ];
  assert.deepEqual(CheckChainIDs({ dpVersion: '1.2.0', items }), [
    {
      index: 1,
      id: 'b',
      reason: 'items[1].provenance.contract has chain "evm" and no chainId',
    },
    { index: 2, reason: 'items[2].provenance.contract has chain "evm" and no chainId' },
  ]);
  assert.equal(CheckChainIDs({ dpVersion: '1.3.1', items }).length, 2);
  assert.equal(CheckChainIDs({ dpVersion: '2.0.0', items }).length, 2);
  // Earlier versions are not bound by the rule.
  assert.deepEqual(CheckChainIDs({ dpVersion: '1.1.0', items }), []);
  assert.deepEqual(CheckChainIDs({ dpVersion: '1.0.0', items }), []);
  assert.deepEqual(CheckChainIDs({ items }), []);
  assert.deepEqual(CheckChainIDs({ dpVersion: '1.2.0', items: [] }), []);
  assert.deepEqual(CheckChainIDs(undefined), []);
});

// --- signing: chainId is part of the signed payload --------------------------------------

// Key order here is not canonical on purpose; CANONICAL below is the same document in JCS form.
const RAW =
  '{"dpVersion":"1.2.0","title":"Network","items":[{"source":"https://example.com/a.html",' +
  '"provenance":{"type":"onChain","contract":{"chain":"evm","chainId":"eip155:42161",' +
  `"standard":"erc721","address":"${ARB}","tokenId":"0"}}}]}`;
const CANONICAL =
  '{"dpVersion":"1.2.0","items":[{"provenance":{"contract":{' +
  `"address":"${ARB}","chain":"evm","chainId":"eip155:42161","standard":"erc721","tokenId":"0"},` +
  '"type":"onChain"},"source":"https://example.com/a.html"}],"title":"Network"}';

test('payload hash covers chainId: exact canonical payload and digest', () => {
  // Computed here from the hand-written canonical form, not by the SDK: sha256(JCS + "\n").
  const want = 'sha256:' + hexEncode(sha256(utf8Encode(`${CANONICAL}\n`)));
  assert.equal(PayloadHashString(bytesOf(RAW)), want);

  // A different network, or no network, is a different signed document.
  assert.notEqual(
    PayloadHashString(bytesOf(RAW.replace('eip155:42161', 'eip155:1'))),
    PayloadHashString(bytesOf(RAW))
  );
  assert.notEqual(
    PayloadHashString(bytesOf(RAW.replace('"chainId":"eip155:42161",', ''))),
    PayloadHashString(bytesOf(RAW))
  );
});

test('a document with chainId signs, verifies, and keeps the field through parse', async () => {
  const { privateKey } = generateEd25519KeyPair();
  const raw = bytesOf(RAW);
  const sig = await SignMultiEd25519(raw, privateKey, 'curator', '2026-12-09T00:00:00Z');
  assert.doesNotThrow(() => VerifyMultiEd25519(raw, sig));

  const signed = bytesOf(JSON.stringify({ ...JSON.parse(RAW), signatures: [sig] }));
  assert.equal(VerifyPlaylistSignatures(signed)[0], true);

  // Parsing validates and hands the document back with chainId intact.
  const parsed = ParseAndValidatePlaylist(signed) as { items: PlaylistItem[] };
  assert.equal(parsed.items[0].provenance?.contract?.chainId, 'eip155:42161');
  assert.deepEqual(CheckChainIDs(parsed as never), []);

  // Rewriting the network after signing breaks the signature: only the signer names it.
  const tampered = bytesOf(utf8Decode(signed).replace('eip155:42161', 'eip155:1'));
  assert.equal(VerifyPlaylistSignatures(tampered)[0], false);
  const stripped = bytesOf(utf8Decode(signed).replace('"chainId":"eip155:42161",', ''));
  assert.equal(VerifyPlaylistSignatures(stripped)[0], false);
  assert.throws(() => VerifyMultiEd25519(tampered, sig), /payload_hash does not match/);
});
