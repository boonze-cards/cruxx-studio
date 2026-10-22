"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useToast, ToastProvider } from "@/components/toast";
import { AppShell, PageHeader } from "@/components/app-shell";

/**
 * Asset Directory — direct explorer of the object store (S3-flat bucket):
 * one folder level at a time (art/, cards/<rev_id>/…), click an object to
 * preview it in place; images render inline, everything else downloads.
 */

interface ObjectSummary {
  key: string;
  size: number;
  modified: string;
}

interface Directory {
  prefix: string;
  prefixes: string[];
  objects: ObjectSummary[];
  truncated: boolean;
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|svg)$/i;

function bytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

function objectUrl(key: string): string {
  return `/api/storage/object?key=${encodeURIComponent(key)}`;
}

function AssetExplorer() {
  const toast = useToast();
  const [dir, setDir] = useState<Directory | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ObjectSummary | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(
    async (prefix: string) => {
      setLoading(true);
      try {
        const res = await fetch(`/api/storage/list?prefix=${encodeURIComponent(prefix)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const { error } = await res.json().catch(() => ({ error: "Listing failed" }));
          toast.error(error);
          return;
        }
        const data = (await res.json()) as Directory;
        setDir(data);
        setQuery("");
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void load("/");
  }, [load]);

  function enter(prefix: string) {
    setSelected(null);
    void load(prefix);
  }

  const q = query.trim().toLowerCase();
  const folders = (dir?.prefixes ?? []).filter((p) => !q || p.toLowerCase().includes(q));
  const files = (dir?.objects ?? []).filter((o) => !q || o.key.toLowerCase().includes(q));

  /* breadcrumb path pieces after the bucket root */
  const crumbs = dir && dir.prefix !== "/" ? dir.prefix.replace(/\/$/, "").split("/") : [];


  return (
    <div className="px-5 pb-10 pt-5 sm:px-7">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* breadcrumb */}
        <nav className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground">
          <button
            onClick={() => enter("/")}
            className={`rounded px-1.5 py-0.5 font-semibold hover:bg-muted ${crumbs.length === 0 ? "text-foreground" : "hover:text-foreground"}`}
          >
            bucket
          </button>
          {crumbs.map((seg, i) => {
            const p = `${crumbs.slice(0, i + 1).join("/")}/`;
            const last = i === crumbs.length - 1;
            return (
              <span key={p} className="flex items-center gap-1">
                <span>/</span>
                <button
                  onClick={() => enter(p)}
                  className={`rounded px-1.5 py-0.5 font-semibold hover:bg-muted ${last ? "text-foreground" : "hover:text-foreground"}`}
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </nav>

        <input
          aria-label="Filter keys"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter this level…"
          className="ml-auto w-52 rounded-lg border border-border bg-background px-3 py-1.5 text-xs outline-none focus:border-foreground/30"
        />
        <button
          onClick={() => selected && enter(dir?.prefix ?? "/")}
          className="rounded-md border border-border px-2.5 py-1.5 text-xs font-semibold hover:bg-muted"
        >
          Refresh
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* listing */}
        <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
          {loading ? (
            <p className="p-4 text-sm text-muted-foreground">Listing store…</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-[9px] font-bold uppercase tracking-widest text-muted-foreground/70">
                  <th className="px-4 py-2">Name</th>
                  <th className="w-24 px-2 py-2">Size</th>
                  <th className="w-40 px-2 py-2">Modified</th>
                  <th className="w-16 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {folders.map((p) => (
                  <tr
                    key={p}
                    onClick={() => enter(p)}
                    className="cursor-pointer border-b border-border/60 hover:bg-muted/40"
                  >
                    <td className="px-4 py-2.5">
                      <span className="mr-2 inline-block text-muted-foreground">📁</span>
                      <span className="font-semibold">{p.replace(/\/$/, "").split("/").pop()?.slice(0, 60)}</span>
                    </td>
                    <td className="px-2 py-2.5 text-muted-foreground">—</td>
                    <td className="px-2 py-2.5 text-muted-foreground">—</td>
                    <td />
                  </tr>
                ))}
                {files.map((o) => {
                  const isImage = IMAGE_EXT.test(o.key);
                  return (
                    <tr
                      key={o.key}
                      onClick={() => {
                        setSelected(o);
                      }}
                      className={`cursor-pointer border-b border-border/60 hover:bg-muted/40 ${
                        selected?.key === o.key ? "bg-muted/40" : ""
                      }`}
                    >
                      <td className="truncate px-4 py-2.5">
                        <span className="mr-2">{isImage ? "🖼️" : "📄"}</span>
                        {o.key.replace(/\/$/, "").split("/").pop()}
                      </td>
                      <td className="px-2 py-2.5 text-muted-foreground">{bytes(o.size)}</td>
                      <td className="px-2 py-2.5 text-muted-foreground">
                        {o.modified ? new Date(o.modified).toLocaleString() : "—"}
                      </td>
                      <td className="px-2 py-2.5">
                        <a
                          href={objectUrl(o.key)}
                          target="_blank"
                          rel="noopener"
                          onClick={(e) => e.stopPropagation()}
                          className="text-muted-foreground hover:text-foreground hover:underline"
                        >
                          open ↗
                        </a>
                      </td>
                    </tr>
                  );
                })}
                {folders.length === 0 && files.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                      Empty directory.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {dir?.truncated && (
            <p className="px-4 py-1.5 text-[10px] text-muted-foreground/70">
              Listing truncated (1000 keys) — narrow the filter or go deeper.
            </p>
          )}
        </div>

        {/* preview panel */}
        <div className="rounded-2xl border border-border bg-card/70">
          {!selected && (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm font-semibold text-muted-foreground">No object selected</p>
              <p className="text-[11px] text-muted-foreground/70">
                Click a row to preview. Images render inline; other files open raw.
              </p>
            </div>
          )}
          {selected && (
            <div className="space-y-3 p-4">
              <div className="min-w-0">
                <code className="block break-all text-[11px] font-semibold">{selected.key}</code>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {bytes(selected.size)}
                  {selected.modified ? ` · ${new Date(selected.modified).toLocaleString()}` : ""}
                </p>
              </div>
              {IMAGE_EXT.test(selected.key) ? (
                <div className="flex max-h-[70vh] items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/30">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${objectUrl(selected.key)}&v=${selected.key}`}
                    alt={selected.key}
                    className="max-h-[70vh] w-auto max-w-full object-contain"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-border bg-muted/30 p-4 text-center text-[11px] text-muted-foreground">
                  Non-image object — use “open ↗” or download below.
                </div>
              )}
              <div className="flex gap-2">
                <a
                  href={objectUrl(selected.key)}
                  target="_blank"
                  rel="noopener"
                  className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted"
                >
                  Download ↗
                </a>
                {selected.key.startsWith("art/c_") && (
                  <Link
                    href={`/studio/c_${selected.key.slice("art/c_".length).split(".")[0]}`}
                    className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted"
                  >
                    Open in Studio ↗
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AssetExplorerPage() {
  return (
    <AppShell active="assets">
      <PageHeader
        title="Asset Directory"
        subtitle="Direct explorer of the blob store — every raw artwork, working image and baked artifact."
      />
      <AssetExplorer />
    </AppShell>
  );
}
