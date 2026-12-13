"use client";

import { useTheme } from "@/app/components/theme-provider";
import { SunIcon, MoonIcon } from "lucide-react";
import { useEffect, useState } from "react";

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <button
        className={className ? `${className} chrome-focus` : "chrome-focus"}
        aria-label="Toggle theme"
        style={{
          width: 32,
          height: 32,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          background: "transparent",
          cursor: "pointer",
        }}
      />
    );
  }

  return (
    <button
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
      className={className ? `${className} chrome-focus` : "chrome-focus"}
      style={{
        width: 32,
        height: 32,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "var(--radius)",
        border: "1px solid var(--border)",
        background: "transparent",
        cursor: "pointer",
        color: "var(--foreground)",
        transition: "background 150ms, color 150ms",
      }}
    >
      {resolvedTheme === "dark" ? (
        <SunIcon className="h-4 w-4" />
      ) : (
        <MoonIcon className="h-4 w-4" />
      )}
    </button>
  );
}
