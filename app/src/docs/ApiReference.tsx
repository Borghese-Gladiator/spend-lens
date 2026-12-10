"use client";

import { ApiReferenceReact } from "@scalar/api-reference-react";
import "@scalar/api-reference-react/style.css";

export default function ApiReference() {
  return (
    <ApiReferenceReact
      configuration={{
        url: "/api/openapi.json",
        forceDarkModeState: "dark",
        hideDarkModeToggle: true,
        withDefaultFonts: false,
        telemetry: false,
      }}
    />
  );
}
