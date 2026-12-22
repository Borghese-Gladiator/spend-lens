"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";

const Shell = dynamic(() => import("@/web/App"), { ssr: false });

export default function AppLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
