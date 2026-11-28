"use client";

import clsx from "clsx";
import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ComponentProps, type InputHTMLAttributes, type ReactNode } from "react";

export { clsx as cx };

type Variant = "primary" | "secondary" | "ghost" | "up" | "down" | "burn" | "shield";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-fg text-bg hover:bg-white disabled:bg-fg/40",
  secondary: "bg-elev-2 text-fg border border-line hover:border-line-strong hover:bg-elev-3",
  ghost: "text-muted hover:text-fg hover:bg-white/[0.04]",
  up: "bg-up text-[#04120b] hover:brightness-110 disabled:bg-up/40",
  down: "bg-down text-[#1a0308] hover:brightness-110 disabled:bg-down/40",
  burn: "bg-burn-soft text-burn border border-burn/20 hover:border-burn/40",
  shield: "bg-shield-soft text-shield border border-shield/20 hover:border-shield/40",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-xl",
  lg: "h-12 px-5 text-[15px] gap-2 rounded-xl",
};

export const buttonClass = (variant: Variant = "secondary", size: Size = "md", className?: string) =>
  clsx(
    "inline-flex items-center justify-center font-medium whitespace-nowrap select-none transition-[background,border-color,color,filter,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40",
    variants[variant],
    sizes[size],
    className,
  );

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }>(
  ({ variant = "secondary", size = "md", className, ...rest }, ref) => <button ref={ref} className={buttonClass(variant, size, className)} {...rest} />,
);
Button.displayName = "Button";

export function ButtonLink({ variant = "secondary", size = "md", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={clsx("surface", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ icon, title, aside, sub, className }: { icon?: ReactNode; title: ReactNode; aside?: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={clsx("flex items-start justify-between gap-3", className)}>
      <div className="flex items-center gap-2.5 min-w-0">
        {icon}
        <div className="min-w-0">
          <div className="text-[15px] font-medium tracking-tight text-fg">{title}</div>
          {sub && <div className="text-xs text-faint mt-0.5">{sub}</div>}
        </div>
      </div>
      {aside}
    </div>
  );
}

type Tone = "neutral" | "up" | "down" | "burn" | "shield" | "gold" | "outline";
const tones: Record<Tone, string> = {
  neutral: "bg-white/[0.05] text-muted",
  outline: "border border-line text-muted",
  up: "bg-up-soft text-up",
  down: "bg-down-soft text-down",
  burn: "bg-burn-soft text-burn",
  shield: "bg-shield-soft text-shield",
  gold: "bg-gold/10 text-gold",
};
export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={clsx("inline-flex items-center gap-1 h-[22px] px-2 rounded-md text-[11px] font-medium whitespace-nowrap", tones[tone], className)}>{children}</span>;
}

export function IconTile({ tone = "neutral", children, className }: { tone?: "neutral" | "burn" | "shield" | "up"; children: ReactNode; className?: string }) {
  const t = { neutral: "bg-white/[0.05] text-muted", burn: "bg-burn-soft text-burn", shield: "bg-shield-soft text-shield", up: "bg-up-soft text-up" }[tone];
  return <div className={clsx("grid place-items-center size-8 rounded-lg shrink-0", t, className)}>{children}</div>;
}

export function Stat({ label, value, sub, tone, className, big }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "burn" | "shield" | "up" | "down"; className?: string; big?: boolean }) {
  const color = tone ? { burn: "text-burn", shield: "text-shield", up: "text-up", down: "text-down" }[tone] : "text-fg";
  return (
    <div className={clsx("min-w-0", className)}>
      <div className="eyebrow truncate">{label}</div>
      <div className={clsx("num font-medium tracking-tight mt-1 truncate", big ? "text-2xl sm:text-[28px]" : "text-lg", color)}>{value}</div>
      {sub && <div className="text-xs text-faint mt-0.5 truncate">{sub}</div>}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
  size = "md",
}: {
  value: T;
  options: { value: T; label: ReactNode; activeClass?: string }[];
  onChange: (v: T) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div className={clsx("inline-flex p-1 rounded-xl bg-sunk border border-line", className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "rounded-lg font-medium transition-colors whitespace-nowrap",
            size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]",
            o.value === value ? (o.activeClass ?? "bg-elev-3 text-fg") : "text-faint hover:text-muted",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...rest }, ref) => (
  <input
    ref={ref}
    className={clsx(
      "w-full h-11 px-3.5 rounded-xl bg-sunk border border-line text-sm text-fg placeholder:text-faint outline-none transition-colors focus:border-line-strong focus:bg-black/40",
      className,
    )}
    {...rest}
  />
));
Input.displayName = "Input";

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-[13px] text-muted">{label}</span>
        {hint && <span className="text-xs text-faint">{hint}</span>}
      </div>
      {children}
    </label>
  );
}

export function Progress({ value, tone = "fg", className, height = 6 }: { value: number; tone?: "fg" | "burn" | "shield" | "up" | "eq"; className?: string; height?: number }) {
  const v = Math.max(0, Math.min(1, value || 0));
  const fill = {
    fg: "bg-fg",
    burn: "bg-burn",
    shield: "bg-shield",
    up: "bg-up",
    eq: "bg-[linear-gradient(90deg,var(--color-burn),var(--color-shield))]",
  }[tone];
  return (
    <div className={clsx("w-full rounded-full bg-white/[0.06] overflow-hidden", className)} style={{ height }}>
      <div className={clsx("h-full rounded-full transition-[width] duration-700 ease-out", fill)} style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton", className)} />;
}

export function Empty({ icon, title, body, action, className }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx("flex flex-col items-center justify-center text-center py-12 px-6", className)}>
      {icon && <div className="grid place-items-center size-10 rounded-xl bg-white/[0.04] text-faint mb-3">{icon}</div>}
      <div className="text-sm font-medium text-fg">{title}</div>
      {body && <div className="text-[13px] text-faint mt-1 max-w-sm">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Change({ value, className }: { value: number; className?: string }) {
  const up = value >= 0;
  return (
    <span className={clsx("num text-xs font-medium", up ? "text-up" : "text-down", className)}>
      {up ? "▲" : "▼"} {Math.abs(value * 100).toFixed(1)}%
    </span>
  );
}

export function LiveDot({ tone = "up" }: { tone?: "up" | "burn" | "shield" }) {
  const c = { up: "bg-up", burn: "bg-burn", shield: "bg-shield" }[tone];
  return (
    <span className="relative inline-flex size-1.5">
      <span className={clsx("absolute inset-0 rounded-full animate-ping opacity-60", c)} />
      <span className={clsx("relative inline-flex size-1.5 rounded-full", c)} />
    </span>
  );
}

export function SectionTitle({ eyebrow, title, sub, aside, className }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={clsx("flex flex-wrap items-end justify-between gap-4", className)}>
      <div>
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h2 className="text-xl sm:text-2xl font-medium tracking-tight">{title}</h2>
        {sub && <p className="text-sm text-muted mt-1.5 max-w-xl">{sub}</p>}
      </div>
      {aside}
    </div>
  );
}
