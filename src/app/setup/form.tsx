"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/limits";

export function SetupForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/auth/setup", { password });
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Setup failed");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-sm place-items-center px-5">
      <Card className="w-full">
        <CardHeader
          title="Welcome to Pennyloom"
          description="Choose a password. It protects your ledger and is stored only as a salted hash."
        />
        <CardBody>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Password" hint={`At least ${MIN_PASSWORD_LENGTH} characters. A passphrase works well.`}>
              <Input
                type="password"
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            <Field label="Confirm password">
              <Input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </Field>
            {mismatch ? <p className="text-[13px] text-warn">Passwords do not match.</p> : null}
            {error ? (
              <p role="alert" className="text-[13px] text-danger">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              disabled={busy || password.length < MIN_PASSWORD_LENGTH || password !== confirm}
              className="w-full"
            >
              Set password
            </Button>
          </form>
        </CardBody>
      </Card>
    </main>
  );
}
