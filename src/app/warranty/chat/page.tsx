"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { tourDone } from "@/lib/onboarding";
import { fetchKey, invalidate, QUERY_KEYS } from "@/lib/use-query";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { Bot, Copy, Check, Info, Code, Lock } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

import WarrantyChat from "@/components/warranty/WarrantyChat";

// Inside the portal the assistant uses the portal colour. The company's saved
// "Chatbot Theme Color" (the picker below) still styles the website widget.
const PORTAL_CHAT_COLOR = "#00729e";

export default function AIChatPage() {
  const { user, isLoading } = useAuth();
  const [copied, setCopied] = useState(false);
  const [embedMode, setEmbedMode] = useState<"widget" | "fullscreen">("widget");
  const [themeColor, setThemeColor] = useState("#0F3B3D");

  const companyName = user?.companyName || "Aiforhomebuilder";
  const botName = `${companyName} Warranty Assistant`;
  const isHomeowner = user?.role === "homeowner";

  useEffect(() => {
    if (isLoading || !user) return;

    // Shared with the company page, so the two never disagree.
    fetchKey<{ botColor?: string }>(QUERY_KEYS.company)
      .then((data) => {
        if (data?.botColor) setThemeColor(data.botColor);
      })
      .catch(() => {});
  }, [user, isLoading]);




  const portalUrl =
    process.env.NEXT_PUBLIC_URL ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const companyId = user?.companyId || "";
  // The Super Admin can switch the website widget off for this company (it also needs the AI agent).
  const widgetOff = user?.features?.["warranty.widget"] === false || user?.features?.["warranty.aiAgent"] === false;
  const widgetScriptCode = `<script src="${portalUrl}/widget.js?company=${companyId}&mode=widget"></script>`;
  const fullScreenScriptCode = `<script src="${portalUrl}/widget.js?company=${companyId}&mode=fullscreen"></script>`;
  const fullScreenUrl = `${portalUrl}/widget/${companyId}?mode=fullscreen`;
  const embedScriptCode =
    embedMode === "widget" ? widgetScriptCode : fullScreenScriptCode;


  const copyToClipboard = (value = embedScriptCode) => {
    if (!companyId) return;
    navigator.clipboard.writeText(value).then(() => tourDone("widget-copied"), () => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        {/* Fills the screen; homeowners also have the builder header (about 94px) above the chat. */}
        <div className={`flex flex-col ${isHomeowner ? "h-[calc(100dvh-190px)] md:h-[calc(100dvh-142px)]" : "h-[calc(100dvh-96px)] md:h-[calc(100dvh-48px)]"} max-w-6xl mx-auto px-2 sm:px-4 w-full gap-4 pb-4`}>
          <div className="flex flex-row items-center justify-between gap-4 shrink-0">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-3">
                <Bot className="h-7 w-7 md:h-8 md:w-8 text-[#00729e] dark:text-[#90e0ef]" />
                <span className="text-foreground">
                  {isHomeowner ? "Warranty Assistant" : "AI Assistant"}
                </span>
              </h1>
            </div>

            <div className="flex items-center gap-2">
            {(user?.role === "admin" || user?.role === "staff") && (
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    data-tour="widget-embed"
                    className="gap-2 rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                    size="sm"
                    // Unavailable until the company is known, so the snippet on
                    // the other side is never built from an empty id.
                    disabled={!companyId}
                    disabledReason="Loading your company details…"
                  >
                    <Code className="h-4 w-4" />
                    Embed Widget
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-2xl grid-cols-[minmax(0,1fr)] bg-card border border-border shadow-xl w-full overflow-hidden">
                  <DialogHeader className="border-b border-border/50 pb-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                        <Bot className="h-6 w-6" />
                      </div>
                      <div>
                        <DialogTitle className="text-lg">AI Assistant Widget Embed</DialogTitle>
                        <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                          Integrate this AI assistant into your company website.
                        </DialogDescription>
                      </div>
                    </div>
                  </DialogHeader>
                  <div className="relative">
                  {widgetOff && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
                      <div className="max-w-sm rounded-xl border border-border bg-card p-5 text-center shadow-lg">
                        <Lock className="mx-auto mb-2 h-5 w-5 text-muted-foreground" />
                        <p className="text-sm font-semibold">The website chat widget isn&apos;t available for you</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          It isn&apos;t switched on for your company. Contact AI for Homebuilders to add it.
                        </p>
                      </div>
                    </div>
                  )}
                  <div
                    className={`pt-4 space-y-4 w-full overflow-hidden ${widgetOff ? "pointer-events-none select-none blur-sm" : ""}`}
                    aria-hidden={widgetOff || undefined}
                  >
                    {/* Color Customizer */}
                    <div className="bg-[#f7fbfd] dark:bg-white/5 border border-[#dbe8ef] dark:border-white/10 rounded-xl p-4 space-y-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-foreground">Chatbot Theme Color</span>
                        <span className="text-[10px] text-muted-foreground">Select a custom color matching your company branding color scheme.</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="color"
                          value={themeColor}
                          onChange={async (e) => {
                            const newColor = e.target.value;
                            setThemeColor(newColor);
                            try {
                              await api.put("/api/company", { botColor: newColor });
                              invalidate(QUERY_KEYS.company);
                            } catch (err) {
                              console.error("Failed to save bot color:", err);
                            }
                          }}
                          className="h-9 w-9 cursor-pointer rounded-lg border border-border bg-transparent p-0 overflow-hidden shrink-0"
                        />
                        <div className="flex flex-col">
                          <span className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">{themeColor}</span>
                          <span className="text-[9px] text-muted-foreground uppercase font-semibold">HEX Color Value</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#e4eef3] dark:bg-white/10 p-1">
                      <button
                        type="button"
                        onClick={() => setEmbedMode("widget")}
                        className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          embedMode === "widget"
                            ? "bg-background text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Widget Mode
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmbedMode("fullscreen")}
                        className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          embedMode === "fullscreen"
                            ? "bg-background text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Full Screen Mode
                      </button>
                    </div>

                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {embedMode === "widget" ? "Widget Script" : "Full Screen Script"}
                      </span>
                      <Button
                        data-tour="widget-copy"
                        onClick={() => copyToClipboard()}
                        className="gap-2 rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                        size="sm"
                      >
                        {copied ? (
                          <>
                            <Check className="h-4 w-4 text-white" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <Copy className="h-4 w-4" />
                            Copy Script
                          </>
                        )}
                      </Button>
                    </div>
                    <div className="relative rounded-xl border border-[#0e2438] bg-[#050f1b] p-4 text-xs font-mono text-[#90e0ef] overflow-x-auto max-h-50 w-full">
                      <pre className="whitespace-pre-wrap break-all">{embedScriptCode}</pre>
                    </div>
                    {embedMode === "fullscreen" && (
                      <div className="space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Direct Full Screen URL</span>
                          <Button
                            onClick={() => copyToClipboard(fullScreenUrl)}
                            variant="outline"
                            className="gap-2 rounded-xl border-[#dbe8ef] font-semibold text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef]"
                            size="sm"
                          >
                            <Copy className="h-4 w-4" />
                            Copy URL
                          </Button>
                        </div>
                        <div className="relative rounded-xl border border-[#dbe8ef] bg-[#f7fbfd] p-3 text-xs font-mono text-[#3d5468] overflow-x-auto w-full dark:border-white/10 dark:bg-white/5 dark:text-muted-foreground">
                          <pre className="whitespace-pre-wrap break-all">{fullScreenUrl}</pre>
                        </div>
                      </div>
                    )}
                    <div className="bg-[#00b4d8]/10 dark:bg-[#00b4d8]/15 rounded-xl p-4 flex items-start gap-3 w-full">
                      <Info className="h-5 w-5 text-[#00729e] dark:text-[#90e0ef] shrink-0 mt-0.5" />
                      <div className="text-xs text-[#005f84] dark:text-[#90e0ef] space-y-1">
                        <p className="font-semibold">How to use this script:</p>
                        <p>1. Copy the script code block above.</p>
                        <p>2. Paste the snippet into the HTML of your external website, preferably before the closing <code className="px-1 py-0.5 rounded bg-muted font-mono">&lt;/body&gt;</code> tag.</p>
                        <p>3. Widget mode shows the floating chat bubble. Full Screen mode fills the browser window.</p>
                        <p>4. The custom theme color, logo, and name are loaded automatically from the database.</p>
                      </div>
                    </div>
                  </div>
                  </div>

                </DialogContent>
              </Dialog>
            )}
            </div>
          </div>
          <div className="flex flex-1 min-h-0">
            <div className="flex-1 min-w-0 overflow-hidden rounded-3xl shadow-2xl p-0 flex flex-col min-h-0">
              <WarrantyChat
                companyId={companyId}
                themeColor={PORTAL_CHAT_COLOR}
                botName={botName}
                logoUrl={user?.companyLogo}
                avatarUrl="/avatars/warranty-assistant.svg"
                homeownerId={user?.id}
              />
            </div>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}



