"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useToast } from "@/components/toast";
import { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg } from "@/lib/cardSvg";
import { EDITIONS } from "@/lib/editions";

/**
 * Dashboard — the state of the studio at a glance:
 * ledger totals, the most recently touched cards, and the live
 * activity feed (publishes, uploads, edits, deletions…).
 */

interface Totals {
  characters: number;
  cards: number;
  published: number;
  ready_to_publish: number;
  revisions: number;
}

interface RecentCard {
  card_id: string;
  character_id: string;
  character_name: string;
  area: string;
  variant: string;
  edition: string;
  image: string | null;
  status: "draft" | "published";
  rev_id: string | null;
  has_working: boolean;
  updated_at: string;
}

interface ActivityEvent {
  id: string;
  at: string;
  action: string;
  target: string | null;
  detail: Record<string, unknown>;
}

const ACTION_LABEL: Record<string, string> = {
  "character.created": "Character created",
  "character.updated": "Character updated",
  "character.deleted": "Character deleted",
  "variant.opened": "Variant opened",
  "art.uploaded": "Artwork uploaded",
  "working.saved": "Working image saved",
  "working.cleared": "Working image cleared",
  "card.reopened": "Card reopened",
  "card.deleted": "Card deleted",
  "publish.published": "Published",
  "publish.overwrite": "Hard overwrite",
  "renderer.sent": "Sent to bot",
  "renderer.failed": "Not sent to bot",
};

const ACTION_TONE: Record<string, string> = {
  "publish.published": "bg-emerald-500/15 text-emerald-400",
  "publish.overwrite": "bg-orange-500/15 text-orange-400",
  "renderer.sent": "bg-emerald-500/15 text-emerald-400",
  "renderer.failed": "bg-red-500/15 text-red-400",
  "character.created": "bg-sky-500/15 text-sky-400",
  "character.deleted": "bg-red-500/15 text-red-400",
  "card.deleted": "bg-red-500/15 text-red-400",
  default: "bg-muted text-muted-foreground",
};

function barPreview(area: string, variant: string, edition: string): string {
  const meta = EDITIONS.find((e) => e.id === edition) ?? EDITIONS[0];
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    barOverlaySvg({ area, variant, edition: meta.label, accent: meta.accent })
  )}`;
}

function timeAgo(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function eventText(e: ActivityEvent): { line: string; link?: { href: string; label: string } } {
  const d = e.detail;
  switch (e.action) {
    case "character.created":
      return { line: `created character ${d.name ?? e.target}`, link: { href: `/character/${e.target}`, label: "folio" } };
    case "character.updated":
      return { line: `updated ${d.name ?? d.area ?? e.target} (rename / re-area)`, link: { href: `/character/${e.target}`, label: "folio" } };
    case "character.deleted":
      return { line: `${e.target} deleted — ${d.artifacts_removed ?? 0} artifacts removed`, link: { href: "/registry", label: "registry" } };
    case "variant.opened":
      return { line: `opened draft ${e.target} (${d.variant})`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "art.uploaded":
      return { line: `${e.target} — uploaded artwork ${d.image ?? ""}`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "working.saved":
      return { line: `${e.target} — editor Save persisted working image`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "working.cleared":
      return { line: `${e.target} — working image cleared, back to raw art`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "card.reopened":
      return { line: `${e.target} reopened for editing`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "card.deleted":
      return { line: `${e.target} deleted${d.force ? " (hard: all revisions + artifacts)" : " (draft)"}`, link: { href: "/registry", label: "registry" } };
    case "publish.published":
      return { line: `${e.target} published as ${d.rev_id ?? "?"} · tiers ${(d.tiers as string[] | undefined)?.join(", ") ?? ""}${d.edited ? " (edited bake)" : ""}`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "publish.overwrite":
      return { line: `${e.target} hard-overwritten as ${d.rev_id ?? "?"} — prior history wiped`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "renderer.sent":
      return { line: `${e.target} sent to the bot's renderer`, link: { href: `/studio/${e.target}`, label: "studio" } };
    case "renderer.failed":
      return { line: `${e.target} not sent — ${d.error ?? "unknown error"}`, link: { href: `/studio/${e.target}`, label: "studio" } };
    default:
      return { line: `${e.action} ${e.target ?? ""}` };
  }
}

