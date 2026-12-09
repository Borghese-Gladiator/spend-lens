import Link from "next/link";

import { Button } from "@/components/ui/button";

import { api } from "../api";
import { Page, Section, useApp } from "../shared";

export function Settings() {
  const { reloadMeta, bump } = useApp();
  return (
    <Page title="Settings" subtitle="Your data, exports, and a full reset.">
      <Section title="Your data">
        <p className="mb-4 text-sm text-muted-foreground">All data is in one Postgres database. Bank tokens are encrypted. Nothing goes to an AI model unless you use Ask, and Ask only receives names (categories, accounts, tags, merchants), never transactions.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline"><Link href="/transactions">Export transactions (Transactions → Export CSV)</Link></Button>
          <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={async () => {
            if (prompt('This deletes every account, transaction, category and bank connection. Type "delete" to continue.') !== "delete") return;
            await api("/data/delete-all", { confirm: "delete" });
            await reloadMeta();
            bump();
          }}>Delete all data</Button>
        </div>
      </Section>
      <Section title="Developers">
        <p className="mb-4 text-sm text-muted-foreground">How the backend works, and every API endpoint with a way to try it.</p>
        <Button asChild variant="outline"><a href="/docs">Developer docs</a></Button>
      </Section>
    </Page>
  );
}
