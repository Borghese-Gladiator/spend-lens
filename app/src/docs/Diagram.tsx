"use client";

import { useEffect, useState } from "react";

import { ARCHITECTURE } from "./architecture";

export function Diagram() {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    import("mermaid")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
        setSvg((await mermaid.render("architecture", ARCHITECTURE)).svg);
      })
      .catch((e) => setError(String(e)));
  }, []);

  if (error) return <p className="text-sm text-destructive">The diagram did not render: {error}</p>;
  if (!svg) return <p className="text-sm text-muted-foreground">Loading the diagram…</p>;
  return <div role="img" aria-label="Backend architecture diagram" className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />;
}
