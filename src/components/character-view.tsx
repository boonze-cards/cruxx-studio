"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { useToast, ToastProvider } from "@/components/toast";
import { SimpleSelect } from "@/components/simple-select";
import { CardTile, type CardData, type RevisionRow } from "@/components/card-tile";
import { AREA_OPTIONS } from "@/lib/areas";

/**
 * Character dossier — everything about one character in one place:
 * identity (rename / re-area), every variant card with its full info block,
 * every revision of every card with per-type artifact thumbnails, live
 * totals, and the destructive ops (delete card / delete character).
 */

interface DossierPayload {
  character: {
    character_id: string;
    name: string;
    area: string;
    created_at: string;
  };
  cards: Array<
    CardData & {
      revisions: Array<
        RevisionRow & {
          variants: Record<string, string>;
          schema_version: number;
        }
      >;
    }
  >;
  totals: {
    variants: number;
    published: number;
    revisions: number;
    artifacts: number;
  };
}

export function CharacterViewClient() {
  return (
    <ToastProvider>
      <Suspense
        fallback={
          <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
            Loading dossier…
          </div>
        }
      >
        <Dossier />
      </Suspense>
    </ToastProvider>
  );
}

function Dossier() {
  const toast = useToast();
  const params = useParams<{ character_id: string }>();
  const characterId = params.character_id;

  const [data, setData] = useState<DossierPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/characters/${characterId}`, { cache: "no-store" });
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) return;
      const payload = (await res.json()) as DossierPayload;
      setData(payload);
      setNameDraft(payload.character.name);
    } finally {
      setLoading(false);
    }
  }, [characterId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function patchCharacter(fields: { name?: string; area?: string }) {
    setBusy(true);
    try {
      const res = await fetch(`/api/characters/${characterId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Update failed" }));
        toast.error(error);
        return;
      }
      toast.success("Character updated");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function deleteCharacter() {
    const c = data?.character;
    if (!c) return;
    if (
      !window.confirm(
        `DELETE CHARACTER "${c.name}"?\n\nRemoves ALL ${data?.totals.variants ?? "?"} variant cards, ` +
          `ALL ${data?.totals.revisions ?? "?"} revisions and ALL ${data?.totals.artifacts ?? "?"} ` +
          `baked artifacts from the ledger and the object store. Nothing is recoverable.`
      )
    ) {
      return;
    }
    const typed = window.prompt(
      `Type the character id to confirm deletion:\n${c.character_id}`
    );
    if (typed !== c.character_id) {
      toast.error("Confirmation did not match — nothing deleted");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/characters/${characterId}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: c.character_id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error ?? "Delete failed");
        return;
      }
      toast.success(`Deleted ${c.character_id} (${payload.artifacts_removed} artifacts removed)`);
      window.location.href = "/";
    } finally {
      setBusy(false);
    }
  }

  if (notFound) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">No character with id.</p>
        <Link href="/" className="text-xs underline">
          ← back to the roster board
        </Link>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Loading dossier…
      </div>
    );
  }

  const { character, cards, totals } = data;

  return (
    <div className="mx-auto min-h-dvh w-full max-w-5xl space-y-6 px-6 py-8">
      {/* breadcrumb */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Link href="/" className="hover:underline">
          ← Board
        </Link>
        <span>/</span>
        <code>{character.character_id}</code>
      </div>

      {/* header */}
      <header className="space-y-3 rounded-2xl border border-border bg-card/70 p-5">
        <div className="flex flex-wrap items-center gap-3">
          {editingName ? (
            <>
              <Input
                aria-label="Character name"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-64"
              />
              <Button
                size="sm"
                variant="primary"
                isDisabled={busy}
                onPress={() => {
                  const name = nameDraft.trim();
                  if (name && name !== character.name) void patchCharacter({ name });
                  setEditingName(false);
                }}
              >
                Save name
              </Button>
              <Button size="sm" variant="ghost" isDisabled={busy}
                onPress={() => {
                  setEditingName(false);
                  setNameDraft(character.name);
                }}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight">{character.name}</h1>
              <Button size="sm" variant="outline" onPress={() => setEditingName(true)}>
                Rename
              </Button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <label className="flex items-center gap-2">
            <span className="font-bold uppercase tracking-widest text-muted-foreground/70">Area</span>
            <SimpleSelect
              label="Area"
              value={character.area}
              options={AREA_OPTIONS}
              disabled={busy}
              onChange={(area) => void patchCharacter({ area })}
              className="w-36"
            />
          </label>
          <span>
            created{" "}
            <strong className="text-foreground">
              {new Date(character.created_at).toLocaleString()}
            </strong>
          </span>
          <span>
            <code>{character.character_id}</code> (immutable — bots key on it)
          </span>
        </div>

        {/* totals */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Stat label="variants" value={totals.variants} />
          <Stat label="published" value={totals.published} tone="emerald" />
          <Stat label="revisions" value={totals.revisions} tone="amber" />
          <Stat label="baked artifacts" value={totals.artifacts} tone="sky" />
        </div>

        {/* danger zone */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/5 p-3">
          <p className="text-[11px] leading-tight text-red-400/90">
            <strong>Danger zone.</strong> Deleting the character wipes every variant card,
            every revision and every artifact (raw art, working images, all 4-types bakes).
          </p>
          <Button size="sm" variant="danger" isDisabled={busy} onPress={() => void deleteCharacter()}>
            Delete character
          </Button>
        </div>
      </header>

      {/* cards */}
      <section className="space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
          Variant cards &amp; revision history
        </h2>
        {cards.length === 0 ? (
          <p className="text-sm text-muted-foreground">No variant cards yet — add one from the Board.</p>
        ) : (
          cards.map((card) => (
            <CardTile
              key={card.card_id}
              card={card}
              initWithName={character.name}
              detailed
              onChanged={() => void load()}
            />
          ))
        )}
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "emerald" | "amber" | "sky";
}) {
  const toneClass =
    tone === "emerald"
      ? "bg-emerald-500/15 text-emerald-400"
      : tone === "amber"
        ? "bg-amber-500/15 text-amber-400"
        : tone === "sky"
          ? "bg-sky-500/15 text-sky-400"
          : "bg-muted text-foreground";
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-bold ${toneClass}`}>
      {value} {label}
    </span>
  );
}