export default function Dashboard() {
  const toast = useToast();
  const [totals, setTotals] = useState<Totals | null>(null);
  const [cards, setCards] = useState<RecentCard[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        totals: Totals;
        cards: RecentCard[];
        activity: ActivityEvent[];
      };
      setTotals(data.totals);
      setCards(data.cards);
      setActivity(data.activity);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="px-5 pb-8 pt-5 sm:px-7">
      {/* totals */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Characters", value: totals?.characters, href: "/registry" },
          { label: "Cards", value: totals?.cards, href: "/registry" },
          { label: "Published", value: totals?.published, tone: "emerald" as const, href: "/registry" },
          { label: "Ready to publish", value: totals?.ready_to_publish, tone: "amber" as const, href: "/registry" },
          { label: "Revisions", value: totals?.revisions, tone: "sky" as const },
        ].map((t) => (
          <Link
            key={t.label}
            href={t.href ?? "#"}
            className="rounded-2xl border border-border bg-card/70 p-4 transition hover:border-foreground/20"
          >
            <p className={`text-2xl font-bold tracking-tight ${t.tone === "emerald" ? "text-emerald-400" : t.tone === "amber" ? "text-amber-400" : t.tone === "sky" ? "text-sky-400" : ""}`}>
              {totals ? t.value : "…"}
            </p>
            <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground/70">
              {t.label}
            </p>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* recent cards */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
            Recent cards
          </h2>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : cards.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No cards yet — <Link href="/registry" className="underline">add a character</Link>.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
              {cards.map((k) => (
                <Link
                  key={k.card_id}
                  href={`/studio/${k.card_id}`}
                  className="group space-y-2"
                >
                  <div
                    className="relative overflow-hidden rounded-xl border border-border bg-muted/40"
                    style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
                  >
                    {k.image ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={k.has_working ? `/api/cards/${k.card_id}/image?edited=1&v=${Date.now()}` : `/api/cards/${k.card_id}/image?v=${Date.now()}`}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-[1.02]"
                        />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={barPreview(k.area, k.variant, k.edition)}
                          alt=""
                          className="absolute inset-0 h-full w-full"
                        />
                      </>
                    ) : (
                      <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
                        no artwork
                      </div>
                    )}
                  </div>
                  <div className="leading-tight">
                    <p className="truncate text-[12px] font-bold">{k.character_name}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {k.variant} · {k.edition}
                      {" · "}
                      <span className={k.status === "published" ? "text-emerald-400" : "text-amber-400"}>
                        {k.status}
                      </span>
                      {" · "}
                      {timeAgo(k.updated_at)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* activity */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
              Activity
            </h2>
            <button onClick={() => void load()} className="text-[11px] text-muted-foreground hover:underline">
              refresh
            </button>
          </div>
          <div className="max-h-[70vh] space-y-1 overflow-y-auto pr-1">
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : activity.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
            ) : (
              activity.map((e) => {
                const tone = ACTION_TONE[e.action] ?? ACTION_TONE.default;
                const { line, link } = eventText(e);
                return (
                  <div key={e.id} className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/40">
                    <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider ${tone}`}>
                      {ACTION_LABEL[e.action] ?? e.action}
                    </span>
                    <p className="min-w-0 flex-1 text-[11px] leading-snug text-foreground/90">
                      {line}{" "}
                      {link && (
                        <Link href={link.href} className="font-semibold text-muted-foreground hover:underline">
                          {link.label} ↗
                        </Link>
                      )}
                      <span className="block text-[9px] text-muted-foreground/50">{timeAgo(e.at)}</span>
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
