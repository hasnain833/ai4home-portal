"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import WarrantyChat from "@/components/warranty/WarrantyChat";
import { api } from "@/lib/api";

export default function WidgetPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const companyId = (params?.companyId as string) || "";
  const qColor = searchParams.get("botColor");
  const qName = searchParams.get("botName");
  const qLogo = searchParams.get("botLogo");
  const mode = searchParams.get("mode") === "fullscreen" ? "fullscreen" : "widget";

  const hasBrandingParams = !!(qColor || qName || qLogo);
  const [themeColor, setThemeColor] = useState(qColor || "#0F3B3D");
  const [botName, setBotName] = useState(qName || "Warranty Assistant");
  const [logoUrl, setLogoUrl] = useState(qLogo || "");
  const [loading, setLoading] = useState(!hasBrandingParams);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (hasBrandingParams) return;

    const fetchBranding = async () => {
      try {
        const data = await api.get<{ botColor?: string; name?: string; logo?: string; widgetEnabled?: boolean } | null>(
          `/api/company/branding?id=${encodeURIComponent(companyId)}&v=${Date.now()}`,
        );
        if (data?.widgetEnabled === false) setUnavailable(true);
        if (data) {
          if (data.botColor) setThemeColor(data.botColor);
          if (data.name) {
            setBotName(`${data.name} Assistant`);
          }
          if (data.logo) setLogoUrl(data.logo);
        }
      } catch (error) {
        console.error("Failed to fetch company branding:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchBranding();
  }, [companyId, hasBrandingParams]);

  if (unavailable) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-white p-6 text-center text-sm text-slate-500">
        This chat isn&apos;t available right now.
      </div>
    );
  }
  if (loading) {
    return (
      <div className="flex items-center justify-center w-screen h-screen bg-[#020617]">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div
      className={`w-screen h-screen overflow-hidden ${
        mode === "fullscreen" ? "bg-white dark:bg-[#020617]" : "bg-transparent"
      }`}
    >
      <WarrantyChat
        companyId={companyId}
        themeColor={themeColor}
        botName={botName}
        logoUrl={logoUrl || undefined}
        isWidget={true}
      />
    </div>
  );
}
