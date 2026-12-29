"use client";

import { useState, useEffect } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Database, Zap, Plug, Loader2, Trash2, Info } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

// All three are placeholders until we have real vendor API access; the server
// refuses to save keys for them (COMING_SOON_PLATFORMS in erp-service.js).
const PLATFORMS = [
  { id: "BUILTOPIA", label: "Builtopia", description: "New home construction management and warranty tracking platform.", icon: Database },
  { id: "BUILDERTREND", label: "Buildertrend", description: "Cloud-based construction project management for homebuilders.", icon: Zap },
  { id: "HYPHEN", label: "Hyphen Solutions", description: "Integrated supply chain and homebuilder operations platform.", icon: Plug },
];

export default function ErpIntegrationsCard() {
  const [configured, setConfigured] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const confirm = useConfirm();

  // Admin-only endpoint; for other roles this fails quietly and the cards just show "Coming soon".
  const load = async () => {
    try {
      const data = await api.get<{ platform: string; configured: boolean }[]>("/api/integrations");
      setConfigured(data.filter((d) => d.configured).map((d) => d.platform));
    } catch {
      // silent
    }
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
  useEffect(() => { load(); }, []);

  // Keys saved before these went "coming soon" would otherwise have no UI to remove them.
  const handleRemove = async (id: string, label: string) => {
    if (!(await confirm({
      title: "Remove saved keys?",
      description: `Remove the saved ${label} keys?`,
      confirmText: "Remove",
    }))) return;
    setDeleting(id);
    try {
      await api.delete("/api/integrations/credentials", { platform: id });
      toast.success(`${label} keys removed.`);
      await load();
    } catch {
      toast.error(`Could not remove the ${label} keys. Please try again.`);
    } finally {
      setDeleting(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-bold tracking-tight text-foreground">Builder ERP Integrations</h2>
        <p className="mt-1 text-[14px] text-[#7890a3]">Sync leads and warranty tickets with your construction management platform.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-[22px]">
        {PLATFORMS.map(({ id, label, description, icon: Icon }) => (
          <Card key={id} className="flex flex-col gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
            <CardHeader className="px-5 pt-5 pb-0 md:px-[22px] md:pt-[22px]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight text-foreground">{label}</CardTitle>
                </div>
                <Badge variant="outline" className="shrink-0 rounded-full border-0 bg-[#fdf1dc] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#a15c07] dark:bg-amber-500/15 dark:text-amber-300">
                  Coming soon
                </Badge>
              </div>
              <CardDescription className="mt-3 text-[14px] text-[#3d5468] dark:text-muted-foreground">{description}</CardDescription>
            </CardHeader>
            {/* The credential form (API key, secret, environment, test) goes here once the platform is live. */}
            <CardContent className="flex-1 flex flex-col justify-between gap-3 px-5 pt-3.5 pb-5 md:px-[22px] md:pb-[22px]">
              <p className="flex items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13px] text-[#005f84] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                <Info className="mt-px h-[18px] w-[18px] shrink-0" />
                <span>The {label} connection is on the way. Nothing is sent to {label} yet.</span>
              </p>
              {configured.includes(id) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full gap-1.5 rounded-xl border-[#dbe8ef] text-xs text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:border-white/10 dark:text-red-300 dark:hover:bg-red-500/10"
                  onClick={() => handleRemove(id, label)}
                  disabled={deleting === id}
                >
                  {deleting === id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Remove saved keys
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
