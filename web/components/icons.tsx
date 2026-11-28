import type { SVGProps } from "react";

/**
 * The two halves of the fee, drawn for Equalize: a coin carrying the "=" mark, burning (the Equalizer buys coins back
 * and burns them) or coming back around (Insurance returns what you lost). Same size and stroke as lucide icons.
 */
type IconProps = SVGProps<SVGSVGElement>;

const base = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** The Equalizer: a coin with a flame rising from it. */
export function BurnIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path
        d="M12 2.5c1.75 1.85 3 3.3 3 5.05a3 3 0 0 1-6 0c0-.95.4-1.75 1.05-2.5.2.8.7 1.3 1.35 1.45-.15-1.4.1-2.75.6-4Z"
        fill="currentColor"
        fillOpacity={0.18}
      />
      <circle cx="12" cy="16.25" r="5.25" fill="currentColor" fillOpacity={0.18} />
      <path d="M9.9 15h4.2M9.9 17.5h4.2" strokeWidth={1.5} />
    </svg>
  );
}

/** Insurance: a coin with an arrow coming back around it. */
export function RefundIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" />
      <path d="M3.5 3.5v4h4" />
      <circle cx="12" cy="12" r="4.5" fill="currentColor" fillOpacity={0.18} />
      <path d="M10.2 10.9h3.6M10.2 13.1h3.6" strokeWidth={1.5} />
    </svg>
  );
}
