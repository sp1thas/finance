import Link from "next/link";
import { Check } from "lucide-react";
import { DemoControls } from "@/components/demo-controls";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import type { OnboardingStatus } from "@/lib/server/onboarding";

/** First-run checklist for the dashboard, plus the demo data switch. */
export function OnboardingChecklist({ status }: { status: OnboardingStatus }) {
  const done = status.steps.filter((step) => step.done).length;
  return (
    <Card className="mb-6">
      <CardHeader
        title="Getting started"
        description={
          status.demoLoaded
            ? "Demo data is loaded and labelled. Explore Review, Transfers and Analytics, then remove it in one go. Your own data is never touched."
            : "Try the whole flow on synthetic statements first: no bank file and no API key needed."
        }
        actions={
          <>
            {status.demoLoaded ? <Badge tone="info">Demo</Badge> : null}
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
                aria-label={step.done ? "done" : "to do"}
              >
                {step.done ? <Check className="h-3 w-3" /> : null}
              </span>
              <span className="min-w-0">
                {step.done ? (
                  <span className="text-muted line-through decoration-faint">{step.label}</span>
                ) : (
                  <Link href={step.href} className="font-medium text-ink hover:underline">
                    {step.label}
                  </Link>
                )}
                <span className="block text-[12px] leading-relaxed text-faint">{step.hint}</span>
              </span>
            </li>
          ))}
        </ol>
        <DemoControls loaded={status.demoLoaded} />
      </CardBody>
    </Card>
  );
}
