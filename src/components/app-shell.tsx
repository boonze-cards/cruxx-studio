"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { useRouter, usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { ToastProvider } from "@/components/toast";

/**
 * Cruxx Studio shell — sidebar sections:
 *   OPERATE      Dashboard · Registry (character list)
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
};

export type ShellSection = "dashboard" | "registry" | "assets" | "console";

/** pages where the Registry item counts as "current" */
const REGISTRY_ACTIVE = /^\/(registry|character\/)/;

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
    })();
  }, [pathname]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  const base = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition";
  const on = "bg-accent text-accent-foreground shadow-sm";
  const off = "text-muted-foreground hover:bg-muted/60 hover:text-foreground";

  /* a character folio page highlights Registry automatically */
  const current =
    !REGISTRY_ACTIVE.test(pathname) ? active : pathname.startsWith("/character") ? "registry" : active;

  const items: Array<{ href: string; label: string; id: ShellSection; icon: string }> = [
    { href: "/", label: "Dashboard", id: "dashboard", icon: ICONS.dashboard },
    { href: "/registry", label: "Registry", id: "registry", icon: ICONS.registry },
    { href: "/assets", label: "Asset Directory", id: "assets", icon: ICONS.assets },
    { href: "/console", label: "API Console", id: "console", icon: ICONS.console },
  ];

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
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/60">
                Operate
              </p>
              {items.slice(0, 2).map((it) => (
                <Link key={it.id} href={it.href} className={`${base} ${current === it.id ? on : off}`}>
                  <NavIcon d={it.icon} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{it.label}</span>
                </Link>
              ))}
            </div>

            <div className="space-y-1">
              <p className="px-3 pb-1 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/60">
                System
              </p>
              {items.slice(2).map((it) => (
                <Link key={it.id} href={it.href} className={`${base} ${current === it.id ? on : off}`}>
                  <NavIcon d={it.icon} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{it.label}</span>
                </Link>
              ))}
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
