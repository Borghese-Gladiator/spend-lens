"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Garden, Garland } from "@/web/Flora";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) location.href = "/";
    else setError(res?.status === 401 ? "Wrong password." : "Sign in failed. Try again.");
  }

  return (
    <main className="grid min-h-screen place-items-center bg-header p-4">
      <div className="grid w-full max-w-sm gap-2">
        <Card className="gap-0 p-8">
          <form onSubmit={submit} className="grid gap-5">
            <div className="grid justify-items-center gap-3 text-center">
              <img src="/icon.svg" alt="Spend Lens logo" className="size-16 rounded-2xl shadow-md shadow-primary/30" />
              <div className="flex items-end gap-2">
                <h1 className="text-2xl font-extrabold tracking-tight">Spend Lens</h1>
                <Garland className="mb-1.5" />
              </div>
              <p className="text-muted-foreground">Sign in to see where your money went.</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                autoFocus
                required
              />
            </div>
            {error && <Alert variant="destructive" role="alert">{error}</Alert>}
            <Button type="submit" disabled={busy}>Sign in</Button>
          </form>
        </Card>
        <Garden className="mx-auto w-48" />
      </div>
    </main>
  );
}
