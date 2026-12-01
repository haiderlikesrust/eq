import { MONTRA_SITE, NATIVE } from "./chain";

export type QuoteSpec = {
  symbol: string;
  name: string;
  /** The asset's address on Elysium, lowercase (the zero address for native HYPE). */
  address: string;
  decimals: number;
  native: boolean;
  /** The asset's logo, as Montra's site serves it. */
  logo: string;
  /** Reference USD price, used only until live prices load (and by the demo market). */
  refUsd: number;
  /** Montra's launch row for this pair on the 3% tier, without an anti-snipe fee. */
  configId: number;
  /** The market cap a coin opens at on that row, in raw units of this asset. Montra fixes it; it is the same whatever the supply. */
  opening: string;
  /** Graduation: this many ticks above the opening price (28,200 ticks = 16.77x). */
  graduationTicks: number;
};

/**
 * The assets Montra lists as pairs, each with its 3% launch row. This is a snapshot: the live server reads the list,
 * the rows and the prices from Montra's API, and the demo market runs on this copy.
 *
 * [symbol, name, address, decimals, refUsd, configId, opening, logo file]
 */
const listed: [string, string, string, number, number, number, string, string][] = [
  ["HYPE", "Native HYPE", NATIVE, 18, 66.39, 2, "42271571026374657220", "HYPE.svg"],
  ["KNTQ", "Kinetiq Governance Token", "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0", 18, 0.2355, 408, "17744179053696925500350", "KNTQ.svg"],
  ["wNVDAx", "Wrapped NVIDIA xStock", "0x11265018bf2d5a99fb71efae73ad670203c1df44", 18, 151.79, 83, "19769745771988300419", "wNVDAx.svg"],
  ["wSPYx", "Wrapped SP500 xStock", "0x437c847644ff22cbcf0ea56896aa25504aad93b4", 18, 739.05, 88, "4591587261734665017", "wSPYx.svg"],
  ["wQQQx", "Wrapped Nasdaq xStock", "0x9039ebd84ee2a0e198eb265e692390762995872c", 18, 660.32, 93, "5074463338786993232", "wQQQx.png"],
  ["EQTSLA", "EQX Tokenized TSLA", "0x7559191f12413d122493fe43de6d0b4544c6579f", 8, 411.74, 103, "894589375", "EQTSLA.svg"],
  ["EQSPCX", "EQX Tokenized SPCX", "0x8264c91cedfe6cc078116083d5a3e198c16b1898", 8, 136.83, 98, "2480744058", "EQSPCX.svg"],
  ["EQANT", "EQX Tokenized ANT", "0x529f5b123d6782f0a09f59587bc87d86adc65652", 8, 104.79, 363, "3700761243", "EQANT.svg"],
  ["xyz:NVDA3L", "xyz:NVDA 3x Long", "0xc4be5f25dfaa81ed188db01fee37e2ed4163c8d5", 18, 0.3969, 488, "9171405254567625752649", "NVDA3L.svg"],
  ["xyz:ANT3L", "xyz:ANT 3x Long", "0xc03449cd7633b2fbe33c3b9ab49e7420f32b0b83", 18, 0.9131, 323, "4039542797233595718595", "ANT3L.svg"],
  ["MONTRA", "Montra", "0x063f7cc5339f92a5fd7baf3d22233044fda1f327", 18, 0.02909, 448, "180538044647400556779699", "MONTRA.png"],
];

export const quoteCatalog: QuoteSpec[] = listed.map(([symbol, name, address, decimals, refUsd, configId, opening, logo]) => ({
  symbol,
  name,
  address,
  decimals,
  native: address === NATIVE,
  logo: `${MONTRA_SITE}/logos/assets/${logo}`,
  refUsd,
  configId,
  opening,
  graduationTicks: 28_200,
}));
