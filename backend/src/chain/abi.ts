import { parseAbi } from "viem";

/**
 * The parts of Montra's contracts Equalize uses, written from the ABIs Montra publishes at
 * https://montramarkets.xyz/docs/abis/<Contract>.json (and Uniswap v4's PoolManager for its Swap event).
 */

const structs = [
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct Socials { string telegram; string twitter; string discord; string website; string extra; }",
  "struct Profile { string logo; string description; Socials socials; }",
  "struct Permit { uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "struct LaunchParams { string name; string symbol; string metadataURI; Profile profile; uint256 configId; uint256 supply; bytes32 salt; address[] feeRecipients; uint16[] feeShares; uint256 firstBuyAmount; uint256 firstBuyMinOut; Permit permit; }",
  "struct LaunchConfig { uint256 moduleSetId; address quote; uint256 baseSupply; int24 tickSpacing; int24 startTick; uint24 graduationTicks; uint24 lpLineTicks; uint24 totalFeePips; uint24 totalFeeMinPips; uint24 protocolFeePips; uint24 lpFeePips; uint24 earlyBuyFeeStartPips; uint32 earlyBuyFeeWindow; address liquidityPolicy; bool liquiditySealed; uint32 streamDuration; uint16 pushBountyBps; uint128 pushFloor; bool enabled; bool exists; }",
  "struct Registration { address recipient; address quote; uint24 totalFeePips; uint24 totalFeeMinPips; uint24 protocolFeePips; uint24 lpFeePips; bool feeLocked; uint24 earlyBuyFeeStartPips; uint32 earlyBuyFeeWindow; address liquidityPolicy; bool liquiditySealed; uint24 graduationTicks; uint24 lpLineTicks; }",
  "struct SwapParams { PoolKey key; bool zeroForOne; uint128 amountIn; uint128 minAmountOut; address recipient; uint256 deadline; }",
] as const;

/**
 * The refusals a launch, a quote or a trade can come back with. A quote wraps the pool's refusal in UnexpectedRevert,
 * and the pool manager wraps a hook's in WrappedError (ERC-7751), so reading one means unwrapping up to twice.
 */
const errors = [
  "error UnexpectedRevert(bytes reason)",
  "error WrappedError(address target, bytes4 selector, bytes reason, bytes details)",
  "error TooLittleReceived(uint256 amountOut, uint256 minAmountOut)",
  "error Expired(uint256 deadline)",
  "error IncorrectValue()",
  "error InvalidRecipient()",
  "error ZeroAddress()",
  "error PastOpening()",
  "error PartialFillRejected()",
  "error NotRecipient()",
  "error UnknownPool()",
  "error FirstBuySlippage(uint256 received, uint256 minimum)",
  "error ConfigDisabled()",
  "error InvalidConfigId()",
  "error LaunchesPaused()",
  "error QuoteNotEnabled(address quote)",
  "error InvalidFeeRecipient()",
  "error InvalidFeeRoute()",
  "error EmptyString()",
] as const;

export const errorsAbi = parseAbi(errors);

export const registryAbi = parseAbi(["function get(bytes32 key) view returns (address)", "function hooks() view returns (address[])"]);

export const factoryAbi = parseAbi([
  ...structs,
  ...errors,
  "function launch(LaunchParams p) payable returns (address token, bytes32 poolId)",
  "function getConfig(uint256 id) view returns (LaunchConfig cfg)",
  "function launchFee() view returns (uint256)",
  "function launchEnabled() view returns (bool)",
  "function predictTokenAddress(address sender, bytes32 salt, uint256 configId) view returns (address)",
  "event TokenLaunched(address indexed token, address indexed creator, bytes32 indexed poolId, uint256 configId, address quote, bool quoteIsCurrency0, uint256 supply, int24 startTick, address feeRecipient, bool feeLocked, uint256 firstBuyIn, uint256 firstBuyOut)",
]);

export const hookAbi = parseAbi([
  ...structs,
  ...errors,
  "function poolKey(bytes32 poolId) view returns (PoolKey)",
  "function claim(bytes32 poolId, address to) returns (uint256 amount)",
  "event PoolRegistered(bytes32 indexed poolId, address indexed recipient, Registration registration)",
  "event FeeAccrued(bytes32 indexed poolId, bool zeroForOne, int256 amountSpecified, uint256 fee, uint256 protocolPart)",
  "event Graduated(bytes32 indexed poolId)",
  "event CreatorFeesClaimed(bytes32 indexed poolId, address indexed to, uint256 amount)",
]);

export const lensAbi = parseAbi(["function creatorClaimable(address hook, bytes32 poolId) view returns (uint256)"]);

export const routerAbi = parseAbi([
  ...structs,
  ...errors,
  "function quoteExactIn(PoolKey key, bool zeroForOne, uint128 amountIn) returns (uint256)",
  "function swapExactIn(SwapParams s) payable returns (uint256 amountOut)",
  "event Swapped(bytes32 indexed poolId, address indexed sender, address indexed recipient, bool zeroForOne, uint256 amountIn, uint256 amountOut)",
]);

export const tokenAbi = parseAbi([
  ...structs,
  "function burn(uint256 amount)",
  "function getTokenInfo() view returns (address creator_, string logo_, string description_, Socials socials_)",
  "function metaURI() view returns (string)",
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function transfer(address to, uint256 value) returns (bool)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const poolManagerAbi = parseAbi(["event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)"]);
