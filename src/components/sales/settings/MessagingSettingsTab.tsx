"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, Mail, MessageSquare } from "lucide-react";
import { useMessagingCapabilities } from "@/lib/use-messaging-capabilities";
import { api, errorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { SmsRegistrationFields, emptySmsRegistration, type SmsRegistration } from "@/components/sms/SmsRegistrationFields";

interface UsageRow {
  channel: string;
  units: number;
  costMicros: number;
}

interface MessagingSettings {
  sender: {
    name: string | null;
    replyTo: string | null;
    sendingAddress: string;
  };
  textingNumber: {
    status: "NONE" | "PENDING" | "APPROVED" | "REJECTED";
    number: string | null;
    rejectReason: string | null;
    registration: SmsRegistration | null;
  };
  usageThisMonth: UsageRow[];
}

const TEXTING_STATUS: Record<MessagingSettings["textingNumber"]["status"], { badge: string; className: string; body: string }> = {
  APPROVED: {
    badge: "Active",
    className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    body: "Your texts go out from your own registered number, and replies to it come straight to you. A STOP sent to this number only affects your texts.",
  },
  PENDING: {
    badge: "Awaiting carrier approval",
    className: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
    body: "We've registered your business with the US carriers. Approval usually takes a few days, sometimes up to 2–3 weeks. Until then your texts keep going out from the shared platform number.",
  },
  REJECTED: {
    badge: "Needs attention",
    className: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
    body: "The carriers didn't approve the registration. Correct the details below and resubmit. Until then your texts keep going out from the shared platform number.",
  },
  NONE: {
    badge: "Not registered yet",
    className: "bg-zinc-500/15 text-zinc-500 dark:text-zinc-400",
    body: "US carriers require every business that texts to register its own number. Register with your legal name, EIN and address, and we'll get you a local number at no cost to you. Until then your texts go out from the shared platform number.",
  },
};

const formatPhone = (e164: string) => {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
};

export default function MessagingSettingsTab() {
  const [settings, setSettings] = useState<MessagingSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const { emailConfigured, smsConfigured } = useMessagingCapabilities();
  const [form, setForm] = useState<SmsRegistration | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submitRegistration = async () => {
    if (!form) return;
    setSubmitting(true);
    try {
      const textingNumber = await api.post<MessagingSettings["textingNumber"]>("/api/sales/settings/messaging/texting-registration", form);
      setSettings((s) => (s ? { ...s, textingNumber } : s));
      setForm(null);
      toast.success("Submitted. Carriers usually answer within a few days; we'll switch your texts over as soon as they approve.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const data = await api.get<typeof settings>("/api/sales/settings/messaging");
        if (!cancelled) setSettings(data);
      } catch (error) {
        console.error("Failed to load messaging settings:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="rounded-[20px] ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="text-base">How your messages appear</CardTitle>
            <p className="text-sm text-muted-foreground">Sent and paid for by the platform. Your name and details come from your company profile.</p>
          </div>
          <div className="flex gap-2">
            {[["Email", emailConfigured], ["Texts", smsConfigured]].map(([label, ok]) => (
              <span key={String(label)} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium">
                <span className={`size-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden />
                {label} {ok ? "ready" : "unavailable"}
              </span>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {/* Shown like the top of a received email. */}
          <dl className="divide-y rounded-lg border bg-muted/30 text-sm">
            {[
              ["From", <><span className="font-medium">{settings?.sender.name || "Your company name"}</span> <span className="text-muted-foreground">&lt;{settings?.sender.sendingAddress}&gt;</span></>],
              ["Reply to", settings?.sender.replyTo
                ? <><span className="break-all">{settings.sender.replyTo}</span><span className="block text-xs text-muted-foreground">Replies come back into your portal.</span></>
                : <span className="text-amber-600">Not set. Add an email on your company profile.</span>],
              ["Texts from", settings?.textingNumber?.status === "APPROVED" && settings.textingNumber.number ? formatPhone(settings.textingNumber.number) : "The shared platform number"],
            ].map(([label, value]) => (
              <div key={String(label)} className="grid gap-1 px-4 py-3 sm:grid-cols-[7rem_1fr] sm:gap-4">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {/* Hidden until a builder has a registration: everyone texts from the shared number for now. */}
      {settings?.textingNumber && settings.textingNumber.status !== "NONE" && (() => {
        const t = settings.textingNumber;
        const view = TEXTING_STATUS[t.status] ?? TEXTING_STATUS.NONE;
        return (
          <Card className="rounded-[20px] ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
            <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-base">Your texting number</CardTitle>
              <Badge variant="outline" className={`border-0 ${view.className}`}>
                {view.badge}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {t.number && <p className="font-mono text-lg font-semibold">{formatPhone(t.number)}</p>}
              <p className="text-muted-foreground">{view.body}</p>
              {t.rejectReason && (
                <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  Carrier feedback: {t.rejectReason}
                </p>
              )}
              {t.status === "REJECTED" && (
                <Button
                  className="border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                  onClick={() => setForm({ ...emptySmsRegistration({ name: settings.sender.name }), ...t.registration })}
                >
                  Fix & resubmit
                </Button>
              )}
            </CardContent>
          </Card>
        );
      })()}

      <Dialog open={!!form} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {form && (
            <>
              <DialogHeader>
                <DialogTitle>Register for your own texting number</DialogTitle>
                <DialogDescription>
                  Carriers check these details against IRS records, so enter them exactly as registered. Approval usually takes a few days,
                  sometimes 2–3 weeks. There&apos;s no cost to you.
                </DialogDescription>
              </DialogHeader>
              <SmsRegistrationFields value={form} onChange={setForm} />
              <DialogFooter>
                <Button variant="outline" onClick={() => setForm(null)}>
                  Cancel
                </Button>
                <Button className="border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95" disabled={submitting} onClick={submitRegistration}>
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit to carriers"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Done-for-you services; usage lives on Billing. */}
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { icon: Mail, title: "Your own email address", body: "We'll send your emails from your own domain, like sales@yourcompany.com. We connect or buy the domain, verify it and set it up for you. Until then emails go out from the platform address with your company name." },
          ...(!settings?.textingNumber || settings.textingNumber.status === "NONE"
            ? [{ icon: MessageSquare, title: "Your own texting number", body: "We'll register your business with the US carriers, get you a local number and move your texts to it, done for you. Until then texts go out from the shared platform number." }]
            : []),
        ].map(({ icon: Icon, title, body }) => (
          <Card key={title} className="rounded-[20px] ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
            <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
              <CardTitle className="flex items-center gap-2 text-base"><Icon className="h-4 w-4 text-muted-foreground" aria-hidden />{title}</CardTitle>
              <Badge variant="outline" className="border-0 bg-zinc-500/15 text-zinc-600 dark:text-zinc-400">Coming soon</Badge>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">{body}</CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
