"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export function PermissionDenied({
  needed,
  grantedBy,
  exitHref,
  exitLabel = "Go to my dashboard",
  className,
}: {
  needed: string;
  /** Who can give it: "your company's administrator", "the Super Admin". */
  grantedBy: string;
  exitHref: string;
  exitLabel?: string;
  className?: string;
}) {
  return (
    <main className={className ?? "flex min-h-[70vh] items-center justify-center bg-background p-4"}>
      <EmptyState
        icon={ShieldAlert}
        title="You don't have access to this page"
        description={
          <>
            This page needs <strong className="font-medium text-foreground">{needed}</strong>. If you need it, ask{" "}
            {grantedBy} to give you access.
          </>
        }
        action={
          <Button size="sm" asChild>
            <Link href={exitHref}>{exitLabel}</Link>
          </Button>
        }
      />
    </main>
  );
}
