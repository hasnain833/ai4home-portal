"use client";

import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { HomeownerDashboard } from "@/components/warranty/HomeownerDashboard";
import { WarrantyHub } from "@/components/dashboard/HubDashboards";
import { SetupChecklist } from "@/components/onboarding/SetupChecklist";

export default function DashboardPage() {
  const { user } = useAuth();

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        {user?.role === "homeowner" ? (
          <HomeownerDashboard />
        ) : (
          <div className="p-4 sm:p-6 md:p-8">
            <SetupChecklist workspace="warranty" />
            <WarrantyHub />
          </div>
        )}
      </PortalLayout>
    </ProtectedRoute>
  );
}
