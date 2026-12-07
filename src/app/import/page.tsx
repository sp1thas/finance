import { ImportWizard } from "./wizard";
import { PageHeader } from "@/components/ui/primitives";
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
  }));

  return (
    <>
      <PageHeader
        eyebrow="Import"
        title="Teach the ledger to read this file"
        description="The parser is a prompt. It is generated once per account, applied deterministically on every import, and edited as prose when the file shape changes."
      />
      <ImportWizard accounts={accounts} hasKey={Boolean(resolveApiKey())} />
    </>
  );
}
