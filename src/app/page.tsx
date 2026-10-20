"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@heroui/react";
import { CharacterStudio } from "@/components/character-studio";
import { DataWorkbench } from "@/components/data-workbench";
import { SvgStudio } from "@/components/svg-studio";
import { CardGallery } from "@/components/card-gallery";
import { ApiConsole } from "@/components/api-console";
import { ThemeToggle } from "@/components/theme-toggle";
import { ToastProvider } from "@/components/toast";

/**
 * Cruxx Studio — admin-panel shell (sidebar console).
 *
 * Sidebar carries grouped navigation + a "Console mode" switch pinned at the
 * bottom (Dataset Dashboard ⇄ SVG Studio). The Card Gallery belongs to the
 * design world but is listed in BOTH mode groups so it is always one click
 * away. Active panel deep-links via ?panel=; chosen mode persists.
 */

type Mode = "dataset" | "studio";
type PanelId = "people" | "hub" | "frames" | "gallery" | "api";

interface PanelMeta {
  label: string;
  hint: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  modes: Mode[];
}

const PANELS: Record<PanelId, PanelMeta> = {
  people: {
    label: "People & Variants",
    hint: "Character catalog",
    title: "People & Variants",
    subtitle: "Source-of-truth roster — every character, variant and print code.",
    icon: (
      <>
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </>
    ),
    modes: ["dataset"],
  },
  hub: {
    label: "Data Hub",
    hint: "Datasources · snapshots",
    title: "Data Hub",
    subtitle: "Offline datasource attach, snapshot roundtrip and the category registry.",
    icon: (
      <>
        <ellipse cx="12" cy="5" rx="9" ry="3" />
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
      </>
    ),
    modes: ["dataset"],
  },
  api: {
    label: "API Console",
    hint: "Tokens · origin allow-list",
    title: "API Console",
    subtitle: "Public creation API — bearer tokens and the strict origin allow-list.",
    icon: (
      <>
        <rect x="3" y="11" width="18" height="10" rx="2" />
        <circle cx="12" cy="5" r="2" />
        <path d="M12 7v4M7 16h10" />
      </>
    ),
    modes: ["dataset"],
  },
  gallery: {
    label: "Card Gallery",
    hint: "Live card previews",
    title: "Card Gallery",
    subtitle: "Every card compiled live — flip filters, pick a print tier, preview.",
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </>
    ),
    // Listed in both console modes — never more than one click away
    modes: ["dataset", "studio"],
  },
  frames: {
    label: "Frame Templates",
    hint: "SVG factory · themes",
    title: "Frame Templates",
    subtitle: "Design frames, wire custom variable tokens and theme palettes.",
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M7 9h10M7 13h6" />
      </>
    ),
    modes: ["studio"],
  },
};

const MODE_META: Record<Mode, { group: string; label: string; blurb: string }> = {
  dataset: { group: "Dataset", label: "Dataset Dashboard", blurb: "manage the catalog" },
  studio: { group: "Design", label: "SVG Studio", blurb: "design the frames" },
};

interface Counts {
  characters: number;
  variants: number;
  templates: number;
}

function Icon({ paths, className }: { paths: React.ReactNode; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths}
    </svg>
  );
}

