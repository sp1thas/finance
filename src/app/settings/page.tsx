import { count, eq, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { llmCalls, transactions } from "@/db/schema";
import { BackupsCard } from "./backups-card";
import { SettingsForm } from "./form";
import { Card, CardBody, CardHeader, PageHeader, Stat } from "@/components/ui/primitives";
import { listModels } from "@/lib/ai/client";
import { getSettings, resolveBaseUrl } from "@/lib/settings";
import { isOpenRouter } from "@/lib/ai/endpoint";
import { backupOverview } from "@/lib/server/backups";
import { usageSummary } from "@/lib/server/usage";
import { UsageCard } from "./usage-card";
import { databasePath, dataHome } from "@/db";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const settings = getSettings();
  const baseUrl = resolveBaseUrl(settings);
  const openRouter = isOpenRouter(baseUrl);
  let models: { id: string; name: string; promptPrice: number | null; completionPrice: number | null }[] = [];
  let modelsError: string | null = null;
  try {
    models = await listModels().then((rows) =>
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        promptPrice: row.promptPrice,
        completionPrice: row.completionPrice,
      })),
    );
  } catch (error) {
    modelsError = error instanceof Error ? error.message : "Could not list models";
  }

  const db = getDb();
  const usage = db
    .select({ calls: count(), cost: sum(llmCalls.costUsd) })
    .from(llmCalls)
    .get();

  const approved = db
    .select({ value: count() })
    .from(transactions)
    .where(eq(transactions.status, "approved"))
    .get()?.value;

  const backups = backupOverview();
  const spend = usageSummary();

  return (
    <>
      <PageHeader
        eyebrow="Settings"
        title="Models, key, and how much rope"
        description="Everything here is local. The key never leaves this machine except in a request to the model endpoint you configure."
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat
          label="Model calls"
          value={Number(usage?.calls ?? 0)}
          hint={usage?.cost ? `$${Number(usage.cost).toFixed(4)} spent` : "No cost recorded yet"}
        />
        <Stat label="Approved rows" value={Number(approved ?? 0)} hint="Categorised and settled" />
        <Stat label="Database" value="SQLite" hint={dataHome()} />
      </div>

      <div className="space-y-6">
        <SettingsForm
          initial={{
            models: settings.models,
            apiKey: settings.apiKey ? "configured" : "",
            baseUrl: settings.baseUrl,
            appName: settings.appName,
            autoAccept: settings.autoAccept,
            autoAcceptThreshold: settings.autoAcceptThreshold,
            reviewBatchSize: settings.reviewBatchSize,
            redactBeforeSending: settings.redactBeforeSending,
          }}
          models={models}
          envKey={Boolean(openRouter ? process.env.OPENROUTER_API_KEY : process.env.LLM_API_KEY)}
          effectiveBaseUrl={baseUrl}
          openRouter={openRouter}
          modelsError={modelsError}
        />

        <UsageCard
          allTime={spend.allTime}
          thisMonth={spend.thisMonth}
          monthToDateUsd={spend.monthToDateUsd}
          capUsd={spend.capUsd}
        />

        <Card>
          <CardHeader title="Where the data lives" description="Keep this outside the repo and outside any sync folder." />
          <CardBody>
            <dl className="grid gap-3 text-[12px] sm:grid-cols-2">
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-faint">Data directory</dt>
                <dd className="mt-0.5 font-mono text-[12px] text-ink">{dataHome()}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-faint">Database</dt>
                <dd className="mt-0.5 font-mono text-[12px] text-ink">{databasePath()}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-faint">
              Override with <code className="text-muted">TXN_HOME</code>. Statements are stored with the ledger so an
              import can always be reproduced from its original file. Do not copy the database file by hand while the
              app runs; use the backups below.
            </p>
          </CardBody>
        </Card>

        <BackupsCard snapshots={backups.snapshots} intervalHours={backups.intervalHours} keep={backups.keep} />

        <Card>
          <CardHeader title="Safety defaults" />
          <CardBody>
            <ul className="space-y-2 text-[12px] leading-relaxed text-muted">
              <li>• A model can only choose a category that already exists in the tree.</li>
              <li>• Rules are tested against history before approval and cannot silently rewrite the ledger.</li>
              <li>• Duplicate detection never drops a possible match; suspects are imported and flagged.</li>
              <li>• The key is only used server-side, in draft generation and categorisation.</li>
              <li>• The API key resolution order is settings, then <code className="text-muted">OPENROUTER_API_KEY</code> (OpenRouter only) or <code className="text-muted">LLM_API_KEY</code> (a custom endpoint).</li>
              <li>• The endpoint is settings, then <code className="text-muted">LLM_BASE_URL</code>, then OpenRouter. Only http(s) URLs without credentials are accepted.</li>
            </ul>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
