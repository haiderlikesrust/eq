"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";

export type HowSection = { id: string; label: string };

/** Highlights the section being read: the last one whose heading has passed the top third of the screen. */
function useActive(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const line = window.innerHeight * 0.33;
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = ids[ids.length - 1];
      setActive(current);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ids]);
  return active;
}

/** Desktop: a sticky list of the sections. Phones: a row of chips at the top. */
export function HowNav({ sections }: { sections: HowSection[] }) {
  const [ids] = useState(() => sections.map((s) => s.id));
  const active = useActive(ids);
  return (
    <>
      <nav className="hidden lg:block sticky top-24 self-start" aria-label="On this page">
        <div className="eyebrow mb-3">On this page</div>
        <ol className="space-y-0.5 border-l border-line">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className={clsx(
                  "-ml-px flex items-center gap-2.5 border-l py-1.5 pl-3 text-[13px] transition-colors",
                  active === s.id ? "border-fg text-fg" : "border-transparent text-faint hover:text-muted",
                )}
              >
                <span className="num text-[11px] w-4 text-faint">{String(i + 1).padStart(2, "0")}</span>
                {s.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <nav className="lg:hidden -mx-4 px-4 flex gap-1.5 overflow-x-auto no-scrollbar" aria-label="On this page">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="shrink-0 h-8 px-3 rounded-full border border-line text-xs text-muted inline-flex items-center">
            {s.label}
          </a>
        ))}
      </nav>
    </>
  );
}
