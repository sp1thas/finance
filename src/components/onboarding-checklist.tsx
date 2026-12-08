import Link from "next/link";
import { Check } from "lucide-react";
import { DemoControls } from "@/components/demo-controls";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/translate";
import type { OnboardingStatus, OnboardingStep } from "@/lib/server/onboarding";

const STEP_COPY: Record<OnboardingStep["id"], { label: MessageKey<"overview">; hint: MessageKey<"overview"> }> = {
  account: { label: "onboarding.account", hint: "onboarding.accountHint" },
  ai: { label: "onboarding.ai", hint: "onboarding.aiHint" },
  import: { label: "onboarding.import", hint: "onboarding.importHint" },
};

/** First-run checklist for the dashboard, plus the demo data switch. */
export async function OnboardingChecklist({ status }: { status: OnboardingStatus }) {
  const t = await getT("overview");
  const done = status.steps.filter((step) => step.done).length;
  return (
    <Card className="mb-6">
      <CardHeader
        title={t("gettingStarted")}
        description={status.demoLoaded ? t("demoLoadedDescription") : t("tryDemoDescription")}
        actions={
          <>
            {status.demoLoaded ? <Badge tone="info">{t("demo")}</Badge> : null}
            <Badge tone={status.complete ? "accent" : "neutral"}>
              {done}/{status.steps.length}
            </Badge>
          </>
        }
      />
      <CardBody className="space-y-4">
        <ol className="space-y-2.5">
          {status.steps.map((step) => (
            <li key={step.id} className="flex items-start gap-2.5 text-[13px]">
              <span
                className={cn(
                  "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px]",
                  step.done ? "border-accent/40 bg-accent-dim text-accent" : "border-line bg-panel2 text-faint",
                )}
                aria-label={step.done ? t("stepDone") : t("stepTodo")}
              >
                {step.done ? <Check className="h-3 w-3" /> : null}
              </span>
              <span className="min-w-0">
                {step.done ? (
                  <span className="text-muted line-through decoration-faint">{t(STEP_COPY[step.id].label)}</span>
                ) : (
                  <Link href={step.href} className="font-medium text-ink hover:underline">
                    {t(STEP_COPY[step.id].label)}
                  </Link>
                )}
                <span className="block text-[12px] leading-relaxed text-faint">{t(STEP_COPY[step.id].hint)}</span>
              </span>
            </li>
          ))}
        </ol>
        <DemoControls loaded={status.demoLoaded} />
      </CardBody>
    </Card>
  );
}
