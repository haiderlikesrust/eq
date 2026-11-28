import clsx from "clsx";
import { brand } from "@eq/shared";

/** The mark: two bars, ember over aqua — the burn and the refund — an equals sign. Used as the app icon. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="lm-burn" x1="0" x2="1">
          <stop offset="0" stopColor="#ff7a3d" />
          <stop offset="1" stopColor="#ffb08a" />
        </linearGradient>
        <linearGradient id="lm-shield" x1="0" x2="1">
          <stop offset="0" stopColor="#b9f5ea" />
          <stop offset="1" stopColor="#5eead4" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="31" height="31" rx="9" fill="#111114" stroke="rgba(255,255,255,0.1)" />
      <rect x="8" y="10.5" width="16" height="3.6" rx="1.8" fill="url(#lm-burn)" />
      <rect x="8" y="17.9" width="16" height="3.6" rx="1.8" fill="url(#lm-shield)" />
    </svg>
  );
}

/**
 * The lockup for the navbar and footer: the same two bars, out of their box, drawn as the equals sign in front of
 * the name. Bar thickness matches the type's stems and the pair sits where an "=" sits in the line, so the mark
 * reads as part of the word instead of an icon parked next to it.
 */
export function Wordmark({ size = 18, className }: { size?: number; className?: string }) {
  const bar = size * 0.17;
  const gap = size * 0.2;
  const width = size * 0.92;
  const height = bar * 2 + gap;
  return (
    <span className={clsx("inline-flex items-center font-semibold tracking-[-0.025em] text-fg", className)} style={{ fontSize: size, gap: size * 0.4 }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="shrink-0" style={{ transform: `translateY(${size * 0.04}px)` }}>
        <defs>
          <linearGradient id="wm-burn" x1="0" x2="1">
            <stop offset="0" stopColor="#ff7a3d" />
            <stop offset="1" stopColor="#ffb08a" />
          </linearGradient>
          <linearGradient id="wm-shield" x1="0" x2="1">
            <stop offset="0" stopColor="#b9f5ea" />
            <stop offset="1" stopColor="#5eead4" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width={width} height={bar} rx={bar / 2} fill="url(#wm-burn)" />
        <rect x="0" y={bar + gap} width={width} height={bar} rx={bar / 2} fill="url(#wm-shield)" />
      </svg>
      <span className="leading-none">{brand.name}</span>
    </span>
  );
}
