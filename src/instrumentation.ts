/** Runs once when the Next.js server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startBackupSchedule } = await import("@/lib/server/backup-schedule");
  startBackupSchedule();
  // A fresh install without PENNYLOOM_PASSWORD prints its one-time setup code now (#115).
  const { ensureSetupCode } = await import("@/lib/auth/setup-code");
  try {
    await ensureSetupCode();
  } catch (error) {
    // For example a database from a newer version: the proxy explains it on the first request.
    console.error("Could not check first-run setup:", error instanceof Error ? error.message : error);
  }
}
