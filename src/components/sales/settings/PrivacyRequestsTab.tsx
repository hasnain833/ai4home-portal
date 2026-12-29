"use client";
import { useState } from "react";
import { useQuery } from "@/lib/use-query";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Loader2,
  Search,
  Download,
  ShieldOff,
  UserRound,
  Home,
  ScrollText,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
type SubjectType = "lead" | "homeowner";

interface Subject {
  id: string;
  type: SubjectType;
  name: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
  archived: boolean;
}

interface LogEntry {
  id: string;
  action: string;
  actorEmail: string | null;
  targetType: string | null;
  targetId: string | null;
  metadata: { subjectType?: string; mode?: string } | null;
  createdAt: string;
}

export default function PrivacyRequestsTab() {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const confirm = useConfirm();

  // The request history is read-only and shared, so it comes from the query
  // cache; `refresh` is called after an export or erasure adds an entry.
  const { data: logData, loading: loadingLog, refresh: loadLog } =
    useQuery<{ entries: LogEntry[] }>("/api/sales/privacy/log");
  const log: LogEntry[] = logData?.entries ?? [];

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 3) {
      toast.error("Enter at least 3 characters to search.");
      return;
    }
    setSearching(true);
    try {
      const data = await api.get<{ subjects?: Subject[] }>(`/api/sales/privacy/subjects?query=${encodeURIComponent(query.trim())}`);
      setSubjects(data?.subjects || []);
      if ((data?.subjects || []).length === 0) {
        toast.info("No matching records — this person may not be in your data.");
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSearching(false);
    }
  };

  const handleExport = async (subject: Subject) => {
    setBusyId(subject.id);
    try {
      const data = await api.get(`/api/sales/privacy/subjects/${subject.type}/${subject.id}/export`);

      // Hand the subject a portable file (GDPR Art. 20).
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `data-export-${subject.type}-${subject.id}.json`;
      a.click();
      URL.revokeObjectURL(url);

      toast.success("Export downloaded. The request has been recorded in the log.");
      loadLog();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleErase = async (subject: Subject, mode: "anonymize" | "delete") => {
    const isDelete = mode === "delete";
    const ok = await confirm({
      title: isDelete ? "Permanently delete this person's data?" : "Erase personal data?",
      description: isDelete
        ? `Every record for ${subject.name} will be destroyed, including history. This cannot be undone — export first if the subject asked for a copy.`
        : `All identifying details for ${subject.name} will be removed and their message history deleted. Non-identifying records are kept so reporting totals stay accurate. This cannot be undone.`,
      confirmText: isDelete ? "Delete permanently" : "Erase",
    });
    if (!ok) return;

    setBusyId(subject.id);
    try {
      const data = await api.post<{ message?: string }>(`/api/sales/privacy/subjects/${subject.type}/${subject.id}/erase`, {
        mode,
        confirm: true,
      });
      toast.success(data?.message || "Erasure complete.");
      setSubjects((prev) => (prev || []).filter((s) => s.id !== subject.id));
      loadLog();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[3fr_2fr]">
      <Card className="border rounded-[20px] ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
        <CardHeader className="border-b">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" aria-hidden /> Privacy requests
          </CardTitle>
          <CardDescription>
            Someone asked for a copy of their data, or to be forgotten (GDPR / CCPA). Find them, export what you hold, then erase it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 p-6">
          <form onSubmit={runSearch} className="flex gap-2">
            <Label htmlFor="privacy-search" className="sr-only">Email, phone or name</Label>
            <Input id="privacy-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Email, phone or name" className="h-10" />
            <Button type="submit" disabled={searching} className="h-10 shrink-0 gap-2 border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Find
            </Button>
          </form>

          {subjects !== null && subjects.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {subjects.map((s) => (
                <li key={`${s.type}-${s.id}`} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                      {s.type === "homeowner" ? <Home className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" aria-hidden /> : <UserRound className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" aria-hidden />}
                    </span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-medium">
                        <span className="truncate">{s.name}</span>
                        <Badge variant="outline" className="text-[10px]">{s.type === "homeowner" ? "Homeowner" : "Lead"}</Badge>
                        {s.archived && <Badge variant="outline" className="text-[10px]">Archived</Badge>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{[s.email, s.phone].filter(Boolean).join(" · ") || "No contact details"}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={busyId === s.id} onClick={() => handleExport(s)}>
                      <Download className="h-3.5 w-3.5" aria-hidden /> Export
                    </Button>
                    <Button variant="outline" size="sm" className="h-8 gap-1.5 text-amber-700 hover:text-amber-800" disabled={busyId === s.id} onClick={() => handleErase(s, "anonymize")}>
                      <ShieldOff className="h-3.5 w-3.5" aria-hidden /> Erase
                    </Button>
                    <Button variant="ghost" size="sm" className="h-8 text-red-600 hover:text-red-700" disabled={busyId === s.id} onClick={() => handleErase(s, "delete")}>
                      Delete all
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {subjects !== null && subjects.length === 0 && (
            <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">
              No records matched. If they aren&apos;t found, you hold no data about them, which is a valid answer to the request.
            </p>
          )}

          {/* What each action does. */}
          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              { icon: Download, title: "Export", text: "Downloads everything you hold about the person as a file you can send them." },
              { icon: ShieldOff, title: "Erase", text: "Removes their details and messages. Totals in your reports stay correct." },
              { icon: Trash2, title: "Delete all", text: "Destroys the whole record. Cannot be undone, so export first if asked." },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-lg bg-muted/40 p-3">
                <dt className="flex items-center gap-1.5 text-sm font-medium"><Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />{title}</dt>
                <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">An erased or deleted person stays opted out, so they are never contacted again by mistake.</p>
        </CardContent>
      </Card>

      <Card className="border rounded-[20px] ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
        <CardHeader className="border-b">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <ScrollText className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" aria-hidden /> Request history
          </CardTitle>
          <CardDescription>Every export and erasure, kept as your proof for an audit.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {loadingLog ? (
            <div className="py-10 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : log.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No requests handled yet.</p>
          ) : (
            <ul className="max-h-[32rem] divide-y overflow-y-auto">
              {log.map((entry) => {
                const erased = entry.action === "PRIVACY_DATA_ERASED";
                return (
                  <li key={entry.id} className="flex items-start justify-between gap-3 px-6 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {erased ? (entry.metadata?.mode === "delete" ? "Deleted" : "Erased") : "Exported"}{" "}
                        <span className="font-normal capitalize text-muted-foreground">{entry.metadata?.subjectType || entry.targetType || "record"}</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{entry.actorEmail || "Unknown"} · {new Date(entry.createdAt).toLocaleString()}</p>
                    </div>
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${erased ? "bg-red-500" : "bg-emerald-500"}`} aria-hidden />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