export default function StudioPage() {
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("dataset");
  const [panel, setPanel] = useState<PanelId>("people");
  const [counts, setCounts] = useState<Counts>({ characters: 0, variants: 0, templates: 0 });

  const loadCounts = useCallback(async () => {
    try {
      const [charsRes, tplRes] = await Promise.all([
        fetch("/api/characters", { cache: "no-store" }),
        fetch("/api/templates", { cache: "no-store" }),
      ]);
      if (!charsRes.ok || !tplRes.ok) return;
      const chars = (await charsRes.json()) as Array<{ variants: unknown[] }>;
      const tpls = (await tplRes.json()) as unknown[];
      setCounts({
        characters: chars.length,
        variants: chars.reduce((sum, c) => sum + (c.variants?.length ?? 0), 0),
        templates: tpls.length,
      });
      try {
        const me = await fetch("/api/auth/me");
        if (me.ok) {
          const data = (await me.json()) as { username?: string };
          setUsername(data.username ?? null);
        }
      } catch {
        setUsername(null);
      }
    } catch {
      /* badges are cosmetic */
    }
  }, []);

  // Hydrate: mode from localStorage, panel from ?panel=, session name, badges
  useEffect(() => {
    const sync = () => {
      const stored = window.localStorage.getItem("cruxx.mode") as Mode | null;
      if (stored === "dataset" || stored === "studio") setMode(stored);
      const fromUrl = new URLSearchParams(window.location.search).get("panel");
      if (fromUrl && fromUrl in PANELS) setPanel(fromUrl as PanelId);
    };
    // Defer past the effect body so hydration isn't a cascading sync render
    const timer = window.setTimeout(() => {
      sync();
      void loadCounts();
    }, 0);
    // refresh badges when returning to this tab (after edits elsewhere)
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void loadCounts();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadCounts]);

  function goPanel(next: PanelId) {
    setPanel(next);
    const target = PANELS[next];
    if (!target.modes.includes(mode)) {
      setMode(target.modes[0]);
      window.localStorage.setItem("cruxx.mode", target.modes[0]);
    }
    const url = new URL(window.location.href);
    url.searchParams.set("panel", next);
    window.history.replaceState(null, "", url.toString());
  }

  const switchMode = useCallback(
    (next: Mode) => {
      setMode(next);
      window.localStorage.setItem("cruxx.mode", next);
      const firstPanel: PanelId = next === "dataset" ? "people" : "gallery";
      setPanel(firstPanel);
      const url = new URL(window.location.href);
      url.searchParams.set("panel", firstPanel);
      window.history.replaceState(null, "", url.toString());
    },
    []
  );

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const items = (Object.entries(PANELS) as Array<[PanelId, PanelMeta]>).filter(
    ([, meta]) => meta.modes.includes(mode)
  );
  const meta = PANELS[panel];
  const badgeFor = (id: PanelId): number | null =>
    id === "people" ? counts.characters : id === "frames" ? counts.templates : null;

  return (
    <ToastProvider>
      <div className="relative z-10 flex min-h-screen flex-1">
        {/* ───────────────────────── Sidebar ───────────────────────── */}
        <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-e border-border bg-card/70 backdrop-blur-xl">
          {/* Brand */}
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_0_14px_var(--glow)]">
              <Icon
                className="h-5 w-5"
                paths={
                  <>
                    <rect x="3" y="3" width="18" height="18" rx="4" />
                    <path d="M12 8v8M8 12h8" />
                  </>
                }
              />
            </div>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-sm font-bold tracking-tight">Cruxx Studio</h1>
              <p className="truncate text-[11px] text-muted-foreground">
                Character Data Engine
              </p>
            </div>
          </div>

          {/* Nav — grouped, screenshot-style */}
          <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
            <div className="space-y-1">
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                {MODE_META[mode].group}
              </p>
              {items.map(([id, m]) => {
                const Current = panel === id;
                const badge = badgeFor(id);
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
                    <Icon paths={m.icon} className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                      {m.label}
                    </span>
                    {badge !== null && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          Current
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>

          {/* ─────── Bottom: console mode switch + session ─────── */}
          <div className="border-t border-border p-2.5">
            <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
              Console mode
            </p>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/40 p-1">
              {(Object.keys(MODE_META) as Mode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => switchMode(m)}
                  className={`rounded-lg px-2 py-2 text-[11px] font-bold leading-tight transition ${
                    mode === m
                      ? "bg-primary text-primary-foreground shadow-[0_0_12px_var(--glow)]"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {m === "dataset" ? (
                    <>
                      <span className="block">Dataset</span>
                      <span className="block">Dashboard</span>
                    </>
                  ) : (
                    <>
                      <span className="block">SVG</span>
                      <span className="block">Studio</span>
                    </>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2">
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
            <Button
              size="sm"
              variant="ghost"
              onPress={() => void handleLogout()}
              className="mt-1 w-full text-muted-foreground"
            >
              Sign out
            </Button>
          </div>
        </aside>

        {/* ───────────────────────── Content ───────────────────────── */}
        <main className="min-w-0 flex-1">
          {/* Content header — title block + right actions, screenshot-style */}
          <header className="border-b border-border bg-card/50 px-5 py-4 backdrop-blur-xl sm:px-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-xl font-bold tracking-tight">{meta.title}</h2>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {meta.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="rounded-xl border border-border bg-card px-3 py-1.5 text-[11px] font-semibold text-muted-foreground">
                  {MODE_META[mode].label}
                </div>
              </div>
            </div>
          </header>

          <div className="px-5 pb-8 pt-5 sm:px-7">
            {panel === "people" && <CharacterStudio />}
            {panel === "hub" && (
              <DataWorkbench variant="page" onImported={() => void loadCounts()} />
            )}
            {panel === "gallery" && <CardGallery />}
            {panel === "api" && <ApiConsole />}
            {panel === "frames" && <SvgStudio />}
          </div>
        </main>
      </div>
    </ToastProvider>
  );
}
