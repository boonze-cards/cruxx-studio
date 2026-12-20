"use client";

import { useState } from "react";
import { Button } from "@heroui/react";
import { useToast } from "@/components/toast";
import type { RendererStatus as Status } from "@/lib/renderer";

const LOOK = {
  sent: { label: "sent to the bot", tone: "bg-emerald-500/15 text-emerald-400", action: "Send again" },
  none: { label: "not in the bot yet", tone: "bg-amber-500/15 text-amber-400", action: "Send to bot" },
  failed: { label: "not sent to the bot", tone: "bg-red-500/15 text-red-400", action: "Retry" },
};

/** Whether a published card reached the renderer the bot draws from, with a resend button. */
export function RendererStatus({
  cardId,
  revId,
  renderer,
  disabled,
  onChanged,
}: {
  cardId: string;
  revId: string | null;
  renderer?: Status;
  disabled?: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [sending, setSending] = useState(false);
  if (!revId || !renderer || renderer.state === "off") return null;
  const look = LOOK[renderer.state];

  async function send() {
    setSending(true);
    try {
      const res = await fetch(`/api/cards/${cardId}/renderer`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) toast.success("Sent to the bot");
      else toast.error(data.error ?? "Sending failed");
      await onChanged();
    } catch {
      toast.error("Sending failed");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${look.tone}`}>{look.label}</span>
      <Button size="sm" variant="ghost" isDisabled={disabled || sending} onPress={() => void send()}>
        {sending ? "Sending…" : look.action}
      </Button>
      {renderer.error && <span className="text-red-400">{renderer.error}</span>}
    </div>
  );
}
