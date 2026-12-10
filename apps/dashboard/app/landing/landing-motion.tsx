"use client";

import { useEffect } from "react";
import { LandingCursor } from "./landing-cursor";

/**
 * Landing-only motion: pointer and one-shot section settles.
 * Enhancements only; without JS the page is complete. Everything is off under
 * prefers-reduced-motion. The native cursor is never hidden on the home page.
 * Kernel chapters are static rows (Fase 4A): no scroll-linked fade.
 */
export function LandingMotion() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cleanups: Array<() => void> = [];

    if (!reduced && "IntersectionObserver" in window) {
      const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-fx]"));
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            (entry.target as HTMLElement).dataset.fx = "in";
            observer.unobserve(entry.target);
          }
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
      );

      for (const section of sections) {
        if (section.getBoundingClientRect().top > window.innerHeight * 0.85) {
          section.dataset.fx = "away";
          observer.observe(section);
        }
      }

      cleanups.push(() => observer.disconnect());
    }

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  return <LandingCursor />;
}
