"use client";

import { ChevronDown, Rocket, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { primaryButton, StatusPill } from "@/components/admin/companies/company-info";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Live = {
  source?: string;
  label?: string | null;
  setLiveByName?: string | null;
  setLiveAt?: string | null;
} | null;

/** What the agent is running now, and where the editor's draft stands. */
export function LiveNote({ live, edited, editedLabel = "Edited", unsaved }: { live: Live; edited: boolean; editedLabel?: string; unsaved: boolean }) {
  const isLive = live?.source === "live-version";
  const detail = isLive
    ? `${live?.label || "an unlabelled version"}${live?.setLiveByName ? `, set live by ${live.setLiveByName}` : ""}${
        live?.setLiveAt ? ` on ${new Date(live.setLiveAt).toLocaleDateString()}` : ""
      }.`
    : "the prompt that ships in code. No lab version has been set live.";

  return (
    <>
      <span className="min-w-0 wrap-break-word"><b>Live now:</b> {detail}</span>
      <StatusPill tone={edited ? "amber" : "grey"}>{edited ? editedLabel : "Matches shipped prompt"}</StatusPill>
      {unsaved && <StatusPill tone="amber">Your draft has unsaved changes</StatusPill>}
    </>
  );
}

/** Header button for versioned agents: choose a version to set live, or revert to code. */
export function SetLiveMenu({
  live,
  busy,
  onRevert,
  onChooseVersion,
}: {
  live: Live;
  busy: boolean;
  onRevert: () => void;
  onChooseVersion: () => void;
}) {
  const isLive = live?.source === "live-version";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className={primaryButton} disabled={busy}>
          <Rocket className="h-4 w-4" /> Set live <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuItem onSelect={onChooseVersion}>Choose a version to set live</DropdownMenuItem>
        {isLive && (
          <DropdownMenuItem onSelect={onRevert}>
            <Undo2 className="h-3.5 w-3.5" /> Revert to code
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
