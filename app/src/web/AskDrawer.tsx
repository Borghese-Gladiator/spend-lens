import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { AnalyticsQuery, QueryResult } from "./api";
import { api, DIM_LABEL, runQuery } from "./api";
import { Chart } from "./Chart";
import { ChangeTable } from "./pages/Analysis";
import { Panel, useApp } from "./shared";

export function AskDrawer({ onClose }: { onClose: () => void }) {
  const { openDrill } = useApp();
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string; note?: string; query?: AnalyticsQuery; result?: QueryResult }>({});

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (question.trim().length < 3) return;
    setState({ busy: true });
    try {
      const res = await api<{ query: AnalyticsQuery; explanation: string }>("/ask", { question });
      setState({ note: res.explanation, query: res.query, result: await runQuery(res.query) });
    } catch (ex) {
      setState({ error: (ex as Error).message });
    }
  };

  const { query, result } = state;
  const dim = query?.dimensions[0];
  return (
    <Panel title="Ask" subtitle="Ask a question about your spending." onClose={onClose}>
      <form className="flex gap-2" onSubmit={submit}>
        <Input aria-label="Ask a question" placeholder="Top merchants last month" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <Button type="submit" disabled={state.busy}>Ask</Button>
      </form>
      {state.error && <Alert variant="destructive" role="alert" className="mt-3">{state.error}</Alert>}
      {state.note && <p className="mt-3 text-sm text-muted-foreground">{state.note}</p>}
      {query && result && (
        <div className="mt-3 overflow-x-auto">
          {query.compare !== "none" ? (
            <ChangeTable
              result={result}
              label={dim ? DIM_LABEL[dim] : "Total"}
              onPick={(v) => openDrill({ title: "Ask result", query, values: dim ? { [dim]: v } : {} })}
            />
          ) : (
            <Chart
              rows={result.rows}
              dimensions={query.dimensions}
              metric={query.metric}
              kind={query.chart ?? "auto"}
              height={320}
              onPick={(values) => openDrill({ title: "Ask result", query, values })}
            />
          )}
        </div>
      )}
    </Panel>
  );
}
