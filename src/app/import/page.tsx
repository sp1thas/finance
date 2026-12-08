import { ImportWizard } from "./wizard";
import { DemoControls } from "@/components/demo-controls";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { loadAccounts } from "@/lib/server/categories";
import { resolveApiKey } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default function ImportPage() {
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
        eyebrow="Import"
        title="Teach the ledger to read this file"
        description="The parser is a prompt. It is generated once per account, applied deterministically on every import, and edited as prose when the file shape changes."
      />
      {accounts.length === 0 ? (
        <Card className="mb-6">
          <CardBody className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">No accounts yet</p>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
                Describe the account below and it is created with your first statement. No bank file at hand? Load the
                demo data: synthetic statements imported through this same wizard code, no API key needed.
              </p>
            </div>
            <DemoControls loaded={false} afterLoad="/" />
          </CardBody>
        </Card>
      ) : null}
      <ImportWizard accounts={accounts} hasKey={Boolean(resolveApiKey())} />
    </>
  );
}
