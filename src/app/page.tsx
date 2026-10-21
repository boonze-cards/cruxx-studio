"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@heroui/react";
import { ApiConsole } from "@/components/api-console";
import CardBoard from "@/components/card-board";
import { ThemeToggle } from "@/components/theme-toggle";
import { ToastProvider } from "@/components/toast";

/**
 * Cruxx Studio — minimal portal shell.
 * Two panels: Cards (roster + bake) and API Console (tokens + origins).
 */

type PanelId = "cards" | "api";

const PANELS: Record<PanelId, { label: string; hint: string; title: string; subtitle: string }> = {
  cards: {
    label: "Cards",
    hint: "Roster · bake",
    title: "Cards",
    subtitle: "One image, one imposed bar — AREA · VARIANT · EDITION. Publish bakes every edition tier in the browser.",
  },
  api: {
    label: "API Console",
    hint: "Tokens · origins",
    title: "API Console",
    subtitle: "Public creation API — bearer tokens and the strict origin allow-list.",
  },
};

function NavIcon({ d }: { d: string }) {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export default function StudioPage() {
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelId>("cards");

  const sync = useCallback(async () => {
    try {
      const me = await fetch("/api/auth/me");
      if (me.ok) {
        const data = (await me.json()) as { username?: string };
        setUsername(data.username ?? null);
      }
    } catch {
      setUsername(null);
    }
    const fromUrl = new URLSearchParams(window.location.search).get("panel");
    if (fromUrl === "api" || fromUrl === "cards") setPanel(fromUrl);
  }, []);

  useEffect(() => {
    void sync();
  }, [sync]);

  function goPanel(next: PanelId) {
    setPanel(next);
    const url = new URL(window.location.href);
    url.searchParams.set("panel", next);
    window.history.replaceState(null, "", url.toString());
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const meta = PANELS[panel];

  return (
    <ToastProvider>
      <div className="relative z-10 flex min-h-screen flex-1">
        <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-e border-border bg-card/70 backdrop-blur-xl">
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_0_14px_var(--glow)]">
              <NavIcon d="M4 5h16v14H4zM12 9v6M9 12h6" />
            </div>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-sm font-bold tracking-tight">Cruxx Studio</h1>
              <p className="truncate text-[11px] text-muted-foreground">
                Card Engine v1
              </p>
            </div>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
            {(Object.keys(PANELS) as PanelId[]).map((id) => {
              const Current = panel === id;
              return (
                <button
                  key={id}
                  onClick={() => goPanel(id)}
                  aria-current={Current ? "page" : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition ${
                    Current
                      ? "bg-accent text-accent-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  <NavIcon d={id === "cards" ? "M4 5h16v14H4zM9 9h6M9 13h4" : "M3 11h18v10H3zM12 5v6M7 16h10"} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                    {PANELS[id].label}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-border p-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2">
              <ThemeToggle />
              <div className="ml-auto flex min-w-0 items-center gap-1.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                  {(username ?? "?").charAt(0).toUpperCase()}
                </span>
                <span className="hidden truncate text-xs font-medium sm:block">
                  {username ?? "…"}
                </span>
              </div>
            </div>
            <Button size="sm" variant="ghost" onPress={() => void handleLogout()}
              className="mt-1 w-full text-muted-foreground">
              Sign out
            </Button>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <header className="border-b border-border bg-card/50 px-5 py-4 backdrop-blur-xl sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-xl font-bold tracking-tight">{meta.title}</h2>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{meta.subtitle}</p>
              </div>
            </div>
          </header>
          <div className="px-5 pb-8 pt-5 sm:px-7">
            {panel === "cards" && <CardBoard />}
            {panel === "api" && <ApiConsole />}
          </div>
        </main>
      </div>
    </ToastProvider>
  );
}
