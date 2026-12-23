/**
 * Shared Bitcoin on-chain types for watch-only descriptors, multi-output plans,
 * PSBT verification, and confirmation watching.
 */

export type BitcoinNetwork = 'regtest' | 'testnet' | 'signet' | 'mainnet';

export type OutputScriptType = 'P2PKH' | 'P2WPKH' | 'P2WSH' | 'P2TR';

export type OnChainPlanKind = 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';

export interface BitcoinRpcConfig {
  url: string;
  user: string;
  password: string;
  /** Optional wallet name → /wallet/<name> endpoint */
  wallet?: string;
  timeoutMs?: number;
}

export interface BlockchainInfo {
  chain: string;
  blocks: number;
  headers: number;
  bestblockhash: string;
  difficulty: number;
  mediantime: number;
  verificationprogress: number;
  initialblockdownload: boolean;
  chainwork: string;
  size_on_disk: number;
  pruned: boolean;
}

export interface DescriptorInfo {
  descriptor: string;
  checksum: string;
  isrange: boolean;
  issolvable: boolean;
  hasprivatekeys: boolean;
}

export interface ImportDescriptorRequest {
  desc: string;
  active?: boolean;
  range?: [number, number] | number;
  next_index?: number;
  timestamp: number | 'now';
  internal?: boolean;
  label?: string;
}

export interface ImportDescriptorResult {
  success: boolean;
  warnings?: string[];
  error?: { code: number; message: string };
}

export interface DecodedScriptPubKey {
  asm?: string;
  hex?: string;
  type?: string;
  address?: string;
  addresses?: string[];
  reqSigs?: number;
}

export interface DecodedTxOutput {
  value: number;
  n: number;
  scriptPubKey: DecodedScriptPubKey;
}

export interface DecodedTxInput {
  txid: string;
  vout: number;
  sequence?: number;
}

export interface DecodedRawTransaction {
  txid: string;
  hash: string;
  version: number;
  size: number;
  vsize: number;
  weight: number;
  locktime: number;
  vin: DecodedTxInput[];
  vout: DecodedTxOutput[];
  hex?: string;
  blockhash?: string;
  confirmations?: number;
  time?: number;
  blocktime?: number;
}

export interface TxOut {
  bestblock: string;
  confirmations: number;
  value: number;
  scriptPubKey: DecodedScriptPubKey;
  coinbase: boolean;
}

export interface MempoolEntry {
  vsize: number;
  weight: number;
  time: number;
  height: number;
  descendantcount: number;
  descendantsize: number;
  ancestorcount: number;
  ancestorsize: number;
  wtxid: string;
  fees: {
    base: number;
    modified: number;
    ancestor: number;
    descendant: number;
  };
  depends: string[];
  spentby: string[];
  /** BIP125 / full-RBF signal when present */
  'bip125-replaceable'?: boolean;
}

export interface DecodedPsbtOutput {
  amount?: number;
  script?: string;
  /** Bitcoin Core decodepsbt may nest under `witness_utxo` / `redeem_script` etc. */
  [key: string]: unknown;
}

export interface DecodedPsbt {
  tx: {
    txid?: string;
    hash?: string;
    version: number;
    locktime: number;
    vin: Array<{ txid: string; vout: number; sequence?: number }>;
    vout: DecodedTxOutput[];
  };
  unknown?: Record<string, unknown>;
  inputs: unknown[];
  outputs: DecodedPsbtOutput[];
  fee?: number;
}

export interface AnalyzePsbtResult {
  inputs?: Array<{ has_utxo?: boolean; is_final?: boolean; next?: string }>;
  estimated_vsize?: number;
  estimated_feerate?: number;
  fee?: number;
  next?: string;
}

export interface WalletCreateFundedPsbtResult {
  psbt: string;
  fee: number;
  changepos: number;
}

export interface NodeProof {
  txid: string;
  merchantVout: number | null;
  feeVout: number | null;
  blockHash: string | null;
  confirmations: number;
  merchantReceivedSats: bigint;
  feeReceivedSats: bigint;
}

export interface MatchedOutput {
  vout: number;
  address: string;
  valueSats: bigint;
}
