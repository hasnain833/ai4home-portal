"use client";

import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { Bot } from "lucide-react";
import SalesChat from "@/components/sales/SalesChat";

// Inside the portal the assistant uses the portal colour, same as the Warranty assistant.
const PORTAL_CHAT_COLOR = "#00729e";

export default function SalesChatPage() {
  const { user } = useAuth();

  const companyName = user?.companyName || "Aiforhomebuilder";

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout workspace="sales">
        <div className="flex flex-col h-[calc(100dvh-96px)] md:h-[calc(100dvh-48px)] max-w-6xl mx-auto px-2 sm:px-4 w-full gap-4 pb-4">
          <div className="shrink-0">
            <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-3">
              <Bot className="h-7 w-7 md:h-8 md:w-8 text-[#00729e] dark:text-[#90e0ef]" />
              <span className="text-foreground">
                AI Assistant
              </span>
            </h1>
          </div>
          <div className="flex flex-1 min-h-0">
            <div className="flex-1 min-w-0 overflow-hidden rounded-3xl shadow-2xl flex flex-col min-h-0">
              <SalesChat
                themeColor={PORTAL_CHAT_COLOR}
                botName={`${companyName} Sales Assistant`}
                logoUrl={user?.companyLogo}
              />
            </div>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
