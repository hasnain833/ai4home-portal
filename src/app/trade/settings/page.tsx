"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarCheck, Camera, CheckCircle2, Loader2, UserRound } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { SignInEmailField } from "@/components/auth/SignInEmailField";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, errorMessage } from "@/lib/api";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

const card =
  "gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const tileInfo =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";

/** Card header: icon tile, title and a short line under it. */
function CardHead({ icon: Icon, title, children }: { icon: typeof UserRound; title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className={tileInfo}><Icon className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-lg leading-[1.1] font-bold tracking-tight text-foreground">{title}</h2>
        <p className="mt-1 text-[13px] text-[#7890a3] dark:text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

interface CalendlyStatus {
  available: boolean;
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  eventType: { uri: string; name: string; duration: number } | null;
}

interface CalendlyEventType {
  uri: string;
  name: string;
  duration: number;
}

const NONE = "none";

/** Which Calendly event type homeowners book. Loaded once Calendly is connected. */
function EventTypePicker({ current, onSaved }: { current: CalendlyStatus["eventType"]; onSaved: () => void }) {
  const [types, setTypes] = useState<CalendlyEventType[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<CalendlyEventType[]>("/api/trade/calendly/event-types")
      .then(setTypes)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const choose = async (uri: string) => {
    setSaving(true);
    setError("");
    try {
      await api.put("/api/trade/calendly/event-type", { uri: uri === NONE ? null : uri });
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 pt-2">
      <Label>Event type homeowners book</Label>
      {!types && !error && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      {types && (
        <Select value={current?.uri || NONE} onValueChange={choose} disabled={saving}>
          <SelectTrigger className="h-11 w-full max-w-110 rounded-xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None (only hide my busy times)</SelectItem>
            {types.map((t) => (
              <SelectItem key={t.uri} value={t.uri}>
                {t.name} · {t.duration} min
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <p className="text-xs text-muted-foreground">
        {current
          ? `Homeowners pick from the open times of "${current.name}" and the visit is booked straight into your Calendly.`
          : "Pick one so homeowners book from your Calendly openings. With none, they book from the builder's hours and your Calendly busy times are hidden."}
      </p>
      {types && types.length === 0 && (
        <p className="text-xs text-muted-foreground">No active event types on your Calendly. Create one in Calendly first.</p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

const RESULT_MESSAGES: Record<string, string> = {
  connected: "Calendly connected.",
  cancelled: "Calendly connection was cancelled.",
  failed: "Could not connect Calendly. Please try again.",
};

/** Name, photo, phone and sign-in email. The email change is confirmed from the new address. */
function ProfileCard() {
  const { user, updateProfile, updateAvatar } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const dirty = name.trim() !== (user?.name || "") || phone.trim() !== (user?.phone || "");

  const persist = async () => {
    if (!name.trim()) {
      setMessage({ type: "error", text: "Name is required." });
      return false;
    }
    setSaving(true);
    setMessage(null);
    try {
      await updateProfile({ name: name.trim(), phone: phone.trim() || null });
      setMessage({ type: "success", text: "Profile saved." });
      return true;
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : "Could not save your profile." });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void persist();
  };

  const { dialog: unsavedDialog } = useUnsavedChanges({ dirty, itemName: "your profile", onSave: persist });

  const uploadAvatar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => updateAvatar(reader.result as string);
    reader.readAsDataURL(file);
  };

  return (
    <Card className={card}>
      {unsavedDialog}
      <CardContent className="p-[18px] md:p-[22px]">
        <CardHead icon={UserRound} title="Profile">Builders and homeowners see your name and phone on jobs.</CardHead>
        <form onSubmit={save} className="space-y-5">
          <div className="flex items-center gap-4">
            <div className="relative">
              <Avatar className="h-[72px] w-[72px]">
                <AvatarImage src={user?.avatar} />
                <AvatarFallback className="bg-[#d9f3fa] text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                  <UserRound className="h-[30px] w-[30px]" />
                </AvatarFallback>
              </Avatar>
              <label
                htmlFor="trade-avatar"
                className="absolute -right-0.5 -bottom-0.5 grid h-7 w-7 cursor-pointer place-items-center rounded-full border-2 border-card bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-md hover:opacity-95"
                title="Change photo"
              >
                <Camera className="h-3.5 w-3.5" />
                <input id="trade-avatar" type="file" accept="image/*" className="hidden" onChange={uploadAvatar} />
              </label>
            </div>
            <div className="min-w-0">
              <p className="font-bold text-foreground truncate">{user?.name}</p>
              <p className="text-xs text-[#7890a3] dark:text-muted-foreground truncate">{user?.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="trade-name">Full name</Label>
              <Input id="trade-name" className="h-11 rounded-xl" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="trade-phone">Mobile phone</Label>
              <Input id="trade-phone" type="tel" className="h-11 rounded-xl" placeholder="+1 (555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <p className="text-xs text-muted-foreground">New jobs are also sent to you by SMS.</p>
            </div>
            <div className="space-y-2 md:col-span-2">
              <SignInEmailField onNotify={(type, text) => setMessage({ type, text })} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving || !dirty} className="gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
            </Button>
            {message && (
              <p className={`text-sm ${message.type === "success" ? "text-emerald-700 dark:text-emerald-300" : "text-red-600"}`}>
                {message.text}
              </p>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function TradeSettings() {
  const result = useSearchParams().get("calendly");
  const [status, setStatus] = useState<CalendlyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Bumped after disconnecting to refetch.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api.get<CalendlyStatus>("/api/trade/calendly")
      .then(setStatus)
      .catch(() => setError("Could not load your Calendly status."));
  }, [version]);

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await api.post<{ url?: string }>("/api/trade/calendly/connect");
      if (!data?.url) throw new Error("Could not start the Calendly connection.");
      window.location.href = data.url;
    } catch (e) {
      setBusy(false);
      setError(errorMessage(e));
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await api.delete("/api/trade/calendly");
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Settings</h1>
        <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">Your profile and calendar.</p>
      </div>

      <ProfileCard />

      {result && RESULT_MESSAGES[result] && (
        <p className={`text-sm ${result === "connected" ? "text-emerald-700 dark:text-emerald-300" : "text-red-600"}`}>
          {RESULT_MESSAGES[result]}
        </p>
      )}

      <Card className={card}>
        <CardContent className="space-y-3 p-[18px] text-sm md:p-[22px]">
          <CardHead icon={CalendarCheck} title="Calendly">
            Connect your Calendly so homeowners book your visits from your real openings. Visits they book,
            move or cancel are kept in step with your Calendly.
          </CardHead>
          {!status && !error && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
          {status && !status.available && (
            <p className="text-muted-foreground">Calendly isn&apos;t available on this portal yet.</p>
          )}
          {status?.available && status.connected && (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded-[14px] border px-3.5 py-3">
                <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-foreground">Connected</p>
                  {status.email && <p className="truncate text-xs text-[#7890a3] dark:text-muted-foreground">{status.email}</p>}
                </div>
                <Button variant="outline" onClick={disconnect} disabled={busy} className="rounded-xl font-semibold">
                  Disconnect
                </Button>
              </div>
              <EventTypePicker current={status.eventType} onSaved={() => setVersion((v) => v + 1)} />
            </>
          )}
          {status?.available && !status.connected && (
            <Button onClick={connect} disabled={busy} className="gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Connect Calendly
            </Button>
          )}
          {error && <p className="text-red-600">{error}</p>}
        </CardContent>
      </Card>
    </div>
  );
}

// useSearchParams needs a Suspense boundary above it for the page to build.
export default function TradeSettingsPage() {
  return (
    <Suspense>
      <TradeSettings />
    </Suspense>
  );
}
