"use client";

import { useState } from "react";
import { CheckCircle2, Contact, ExternalLink, FileCheck, FileImage, LayoutGrid, Loader2, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import { DAY_MS, Detail, GO_LIVE_TARGET_DAYS, Panel, StatusPill, dangerText, day, pillButton, plainButton, primaryButton, type CompanyRecord, type Tone } from "./company-info";

const dateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

function goLiveStatus(c: CompanyRecord): { text: string; tone: Tone } | null {
  if (!c.contractSignedAt) return null;
  const signed = new Date(c.contractSignedAt).getTime();
  if (c.goLiveAt) {
    const days = Math.round((new Date(c.goLiveAt).getTime() - signed) / DAY_MS);
    return { text: `Live in ${days} day${days === 1 ? "" : "s"}`, tone: days > GO_LIVE_TARGET_DAYS ? "red" : "green" };
  }
  const passed = Math.max(0, Math.floor((Date.now() - signed) / DAY_MS));
  return { text: `Day ${passed} of ${GO_LIVE_TARGET_DAYS}`, tone: passed > GO_LIVE_TARGET_DAYS ? "red" : "green" };
}

const VERIFICATION: Record<string, { text: string; tone: Tone }> = {
  VERIFIED: { text: "Verified", tone: "green" },
  SUBMITTED: { text: "Waiting for review", tone: "amber" },
};

/** The Setup tab: contact, documents, workspaces and onboarding dates. */
export function CompanySetup({ company, canManage, onChanged, onPatch }: {
  company: CompanyRecord;
  canManage: boolean;
  onChanged: () => Promise<void>;
  onPatch: (changes: Partial<CompanyRecord>) => void;
}) {
  const [verifying, setVerifying] = useState(false);
  const url = `/api/admin/companies/${company.id}`;

  const verify = async (action: "approve" | "reject") => {
    setVerifying(true);
    try {
      await api.patch(`${url}/verify`, { action });
      await onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setVerifying(false);
    }
  };

  // Shown at once, put back if the save fails.
  const save = async (path: string, changes: Partial<CompanyRecord>, body: object = changes) => {
    const before = Object.fromEntries(Object.keys(changes).map((key) => [key, company[key as keyof CompanyRecord]]));
    onPatch(changes);
    try {
      await api.patch(`${url}/${path}`, body);
    } catch (e) {
      onPatch(before);
      toast.error(errorMessage(e));
    }
  };

  const verification = VERIFICATION[company.verificationStatus] ?? { text: "Nothing submitted yet", tone: "grey" as const };
  const live = goLiveStatus(company);
  const spinner = verifying && <Loader2 className="h-4 w-4 animate-spin" />;

  return (
    <div className="space-y-[22px]">
      <div className="grid gap-[22px] lg:grid-cols-2 xl:grid-cols-3">
        <Panel icon={Contact} title="Contact">
          <div>
            <Detail label="Email" value={company.email} />
            <Detail label="Phone" value={company.phone} />
            <Detail label="Address" value={company.address} />
          </div>
        </Panel>

        <Panel icon={LayoutGrid} title="Workspaces" hint="Turning one off hides it from the builder. Nothing is deleted.">
          <div className="divide-y divide-border">
            {([["warrantyEnabled", "Warranty"], ["salesEnabled", "Sales"]] as const).map(([field, label]) => (
              <label key={field} className="flex items-center justify-between gap-3.5 py-3.5 text-sm font-semibold first:pt-0 last:pb-0">
                {label}
                <Switch
                  checked={company[field]}
                  disabled={!canManage}
                  onCheckedChange={(on) => save("workspaces", { warrantyEnabled: company.warrantyEnabled, salesEnabled: company.salesEnabled, [field]: on })}
                />
              </label>
            ))}
          </div>
        </Panel>

        <Panel icon={Rocket} title="Onboarding" hint={`Target: live within ${GO_LIVE_TARGET_DAYS} days of signing.`}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            {([["contractSignedAt", "Contract signed"], ["goLiveAt", "Went live"]] as const).map(([field, label]) => (
              <div key={field} className="space-y-1.5">
                <Label htmlFor={`onb-${field}`}>{label}</Label>
                {/* Saved on leaving the field: a typed year passes through 0002, 0020 and 0202. */}
                <Input
                  key={company[field] ?? ""}
                  id={`onb-${field}`}
                  type="date"
                  min="2000-01-01"
                  className="h-10 rounded-xl"
                  disabled={!canManage}
                  defaultValue={dateInput(company[field])}
                  onBlur={({ target }) => {
                    if (!target.validity.badInput && target.value !== dateInput(company[field])) void save("onboarding", { [field]: target.value || null });
                  }}
                />
              </div>
            ))}
          </div>
          {live && <div className="mt-4"><StatusPill tone={live.tone}>{live.text}</StatusPill></div>}
        </Panel>
      </div>

      <Panel
        icon={FileCheck}
        title="Documents"
        hint="Both documents are needed before the company can be verified."
        aside={<StatusPill tone={verification.tone}>{verification.text}{company.verificationSubmittedAt && `, submitted ${day(company.verificationSubmittedAt)}`}</StatusPill>}
      >
        <div className="grid gap-5 lg:grid-cols-2">
          {(
            [
              ["Signed agreement", company.agreementDocUrl, company.agreementVersion ? `Version ${company.agreementVersion}` : "Platform Services Agreement"],
              ["Business document", company.verificationDocUrl, "Invoice or proof of business"],
            ] as const
          ).map(([label, docUrl, hint]) => (
            <div key={label} className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">{label}</p>
                  <p className="text-[12.5px] text-muted-foreground">{hint}</p>
                </div>
                {docUrl && (
                  <a href={docUrl} target="_blank" rel="noopener noreferrer" className={`${pillButton} inline-flex shrink-0 items-center gap-1.5 border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8]`}>
                    View <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              {docUrl ? (
                /\.pdf($|\?)/i.test(docUrl) ? (
                  <iframe src={docUrl} title={label} className="h-80 w-full rounded-[14px] border border-border bg-muted" />
                ) : (
                  <img src={docUrl} alt={label} className="h-80 w-full rounded-[14px] border border-border bg-muted object-contain" />
                )
              ) : (
                <div className="flex h-24 items-center justify-center gap-2 rounded-[14px] border border-dashed border-border text-sm text-muted-foreground">
                  <FileImage className="h-5 w-5" /> Not uploaded yet
                </div>
              )}
            </div>
          ))}
        </div>
        {canManage && (
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {company.verificationStatus === "VERIFIED" ? (
              <Button variant="outline" className={`${plainButton} ${dangerText}`} disabled={verifying} onClick={() => verify("reject")}>{spinner} Revoke verification</Button>
            ) : (
              <>
                {company.verificationStatus === "SUBMITTED" && (
                  <Button variant="outline" className={`${plainButton} ${dangerText}`} disabled={verifying} onClick={() => verify("reject")}>Reject</Button>
                )}
                <Button
                  className={primaryButton}
                  disabled={verifying || !company.verificationDocUrl || !company.agreementDocUrl}
                  onClick={() => verify("approve")}
                >
                  {spinner || <CheckCircle2 className="h-4 w-4" />} Verify
                </Button>
              </>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
