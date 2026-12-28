"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import PortalLayout from "@/components/layout/PortalLayout";
import { PageLoader } from "@/components/ui/page-loader";

/** The trade portal: the same shell as Warranty and Sales, with the trade's own nav. */
export default function TradeLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace("/login");
    else if (user.role !== "trade") router.replace("/");
  }, [user, isLoading, router]);

  if (isLoading || user?.role !== "trade") {
    return (
      <PageLoader />
    );
  }

  return (
    <PortalLayout workspace="trade">
      <div className="mx-auto max-w-5xl">{children}</div>
    </PortalLayout>
  );
}
