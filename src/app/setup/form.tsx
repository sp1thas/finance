"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { LanguageSwitch } from "@/components/language-switch";
import { ApiError, postJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/limits";

export function SetupForm() {
  const router = useRouter();
  const t = useT("auth");
  const [code, setCode] = useState("");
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
      await postJson("/api/auth/setup", { code, password });
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("setupFailed"));
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-sm place-items-center px-5">
      <Card className="w-full">
        <CardHeader
          title={t("setupTitle")}
          description={t("setupDescription")}
        />
        <CardBody>
          <form onSubmit={submit} className="space-y-4">
            <Field label={t("setupCode")} hint={t("setupCodeHint")}>
              <Input
                type="text"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <Field label={t("password")} hint={t("passwordHint", { min: MIN_PASSWORD_LENGTH })}>
              <Input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            <Field label={t("confirmPassword")}>
              <Input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </Field>
            {mismatch ? <p className="text-[13px] text-warn">{t("mismatch")}</p> : null}
            {error ? (
              <p role="alert" className="text-[13px] text-danger">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              disabled={busy || code.trim() === "" || password.length < MIN_PASSWORD_LENGTH || password !== confirm}
              className="w-full"
            >
              {t("setPassword")}
            </Button>
          </form>
        </CardBody>
        <LanguageSwitch />
      </Card>
    </main>
  );
}
