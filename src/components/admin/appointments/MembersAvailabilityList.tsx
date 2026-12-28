"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel, StatusPill, pillButton } from "@/components/admin/companies/company-info";
import { Users } from "lucide-react";
import { AvailabilityForm, draftFrom, type AvailabilityData, type TeamMember } from "./MyAvailabilityCard";

const summary = (m: TeamMember) => {
  const p = m.profile;
  if (!p) return "Not set up: books on the team hours";
  return `${p.workingDays.replace(/,/g, ", ")} · ${p.dayStart}–${p.dayEnd} · ${p.timezone.replace(/_/g, " ")}`;
};

const NO_CALENDAR = "inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300";

/** Super Admin only: every member's hours, with an editor for each. */
export function MembersAvailabilityList({
  data,
  myUserId,
  onSaved,
  calendars,
}: {
  data: AvailabilityData;
  myUserId: string;
  onSaved: () => void;
  /** Connected calendars, only used to label each member. */
  calendars?: { userId: string; error: string | null }[];
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const members = (data.members || []).filter((m) => m.userId !== myUserId);

  const calendarPill = (userId: string) => {
    if (!calendars) return null;
    const calendar = calendars.find((c) => c.userId === userId);
    if (!calendar) return <span className={NO_CALENDAR}>No calendar</span>;
    return calendar.error ? <StatusPill tone="amber">Needs reconnecting</StatusPill> : <StatusPill tone="green">Calendar connected</StatusPill>;
  };

  return (
    <Panel icon={Users} title="Members" hint="When each member can be booked. Members set their own; you can change anyone's here. Accounts and permissions are on the Staff page.">
      {!members.length && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No Super Staff yet. Add them on the Staff page, then set their hours here.
        </p>
      )}
      <div className="divide-y divide-border">
        {members.map((m) => (
          <div key={m.userId} className="py-3.5 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
              <div className="min-w-0 flex-1 basis-44">
                <p className="text-sm font-semibold wrap-anywhere">{m.name}</p>
                <p className="mt-0.5 text-[12.5px] wrap-anywhere text-muted-foreground">{summary(m)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {m.profile && !m.profile.active && <StatusPill tone="amber">Bookings off</StatusPill>}
                {calendarPill(m.userId)}
                {editing !== m.userId && (
                  <Button variant="outline" className={pillButton} onClick={() => setEditing(m.userId)}>
                    {m.profile ? "Edit" : "Set up"}
                  </Button>
                )}
              </div>
            </div>
            {editing === m.userId && (
              <div className="mt-4 rounded-[14px] border bg-[#f7fbfd] p-3.5 sm:p-4 dark:bg-white/5">
                <AvailabilityForm
                  idPrefix={`member-${m.userId}`}
                  userId={m.userId}
                  initial={draftFrom(m.profile, data.team, m.name)}
                  onSaved={() => {
                    setEditing(null);
                    onSaved();
                  }}
                  onCancel={() => setEditing(null)}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}
