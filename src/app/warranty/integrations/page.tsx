"use client";

import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import ErpIntegrationsCard from "@/components/integrations/ErpIntegrationsCard";

export default function IntegrationsPage() {
  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <PortalLayout>
        <div className="space-y-[22px] max-w-6xl mx-auto">
          <div>
            <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
              Integrations
            </h1>
            <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
              Connect your warranty ERP so the Warranty Agent can write tickets to it.
            </p>
          </div>
          <ErpIntegrationsCard />
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
