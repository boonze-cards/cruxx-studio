import DashboardContent from "@/components/dashboard";
import { AppShell, PageHeader } from "@/components/app-shell";

export const metadata = { title: "Dashboard — Cruxx" };

export default function DashboardPage() {
  return (
    <AppShell active="dashboard">
      <PageHeader
        title="Dashboard"
        subtitle="Recent cards and everything that happened — publishes, uploads, edits, wipes."
      />
      <DashboardContent />
    </AppShell>
  );
}
