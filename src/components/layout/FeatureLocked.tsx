import { Lock } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Shown in place of a page whose feature the Super Admin hasn't switched on for this company. billingHref null: not the admin, who alone can upgrade. */
export default function FeatureLocked({ name, upgradePlan, billingHref = "/sales/billing" }: { name: string; upgradePlan?: string; billingHref?: string | null }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <Lock className="h-5 w-5 text-muted-foreground" />
        </div>
        <h2 className="text-lg font-semibold">{name} isn&apos;t included yet</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {upgradePlan
            ? billingHref
              ? `${name} is available on ${upgradePlan}. View your plan and allowances in Billing.`
              : `${name} is available on ${upgradePlan}. Ask your company admin to upgrade.`
            : "This feature isn't switched on for your company. Contact AI for Homebuilders to enable it."}
        </p>
        {upgradePlan && billingHref && <Button asChild className="mt-5"><Link href={billingHref}>Upgrade to {upgradePlan}</Link></Button>}
      </div>
    </div>
  );
}
