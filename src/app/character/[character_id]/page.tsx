import { CharacterViewClient } from "@/components/character-view";
import { AppShell, PageHeader } from "@/components/app-shell";

export const metadata = { title: "Character folio — Cruxx" };

export default function CharacterPage() {
  return (
    <AppShell active="registry">
      <PageHeader
        title="Character folio"
        subtitle="Every variant card, every revision, every artifact — and every destructive operation."
      />
      <CharacterViewClient />
    </AppShell>
  );
}
