export interface PayToManyExports {
  electrumPayToMany: string;
  sparrowCsv: string;
  bitcoinCoreOutputs: Record<string, string>;
  instructions: string[];
}

interface PayToManyWrapper {
  kind?: string;
  bip21SplitsOutputs?: boolean;
  usesBip70?: boolean;
  payToMany?: {
    electrumPayToMany?: string;
    sparrowCsv?: string;
    bitcoinCoreOutputs?: Record<string, string>;
    instructions?: string[];
  };
}

/** Extract wallet export formats from `bitcoin.pay_to_many` on PublicCheckoutView. */
export function extractPayToMany(
  payToMany: Record<string, unknown> | null | undefined,
): PayToManyExports | null {
  if (!payToMany || typeof payToMany !== 'object') {
    return null;
  }
  const root = payToMany as PayToManyWrapper;
  const nested = root.payToMany;
  if (nested && typeof nested === 'object') {
    const electrum =
      typeof nested.electrumPayToMany === 'string' ? nested.electrumPayToMany : '';
    const sparrow = typeof nested.sparrowCsv === 'string' ? nested.sparrowCsv : '';
    const core =
      nested.bitcoinCoreOutputs && typeof nested.bitcoinCoreOutputs === 'object'
        ? (nested.bitcoinCoreOutputs as Record<string, string>)
        : {};
    const instructions = Array.isArray(nested.instructions)
      ? nested.instructions.filter((line): line is string => typeof line === 'string')
      : [];
    if (electrum || sparrow || Object.keys(core).length > 0 || instructions.length > 0) {
      return {
        electrumPayToMany: electrum,
        sparrowCsv: sparrow,
        bitcoinCoreOutputs: core,
        instructions,
      };
    }
  }
  return null;
}