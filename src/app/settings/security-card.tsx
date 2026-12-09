"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, LogOut } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { ApiError, deleteJson, postJson } from "@/lib/client";
import { useFormat, useT } from "@/lib/i18n/client";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/limits";

type SessionRow = { id: string; createdAt: string; lastSeenAt: string; userAgent: string | null; current: boolean };

/** Sign-in sessions, "sign out everywhere" and the password change (#116). */
export function SecurityCard({ sessions }: { sessions: SessionRow[] }) {
  const router = useRouter();
  const t = useT("settings");
  const fmt = useFormat();
  const [busy, setBusy] = useState<"everywhere" | "password" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = confirm.length > 0 && confirm !== newPassword;

  const signOutEverywhere = async () => {
    if (!window.confirm(t("signOutEverywhereConfirm"))) return;
    setBusy("everywhere");
    setError(null);
    try {
      await deleteJson("/api/auth/sessions");
      router.replace("/login");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("signOutEverywhereFailed"));
      setBusy(null);
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("password");
    setError(null);
    setNotice(null);
    try {
      await postJson("/api/auth/password", { currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
      setNotice(t("passwordChanged"));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("passwordChangeFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title={t("securityTitle")}
        description={t("securityDescription")}
        actions={<Badge>{t("sessionCount", { count: sessions.length })}</Badge>}
      />
      <CardBody className="space-y-5">
        {error ? (
          <p role="alert" className="text-[12px] text-danger">
            {error}
          </p>
        ) : null}
        {notice ? <p className="text-[12px] text-accent">{notice}</p> : null}

        <div className="space-y-2">
          <h3 className="text-[12px] font-medium text-ink">{t("sessionsTitle")}</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {sessions.map((session) => (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]">
                <span className="text-ink">
                  {session.userAgent ?? t("sessionUnknownDevice")}
                  {session.current ? <Badge className="ml-2">{t("sessionThisBrowser")}</Badge> : null}
                </span>
                <span className="text-faint">
                  {t("sessionTimes", { created: fmt.dateTime(session.createdAt), seen: fmt.dateTime(session.lastSeenAt) })}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] leading-relaxed text-faint">{t("signOutEverywhereHint")}</p>
          <Button variant="secondary" onClick={signOutEverywhere} disabled={busy !== null}>
            {busy === "everywhere" ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            {t("signOutEverywhere")}
          </Button>
        </div>

        <form onSubmit={changePassword} className="space-y-3 border-t border-line pt-4">
          <h3 className="text-[12px] font-medium text-ink">{t("changePasswordTitle")}</h3>
          <p className="text-[11px] leading-relaxed text-faint">{t("changePasswordHint")}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("currentPassword")}>
              <Input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </Field>
            <Field label={t("newPassword")} hint={t("newPasswordHint", { min: MIN_PASSWORD_LENGTH })}>
              <Input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </Field>
            <Field label={t("confirmNewPassword")}>
              <Input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </Field>
          </div>
          {mismatch ? <p className="text-[12px] text-warn">{t("passwordMismatch")}</p> : null}
          <Button
            type="submit"
            variant="primary"
            disabled={
              busy !== null ||
              currentPassword === "" ||
              newPassword.length < MIN_PASSWORD_LENGTH ||
              newPassword !== confirm
            }
          >
            {busy === "password" ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {t("changePassword")}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
