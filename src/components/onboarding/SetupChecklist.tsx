"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { TourVideoDialog } from "@/components/onboarding/TourVideo";
import { SETUP_ITEMS, TOUR_DONE, markDone, showStep, useSetupStatus, type SetupItem, type Workspace } from "@/lib/onboarding";

/** Dashboard card for company admins: setup progress from real data, with a video and Show me per item. */
export function SetupChecklist({ workspace }: { workspace: Workspace }) {
  const { user, refreshUser } = useAuth();
  const router = useRouter();
  const admin = user?.role === "admin" && !!user.companyId && !user.isSuperAdmin;
  const { done, manual } = useSetupStatus(admin);
  const [ticking, setTicking] = useState<string | null>(null);
  const [video, setVideo] = useState<SetupItem | null>(null);
  if (!admin || !done) return null;

  const items = SETUP_ITEMS.filter((i) => i.workspace === workspace);
  const locked = (i: SetupItem) => !!i.feature && user.features?.[i.feature] === false;
  const open = items.filter((i) => !locked(i));
  const count = open.filter((i) => done[i.id]).length;
  if (count === open.length) return null;
  const pct = Math.round((count / open.length) * 100);
  const skipped = (user.setupStep ?? 1) >= TOUR_DONE;
  const billing = `/${workspace}/billing`;

  const tourOn = () => (skipped ? api.put("/api/company", { setupStep: 1 }).then(() => refreshUser()) : Promise.resolve());
  const showMe = async (i: SetupItem) => {
    if (i.target) { showStep(i.id); await tourOn().catch((e) => console.warn("[Setup] Tour not resumed:", e)); }
    router.push(i.path);
  };

  const tick = async (i: SetupItem, next: boolean) => {
    setTicking(i.id);
    try { await markDone(i.id, next); } catch (e) { toast.error(errorMessage(e)); } finally { setTicking(null); }
  };

  const row = (i: SetupItem) => {
    const isDone = !!done[i.id];
    // Done from real data stays done; a tick by hand can be taken back.
    const fixed = isDone && !manual.includes(i.id);
    return (
      <li key={i.id} className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          aria-label={fixed ? `${i.title}: done` : isDone ? `Mark ${i.title} as not done` : `Mark ${i.title} as done`}
          title={fixed ? "Done" : isDone ? "Ticked by hand. Click to undo." : "Mark as done"}
          disabled={fixed || ticking === i.id}
          onClick={() => tick(i, !isDone)}
          className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition-colors disabled:cursor-default ${isDone ? "border-emerald-600 bg-emerald-600 text-white" : "border-[color:var(--hub-check-line,#cdbf9f)] hover:border-emerald-600 hover:bg-emerald-50"} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
        >
          {isDone && <Check className="h-3 w-3" />}
        </button>
        <span className="min-w-0 flex-1 text-sm">
          <span className={isDone ? "text-muted-foreground line-through" : "font-medium"}>{i.title}</span>
          {isDone && <span className="sr-only"> (done)</span>}
          {locked(i) && <span className="block text-xs font-semibold text-[color:var(--hub-accent,#b48c3c)]">Not in your plan · <Link href={billing} className="underline">Upgrade</Link></span>}
        </span>
        <button type="button" onClick={() => setVideo(i)} aria-label={`Watch how: ${i.title}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border hover:bg-muted">
          <Play className="h-3.5 w-3.5" />
        </button>
        {!isDone && !locked(i) && <Button size="sm" variant="outline" onClick={() => showMe(i)}>Show me</Button>}
      </li>
    );
  };

  return (
    <section aria-labelledby="setup-title" className="mx-auto mb-6 max-w-7xl rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(var(--hub-accent, #b48c3c) ${pct}%, var(--hub-accent-track, #ece6d8) 0)` }} aria-hidden>
          <span className="grid h-11 w-11 place-items-center rounded-full bg-card text-sm font-semibold">{pct}%</span>
        </div>
        <div className="flex-1">
          <h2 id="setup-title" className="font-serif text-2xl font-semibold">Set up {workspace === "sales" ? "sales" : "warranty"}</h2>
          <p className="text-sm text-muted-foreground">{count} of {open.length} done</p>
        </div>
        {skipped && <Button onClick={() => tourOn().catch((e) => console.warn("[Setup] Tour not resumed:", e))}>Resume setup</Button>}
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground">Main features · guided tour</h3>
          <ul>{items.filter((i) => i.essential).map(row)}</ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground">Extras · any time</h3>
          <ul>{items.filter((i) => !i.essential).map(row)}</ul>
        </div>
      </div>
      {video && <TourVideoDialog id={video.id} title={video.title} open onOpenChange={(o) => !o && setVideo(null)} />}
    </section>
  );
}
