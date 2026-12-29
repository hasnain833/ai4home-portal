"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/components/ui/confirm-dialog";
import PortalLayout from "@/components/layout/PortalLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle, Mail, Pencil, Phone, Plus, Send, Trash2, Wrench } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { TRADE_CATEGORIES } from "@/components/warranty/DispatchTicketDialog";
import { api, errorMessage } from "@/lib/api";
import { useQuery } from "@/lib/use-query";

interface Trade {
  id: string;
  tradeType: string;
  businessName: string | null;
  isActive: boolean;
  createdAt: string;
  user: { id: string; name: string | null; email: string; phone: string | null };
}

// Suggestions only; builders can type any trade. Same list the dispatch pop-up offers.
const COMMON_TRADES = TRADE_CATEGORIES.filter((c) => c !== "General Warranty");

const EMPTY_FORM = { name: "", email: "", phone: "", tradeType: "", businessName: "" };

export default function TradesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const confirm = useConfirm();
  const isAdmin = user?.role === "admin";

  const [filter, setFilter] = useState("all");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // One dialog for add and edit; `editing` set means edit.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Trade | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user && user.role !== "admin" && user.role !== "staff") router.push("/warranty/dashboard");
  }, [user, router]);

  const flash = (type: "success" | "error", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const canView = user?.role === "admin" || user?.role === "staff";
  const { data: trades = [], loading, error, refresh: load } = useQuery<Trade[]>(canView ? "/api/trades" : null);


  // A failed load shows like any other error, without copying it into state.
  const notice = message ?? (error ? { type: "error" as const, text: "Could not load trades." } : null);

  const tradeTypes = useMemo(() => [...new Set(trades.map((t) => t.tradeType))].sort(), [trades]);
  const shown = filter === "all" ? trades : trades.filter((t) => t.tradeType === filter);

  const { dialog: tradeGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(form, dialogOpen),
    itemName: editing ? "this trade" : "the new trade",
  });
  const changeDialogOpen = async (open: boolean) => {
    if (open || (await confirmDiscard())) setDialogOpen(open);
  };

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setDialogOpen(true);
  };

  const openEdit = (t: Trade) => {
    setEditing(t);
    setForm({
      name: t.user.name || "",
      email: t.user.email,
      phone: t.user.phone || "",
      tradeType: t.tradeType,
      businessName: t.businessName || "",
    });
    setFormError("");
    setDialogOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (!form.tradeType.trim() || (!editing && (!form.name.trim() || !form.email.trim()))) {
      setFormError(editing ? "Trade type is required" : "Name, email and trade type are required");
      return;
    }
    setSaving(true);
    try {
      const data = await (editing
        ? api.patch<{ notice?: string }>(`/api/trades/${editing.id}`, { tradeType: form.tradeType, businessName: form.businessName })
        : api.post<{ notice?: string }>("/api/trades", form));
      setDialogOpen(false);
      flash("success", data?.notice || (editing ? "Trade updated." : `Invite sent to ${form.email}.`));
      load();
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const act = (request: Promise<unknown>, done: string) =>
    request.then(
      () => {
        flash("success", done);
        load();
      },
      (e) => flash("error", errorMessage(e)),
    );

  const toggleActive = (t: Trade) =>
    act(
      api.patch(`/api/trades/${t.id}`, { isActive: !t.isActive }),
      t.isActive ? `${t.user.name} deactivated.` : `${t.user.name} reactivated.`,
    );

  const remove = async (t: Trade) => {
    if (!(await confirm({
      title: "Remove trade?",
      description: `${t.user.name} will no longer be on your list. Their login stays for any other builders they work with.`,
      confirmText: "Remove",
    }))) return;
    act(api.delete(`/api/trades/${t.id}`), `${t.user.name} removed.`);
  };

  if (!user || (user.role !== "admin" && user.role !== "staff")) return null;

  return (
    <PortalLayout>
      <div className="container mx-auto py-8 px-4 max-w-5xl">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-[22px]">
          <div>
            <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
              Trades
            </h1>
            <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
              Plumbers, electricians and other trades you dispatch tickets to. Each gets their own login to see their jobs.
            </p>
          </div>
          {isAdmin && (
            <Button data-tour="trade-add" onClick={openAdd} className="h-10 gap-2 rounded-xl px-4 font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
              <Plus className="h-4 w-4" /> Add Trade
            </Button>
          )}
        </div>

        {notice && (
          <Alert
            variant={notice.type === "error" ? "destructive" : "default"}
            className={notice.type === "success" ? "mb-6 rounded-[14px] border-0 bg-[#e6f6ef] text-[#0b6b4a] dark:bg-emerald-500/10 dark:text-emerald-300" : "mb-6 rounded-[14px] border-0 bg-[#fdecea] dark:bg-red-500/10"}
          >
            {notice.type === "success" && <CheckCircle className="h-4 w-4 text-[#0f8a5f]" />}
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
          <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0 px-5 pt-5 pb-2 md:px-[22px]">
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
              <Wrench className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Your trades</CardTitle>
              <CardDescription className="mt-0.5 text-[13px] text-[#7890a3]">
                {trades.filter((t) => t.isActive).length} active of {trades.length}
              </CardDescription>
            </div>
            {tradeTypes.length > 1 && (
              <Select value={filter} onValueChange={setFilter}>
                <SelectTrigger className="h-10 w-44 rounded-xl border-[#dbe8ef] bg-card text-[13.5px] dark:border-white/10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All trades</SelectItem>
                  {tradeTypes.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </CardHeader>
          <CardContent className="px-5 pb-3 md:px-[22px]">
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => <div key={i} className="h-16 bg-muted animate-pulse rounded-lg" />)}
              </div>
            ) : error && trades.length === 0 ? (
              <ErrorState error={error} title="Trades couldn't be loaded" onRetry={load} />
            ) : shown.length === 0 ? (
              trades.length > 0 ? (
                <EmptyState
                  icon={Wrench}
                  title={`No ${filter} trades`}
                  description="None of your trades are listed under this type."
                  action={
                    <Button variant="outline" size="sm" onClick={() => setFilter("all")}>
                      Show all trades
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Wrench}
                  title="No trades yet"
                  description={
                    isAdmin
                      ? "Add the plumbers, electricians and other trades you work with, so you can dispatch warranty tickets to them."
                      : "An administrator will add trades here."
                  }
                  action={
                    isAdmin && (
                      <Button size="sm" onClick={openAdd} className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                        <Plus className="size-4" />
                        Add trade
                      </Button>
                    )
                  }
                />
              )
            ) : (
              <div className="divide-y">
                {shown.map((t) => (
                  <div
                    key={t.id}
                    className={`flex flex-col md:flex-row md:items-center justify-between gap-3.5 py-3.5 ${t.isActive ? "" : "opacity-60"}`}
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                      <Wrench className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold">{t.user.name || t.user.email}</p>
                        <Badge variant="secondary" className="rounded-full border-0 bg-[#00b4d8]/10 px-2.5 py-[3px] text-[11.5px] font-semibold text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">{t.tradeType}</Badge>
                        {!t.isActive && <Badge variant="outline" className="rounded-full border-0 bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300">Inactive</Badge>}
                      </div>
                      {t.businessName && <p className="mt-0.5 text-[12px] text-[#3d5468] dark:text-muted-foreground">{t.businessName}</p>}
                      <div className="flex flex-wrap gap-x-3.5 gap-y-1 mt-[3px] text-[12px] text-[#7890a3]">
                        <span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{t.user.email}</span>
                        {t.user.phone && <span className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{t.user.phone}</span>}
                      </div>
                    </div>
                    </div>
                    {isAdmin && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button size="sm" variant="outline" onClick={() => openEdit(t)} className="h-auto gap-1.5 rounded-full border-[#dbe8ef] bg-card px-3 py-[5px] text-[12px] font-semibold text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5">
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-auto gap-1.5 rounded-full border-[#dbe8ef] bg-card px-3 py-[5px] text-[12px] font-semibold text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5"
                          onClick={() => act(api.post(`/api/trades/${t.id}/invite`), `Invite re-sent to ${t.user.email}.`)}
                        >
                          <Send className="h-3.5 w-3.5" /> Resend invite
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => toggleActive(t)} className="h-auto gap-1.5 rounded-full border-[#dbe8ef] bg-card px-3 py-[5px] text-[12px] font-semibold text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5">
                          {t.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => remove(t)} aria-label={`Remove ${t.user.name}`} className="h-8 w-8 rounded-full border-[#dbe8ef] bg-card p-0 text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:border-white/10 dark:text-red-300 dark:hover:bg-red-500/10">
                          <Trash2 className="h-[15px] w-[15px]" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {tradeGuard}
        <Dialog open={dialogOpen} onOpenChange={changeDialogOpen}>
          <DialogContent className="rounded-[24px] bg-card">
            <DialogHeader>
              <DialogTitle>{editing ? "Edit Trade" : "Add Trade"}</DialogTitle>
              <DialogDescription>
                {editing
                  ? "Name, email and phone belong to the trade's own login, so they change those from their profile."
                  : "We'll email them a link to set their password. If they already work with another builder on the portal, they keep their existing login."}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={save} className="space-y-4 mt-2">
              {formError && (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-2">
                <Label htmlFor="trade-name">Contact name</Label>
                <Input id="trade-name" value={form.name} disabled={!!editing} placeholder="Mike Ross"
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="trade-email">Email</Label>
                <Input id="trade-email" type="email" value={form.email} disabled={!!editing} placeholder="mike@rosselectric.com"
                  onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              {!editing && (
                <div className="space-y-2">
                  <Label htmlFor="trade-phone">Mobile phone (optional)</Label>
                  <Input id="trade-phone" type="tel" value={form.phone} placeholder="+1 (555) 123-4567"
                    onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  <p className="text-xs text-muted-foreground">Job assignments are also sent by SMS.</p>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="trade-type">Trade</Label>
                <Input id="trade-type" list="trade-types" value={form.tradeType} placeholder="Electrical"
                  onChange={(e) => setForm({ ...form, tradeType: e.target.value })} />
                <datalist id="trade-types">
                  {COMMON_TRADES.map((t) => <option key={t} value={t} />)}
                </datalist>
              </div>
              <div className="space-y-2">
                <Label htmlFor="trade-business">Business name (optional)</Label>
                <Input id="trade-business" value={form.businessName} placeholder="Ross Electric LLC"
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => changeDialogOpen(false)} className="rounded-xl">Cancel</Button>
                <Button type="submit" disabled={saving} className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                  {saving ? "Saving..." : editing ? "Save" : "Send Invite"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </PortalLayout>
  );
}
