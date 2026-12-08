import { ImportWizard } from "./wizard";
import { DemoControls } from "@/components/demo-controls";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { loadAccounts } from "@/lib/server/categories";
import { aiReady } from "@/lib/settings";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const t = await getT("importer");
  const accounts = loadAccounts().map((account) => ({
    id: account.id,
    org: account.org,
    person: account.person,
    type: account.type,
    currency: account.currency,
    isDemo: account.isDemo,
  }));

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />
      {accounts.length === 0 ? (
        <Card className="mb-6">
          <CardBody className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">{t("noAccountsTitle")}</p>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
                {t("noAccountsBody")}
              </p>
            </div>
            <DemoControls loaded={false} afterLoad="/" />
          </CardBody>
        </Card>
      ) : null}
      <ImportWizard accounts={accounts} hasKey={aiReady()} />
    </>
  );
}
