"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { useToast } from "@/components/toast";

/**
 * API Console — portal for the public creation API:
 *   • mint/revoke cx_… bearer tokens
 *   • manage the strict origin allow-list
 */

interface TokenRecord {
  token_id: string;
  name: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export function ApiConsole() {
  const { toast } = useToast();
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [origins, setOrigins] = useState("");
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/api-console", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { tokens: TokenRecord[]; origins: string[] };
      setTokens(data.tokens ?? []);
      setOrigins((data.origins ?? []).join("\n"));
    } catch (error) {
      toast({ title: "Failed to load console", description: String(error), variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Reload outside the sync effect body to avoid cascading renders
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch("/api/api-console", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(String(data.error ?? `HTTP ${res.status}`));
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function issue() {
    try {
      const data = await act({ action: "issue", name: name.trim() || "bot" });
      setFreshToken(String(data.token ?? ""));
      setName("");
      toast({ title: "Token minted — shown once" });
      await reload();
    } catch (error) {
      toast({ title: "Mint failed", description: String(error), variant: "error" });
    }
  }

  async function revoke(tokenId: string) {
    try {
      await act({ action: "revoke", token_id: tokenId });
      toast({ title: "Token revoked", variant: "success" });
      await reload();
    } catch (error) {
      toast({ title: "Revoke failed", description: String(error), variant: "error" });
    }
  }

  async function saveOrigins() {
    try {
      const list = origins
        .split(/[\n,]/)
        .map((o) => o.trim())
        .filter(Boolean);
      await act({ action: "origins", origins: list });
      toast({ title: "Origin allow-list saved", description: `${list.length} origin(s)`, variant: "success" });
    } catch (error) {
      toast({ title: "Save failed", description: String(error), variant: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-sm font-bold">Public creation API</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          <code className="text-[11px]">POST /api/create/card</code> renders one card PNG
          (base64); <code className="text-[11px]">POST /api/create/drop</code> renders up to 3
          into a combined sheet. Bearer token required; browser origins must be allow-listed.
        </p>
      </div>

      {/* Origin allow-list */}
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-sm font-bold">Allowed origins</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Strict allow-list (one per line). Browser calls from any other origin get 403.
          Server-to-server callers (no Origin header) need only a token.
        </p>
        <textarea
          value={origins}
          onChange={(e) => setOrigins(e.target.value)}
          placeholder={"https://cruxx.example.com\nhttp://localhost:5173"}
          className="mt-2 h-24 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-ring"
        />
        <Button size="sm" variant="primary" className="mt-2" onPress={saveOrigins} isDisabled={busy}>
          Save origins
        </Button>
      </div>

      {/* Tokens */}
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-sm font-bold">Bearer tokens</h3>
        <div className="mt-2 flex gap-2">
          <Input
            aria-label="Token label"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Label — e.g. drop-bot"
            className="max-w-xs"
          />
          <Button size="sm" variant="primary" onPress={issue} isDisabled={busy || loading}>
            Mint token
          </Button>
        </div>

        {freshToken && (
          <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <p className="text-xs font-bold text-warning-foreground">
              Copy this now — it is shown only once:
            </p>
            <p className="mt-1 break-all font-mono text-xs">{freshToken}</p>
            <Button size="sm" variant="ghost" className="mt-1" onPress={() => setFreshToken(null)}>
              I saved it
            </Button>
          </div>
        )}

        <div className="mt-3 overflow-hidden rounded-xl border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-left uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Label</th>
                <th className="px-3 py-2">Prefix</th>
                <th className="px-3 py-2">Last used</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {tokens.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">
                    No tokens yet.
                  </td>
                </tr>
              )}
              {tokens.map((t) => (
                <tr key={t.token_id} className="border-t border-border">
                  <td className="px-3 py-2 font-semibold">{t.name}</td>
                  <td className="px-3 py-2 font-mono">{t.token_prefix}…</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {t.last_used_at ? t.last_used_at.slice(0, 16).replace("T", " ") : "never"}
                  </td>
                  <td className="px-3 py-2">
                    {t.revoked_at ? (
                      <span className="text-muted-foreground">revoked</span>
                    ) : (
                      <span className="font-bold">active</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {!t.revoked_at && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-muted-foreground"
                        onPress={() => void revoke(t.token_id)}
                        isDisabled={busy}
                      >
                        Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
