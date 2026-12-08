"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { LanguageSwitch } from "@/components/language-switch";
import { ApiError, postJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const t = useT("auth");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/auth/login", { password });
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("signInFailed"));
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-sm place-items-center px-5">
      <Card className="w-full">
        <CardHeader title="Pennyloom" description={t("loginDescription")} />
        <CardBody>
          <form onSubmit={submit} className="space-y-4">
            <Field label={t("password")}>
              <Input
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            {error ? (
              <p role="alert" className="text-[13px] text-danger">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" disabled={busy || !password} className="w-full">
              {t("signIn")}
            </Button>
          </form>
        </CardBody>
        <LanguageSwitch />
      </Card>
    </main>
  );
}
