import { CharacterViewClient } from "@/components/character-view";
import { AppShell } from "@/components/app-shell";

export const metadata = { title: "Character folio — Cruxx" };

export default function CharacterPage() {
  return (
    <AppShell active="registry">
      <CharacterViewClient />
    </AppShell>
  );
}
