import {
  ActivationType,
  BaseFeeMode,
  CollectFeeMode,
  DammV2DynamicFeeMode,
  MigratedCollectFeeMode,
  MigrationFeeOption,
  MigrationOption,
  TokenAuthorityOption,
  TokenDecimal,
  TokenType,
  buildCurveWithMarketCap,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { GRADUATION_MCAP_USD, START_MCAP_USD, SUPPLY, TAX_BPS } from "@eq/shared";

/**
 * The Meteora DBC config every coin on a quote launches from, priced so the coin starts at $2.5k market cap and
 * graduates at $30k at the quote's current USD price:
 *  - 1B supply, 6 decimals, immutable mint and metadata, no vesting, no leftover.
 *  - A flat 3% fee on the quote side of every buy and sell, all of it to the partner — the treasury — and 0% to the
 *    creator. The treasury is the fee claimer of every config, so one wallet controls the fees of every coin.
 *  - Graduates to a Meteora DAMM v2 pool that keeps the same 3% (quote side), with 100% of the LP permanently
 *    locked to the treasury, so fees keep flowing to the Equalizer and Insurance after graduation.
 *
 * Quotes with a Token-2022 transfer fee must graduate to a Compounding DAMM v2 pool. With compoundingFeeBps 0 it
 * behaves like QuoteToken: every fee is charged in the quote and all of it is claimable.
 */
export function configParams(quoteUsd: number, quoteDecimals: number, quoteHasTransferFee = false) {
  return buildCurveWithMarketCap({
    token: {
      tokenType: TokenType.SPLToken,
      tokenBaseDecimal: TokenDecimal.SIX,
      tokenQuoteDecimal: quoteDecimals,
      tokenAuthorityOption: TokenAuthorityOption.Immutable,
      totalTokenSupply: SUPPLY,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerLinear,
        feeSchedulerParam: { startingFeeBps: TAX_BPS, endingFeeBps: TAX_BPS, numberOfPeriod: 0, totalDuration: 0 },
      },
      dynamicFeeEnabled: false,
      collectFeeMode: CollectFeeMode.QuoteToken,
      creatorTradingFeePercentage: 0,
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2,
      migrationFeeOption: MigrationFeeOption.Customizable,
      migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
      migratedPoolFee: {
        collectFeeMode: quoteHasTransferFee ? MigratedCollectFeeMode.Compounding : MigratedCollectFeeMode.QuoteToken,
        dynamicFee: DammV2DynamicFeeMode.Disabled,
        poolFeeBps: TAX_BPS,
        compoundingFeeBps: 0,
      },
    },
    liquidityDistribution: {
      partnerPermanentLockedLiquidityPercentage: 100,
      partnerLiquidityPercentage: 0,
      creatorPermanentLockedLiquidityPercentage: 0,
      creatorLiquidityPercentage: 0,
    },
    lockedVesting: {
      totalLockedVestingAmount: 0,
      numberOfVestingPeriod: 0,
      cliffUnlockAmount: 0,
      totalVestingDuration: 0,
      cliffDurationFromMigrationTime: 0,
    },
    activationType: ActivationType.Timestamp,
    initialMarketCap: START_MCAP_USD / quoteUsd,
    migrationMarketCap: GRADUATION_MCAP_USD / quoteUsd,
  });
}
