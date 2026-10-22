"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { ThemeToggle } from "@/components/theme-toggle";
import { ToastProvider } from "@/components/toast";
import { useRouter } from "next/navigation";

/**
 * Cruxx Studio shell — sidebar sections:
 *   OPERATE      Dashboard · Registry
 *   CHARACTERS   live roster (Character folios)
 *   SYSTEM       Asset Directory · API Console
 */

function NavIcon({ d }: { d: string }) {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  dashboard: "M4 13h6V4H4v9Zm0 7h6v-4H4v4Zm10 0h6V11h-6v9Zm0-16v6h6V4h-6Z",
  registry: "M4 6h16M4 12h16M4 18h10",
  assets: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  console: "M4 5h16v14H4zM8 9l2 3-2 3M12 15h4",
  folio: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5",
};

export type ShellSection = "dashboard" | "registry" | "folio" | "assets" | "console";

export function AppShell({
  active,
  children,
}: {
  active: ShellSection;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [username, setUsername] = useState<string | null>(null);
  const [characters, setCharacters] = useState<
    Array<{ character_id: string; name: string; area: string }>
  >([]);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const me = await fetch("/api/auth/me");
        if (me.ok) {
          const data = (await me.json()) as { username?: string };
          setUsername(data.username ?? null);
        }
      } catch {
        /* signed-out shell still renders */
      }
      try {
        const res = await fetch("/api/characters", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as {
            characters: Array<{ character_id: string; name: string; area: string }>;
          };
          setCharacters(data.characters);
        }
      } catch {
        /* roster refreshes on next navigation */
      }
    })();
  }, [pathname /* re-pull roster when moving between pages */]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const base = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition";
  const on = "bg-accent text-accent-foreground shadow-sm";
  const off = "text-muted-foreground hover:bg-muted/60 hover:text-foreground";

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const sorted = [...characters].sort((a, b) => a.name.localeCompare(b.name));
    return q ? sorted.filter((c) => c.name.toLowerCase().includes(q) || c.character_id.includes(q)) : sorted;
  }, [characters, filter]);

  return (
    <ToastProvider>
      <div className="relative z-10 flex min-h-screen flex-1">
        <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-e border-border bg-card/70 backdrop-blur-xl">
          {/* brand */}
          <Link href="/" className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_0_14px_var(--glow)]">
              <NavIcon d="M4 5h16v14H4zM12 9v6M9 12h6" />
            </div>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-sm font-bold tracking-tight">Cruxx Studio</h1>
              <p className="truncate text-[11px] text-muted-foreground">Card Engine v1</p>
            </div>
          </Link>

          <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
            {/* OPERATE */}
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/60">
                Operate
              </p>
              <Link href="/" className={`${base} ${active === "dashboard" ? on : off}`}>
                <NavIcon d={ICONS.dashboard} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">Dashboard</span>
              </Link>
              <Link href="/registry" className={`${base} ${active === "registry" ? on : off}`}>
                <NavIcon d={ICONS.registry} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">Registry</span>
              </Link>
            </div>

            {/* CHARACTERS */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-3 pb-1">
                <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/60">
                  Characters
                </p>
                <span className="text-[9px] font-bold text-muted-foreground/50">
                  {characters.length}
                </span>
              </div>
              {characters.length > 4 && (
                <Input
                  aria-label="Filter characters"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter…"
                  className="mx-1 w-[calc(100%-0.5rem)]"
                />
              )}
              {shown.map((c) => (
                <Link
                  key={c.character_id}
                  href={`/character/${c.character_id}`}
                  className={`${base} ${
                    active === "folio" && pathname === `/character/${c.character_id}` ? on : off
                  }`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold text-foreground">
                    {c.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                    {c.name}
                  </span>
                  <span className="shrink-0 text-[9px] font-bold uppercase text-muted-foreground/50">
                    {c.area.slice(0, 4)}
                  </span>
                </Link>
              ))}
              {characters.length === 0 && (
                <p className="px-3 py-1 text-[11px] text-muted-foreground/70">Roster loading…</p>
              )}
              <Link
                href="/registry"
                className={`${base} text-muted-foreground/60 hover:text-foreground`}
              >
                <NavIcon d="M12 5v14M5 12h14" />
                <span className="truncate text-[12px] font-semibold">New character…</span>
              </Link>
            </div>

            {/* SYSTEM */}
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/60">
                System
              </p>
              <Link href="/assets" className={`${base} ${active === "assets" ? on : off}`}>
                <NavIcon d={ICONS.assets} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                  Asset Directory
                </span>
              </Link>
              <Link href="/console" className={`${base} ${active === "console" ? on : off}`}>
                <NavIcon d={ICONS.console} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                  API Console
                </span>
              </Link>
            </div>
          </nav>

          {/* user */}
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

        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </ToastProvider>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="border-b border-border bg-card/50 px-5 py-4 backdrop-blur-xl sm:px-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold tracking-tight">{title}</h2>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
    </header>
  );
}
