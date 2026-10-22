import { ApiConsole } from "@/components/api-console";
import { AppShell, PageHeader } from "@/components/app-shell";

export const metadata = { title: "API Console — Cruxx" };

export default function ConsolePage() {
  return (
    <AppShell active="console">
      <PageHeader
        title="API Console"
        subtitle="Public creation API — bearer tokens and the strict origin allow-list."
      />
      <ApiConsole />
    </AppShell>
  );
}
