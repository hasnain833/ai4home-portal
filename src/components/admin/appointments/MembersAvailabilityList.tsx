"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Users } from "lucide-react";
import { AvailabilityForm, draftFrom, type AvailabilityData, type TeamMember } from "./MyAvailabilityCard";

const summary = (m: TeamMember) => {
  const p = m.profile;
  if (!p) return "Not set up: books on the team hours";
  return `${p.workingDays.replace(/,/g, ", ")} · ${p.dayStart}–${p.dayEnd} · ${p.timezone.replace(/_/g, " ")}`;
};

/** Super Admin only: every member's hours, with an editor for each. */
export function MembersAvailabilityList({ data, myUserId, onSaved }: { data: AvailabilityData; myUserId: string; onSaved: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const members = (data.members || []).filter((m) => m.userId !== myUserId);

  return (
    <Card className="border border-border/80 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Users className="h-4 w-4 text-[#b48c3c]" /> Team hours
        </CardTitle>
        <CardDescription>When each member can be booked. Members set their own; you can change anyone&apos;s here. Accounts and permissions are on the Staff page.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!members.length && (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            No Super Staff yet. Add them on the Staff page, then set their hours here.
          </p>
        )}
        {members.map((m) => (
          <div key={m.userId} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {m.name}
                  {m.profile && !m.profile.active && <Badge variant="secondary">Bookings off</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">{summary(m)}</p>
              </div>
              {editing !== m.userId && (
                <Button size="sm" variant="outline" onClick={() => setEditing(m.userId)}>
                  {m.profile ? "Edit" : "Set up"}
                </Button>
              )}
            </div>
            {editing === m.userId && (
              <div className="mt-4 border-t border-border pt-4">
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
      </CardContent>
    </Card>
  );
}
