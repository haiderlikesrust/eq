/** The mark: two bars, ember over aqua — the burn and the refund — an equals sign. */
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
