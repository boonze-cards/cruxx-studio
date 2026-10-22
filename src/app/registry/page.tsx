import CardBoard from "@/components/card-board";
import { AppShell, PageHeader } from "@/components/app-shell";

export const metadata = { title: "Registry — Cruxx" };

export default function RegistryPage() {
  return (
    <AppShell active="registry">
      <PageHeader
        title="Registry"
        subtitle="The character roster — one image, one imposed bar. Publish bakes every edition tier."
      />
      <CardBoard />
    </AppShell>
  );
}
