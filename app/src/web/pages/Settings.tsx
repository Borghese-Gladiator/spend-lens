import Link from "next/link";

import { Button } from "@/components/ui/button";

import { api } from "../api";
import { Section, useApp } from "../shared";

export function Settings() {
  const { reloadMeta, bump } = useApp();
  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <Section title="Your data">
        <p className="mb-3 text-sm text-muted-foreground">All data is in one Postgres database. Bank tokens are encrypted. Nothing goes to an AI model unless you use Ask, and Ask only receives names (categories, accounts, tags, merchants), never transactions.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Link className="text-sm underline-offset-4 hover:underline" href="/transactions">Export transactions (Transactions → Export CSV)</Link>
          <Button variant="outline" className="border-destructive text-destructive" onClick={async () => {
            if (prompt('This deletes every account, transaction, category and bank connection. Type "delete" to continue.') !== "delete") return;
            await api("/data/delete-all", { confirm: "delete" });
            await reloadMeta();
            bump();
          }}>Delete all data</Button>
        </div>
      </Section>
      <Section title="Developers">
        <p className="mb-3 text-sm text-muted-foreground">How the backend works, and every API endpoint with a way to try it.</p>
        <a className="text-sm underline-offset-4 hover:underline" href="/docs">Developer docs</a>
      </Section>
    </div>
  );
}
