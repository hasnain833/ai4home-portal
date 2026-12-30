"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, Building2, Calendar, CalendarClock, CheckCircle2, FileText, Loader2, Mail, MapPin, Phone, StickyNote, User, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { formatVisit, jobStage, type TradeJob } from "@/components/trade/jobs";
import { api, ApiError, errorMessage } from "@/lib/api";

type JobDetail = TradeJob & { photos?: { id: string; url: string | null; fileName: string }[] };

const card =
  "gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
};
const pill = "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap";
const row = "flex items-start gap-2.5 py-2 text-sm text-foreground";
const rowIcon = "mt-0.5 h-4 w-4 shrink-0 text-[#7890a3]";
const link = "font-semibold text-[#00729e] hover:underline dark:text-[#90e0ef]";

function SectionTitle({ icon: Icon, title, sub, tone = TONE.info }: { icon: typeof User; title: string; sub?: string; tone?: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl ${tone}`}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1 pt-2">
        <h2 className="text-lg leading-[1.1] font-bold tracking-tight text-foreground">{title}</h2>
        {sub && <p className="mt-1 text-[13px] text-[#7890a3] dark:text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

export default function TradeJobPage() {
  const { id } = useParams<{ id: string }>();
  const [job, setJob] = useState<JobDetail | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // Bumped after marking done to refetch.
  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    api.get<JobDetail>(`/api/trade/jobs/${id}`).then(setJob, (e) =>
      setError(e instanceof ApiError && e.status === 404 ? "This job isn't assigned to you." : "Could not load this job."),
    );
  }, [id, version]);

  const markDone = async () => {
    setSaving(true);
    setError("");
    try {
      await api.post(`/api/trade/jobs/${id}/done`, { notes });
      load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (error && !job) {
    return (
      <div className="text-center py-16">
        <p className="text-muted-foreground">{error}</p>
        <Link href="/trade/jobs" className="mt-3 inline-block text-sm font-semibold text-[#00729e] hover:underline dark:text-[#90e0ef]">Back to my jobs</Link>
      </div>
    );
  }
  if (!job) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  const stage = jobStage(job);
  const canMarkDone = job.status === "DISPATCHED" && !job.workDoneAt;

  return (
    <div className="space-y-5 md:space-y-[22px]">
      <Link href="/trade/jobs" className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#3d5468] hover:text-foreground dark:text-muted-foreground">
        <ArrowLeft className="h-4 w-4" /> My jobs
      </Link>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-[#7890a3]">{job.ref}</span>
          {(job.isEmergency || job.priority === "URGENT") && (
            <span className={`${pill} bg-[#fdecea] text-[#b42318] dark:bg-red-950/40 dark:text-red-300`}>Urgent</span>
          )}
          <span className={`${pill} ${stage.className}`}>{stage.label}</span>
        </div>
        <h1 className="mt-2 text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">{job.issueType}</h1>
        {job.companyName && (
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">
            <Building2 className="h-4 w-4" /> For {job.companyName}
            {job.companyPhone && <> · <a href={`tel:${job.companyPhone}`} className={link}>{job.companyPhone}</a></>}
          </p>
        )}
      </div>

      <div className="grid gap-5 md:grid-cols-2 md:gap-[22px]">
        <Card className={card}>
          <CardContent className="p-[18px] md:p-[22px]">
            <SectionTitle icon={CalendarClock} title="Visit" tone={TONE.ok} />
            <p className={row}><MapPin className={rowIcon} />{job.address || "No address on file"}</p>
            <p className={row}>
              <Calendar className={rowIcon} />
              {job.nextVisit ? <b>{formatVisit(job.nextVisit.scheduledAt)}</b> : "The homeowner hasn't picked a time yet"}
            </p>
          </CardContent>
        </Card>
        <Card className={card}>
          <CardContent className="p-[18px] md:p-[22px]">
            <SectionTitle icon={UserRound} title="Homeowner" />
            <p className={row}><User className={rowIcon} />{job.homeowner.name || "Homeowner"}</p>
            {job.homeowner.phone && (
              <p className={row}><Phone className={rowIcon} /><a href={`tel:${job.homeowner.phone}`} className={link}>{job.homeowner.phone}</a></p>
            )}
            {job.homeowner.email && (
              <p className={row}><Mail className={rowIcon} /><a href={`mailto:${job.homeowner.email}`} className={`${link} break-all`}>{job.homeowner.email}</a></p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className={card}>
        <CardContent className="space-y-3.5 p-[18px] text-sm md:p-[22px]">
          <SectionTitle icon={FileText} title="The issue" />
          <p className="leading-relaxed whitespace-pre-wrap text-foreground">{job.description || "No description given."}</p>
          {job.dispatchNotes && (
            <div className="flex gap-2.5 rounded-[14px] bg-[#fdf1dc] px-3.5 py-3 text-[13px] text-[#7a4505] dark:bg-amber-950/30 dark:text-amber-300">
              <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
              <div><p className="font-bold">Notes from the builder</p><p className="whitespace-pre-wrap">{job.dispatchNotes}</p></div>
            </div>
          )}
          {!!job.photos?.length && (
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-[repeat(auto-fill,120px)]">
              {job.photos.map((p) =>
                p.url ? (
                  <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                    <img src={p.url} alt={p.fileName} className="aspect-square w-full rounded-[14px] border object-cover" />
                  </a>
                ) : null,
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className={card}>
        <CardContent className="space-y-3.5 p-[18px] text-sm md:p-[22px]">
          <SectionTitle
            icon={CheckCircle2}
            title="Finish the job"
            tone={TONE.ok}
            sub={canMarkDone ? "Add a short note, then mark it done. The builder checks it and closes the claim." : undefined}
          />
          {job.workDoneAt ? (
            <div className="flex gap-2.5 rounded-[14px] bg-[#e6f6ef] px-3.5 py-3 text-[#0b6b4a] dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <div>
                <p className="font-bold">Marked done {new Date(job.workDoneAt).toLocaleString()}</p>
                {job.workDoneNotes && <p className="whitespace-pre-wrap text-foreground mt-1">{job.workDoneNotes}</p>}
                {job.status === "DISPATCHED" && <p className="mt-1">The builder will check it and close the claim.</p>}
              </div>
            </div>
          ) : canMarkDone ? (
            <>
              <Textarea
                rows={3}
                placeholder="What did you fix? (optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-h-[110px] rounded-xl"
              />
              {error && <p className="text-red-600">{error}</p>}
              <Button
                onClick={markDone}
                disabled={saving}
                className="gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Mark work done
              </Button>
            </>
          ) : (
            <p className="text-muted-foreground">This claim is closed.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
