"use client";

import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { CompanyFeatures } from "./CompanyFeatures";
import { Detail, Panel, Status, formatPhone, type CompanyRecord, type SmsStatus, type Tone } from "./company-info";

const SMS_STATUS: Record<SmsStatus, { text: string; tone: Tone }> = {
  NONE: { text: "Uses the shared AI4Home number", tone: "grey" },
  PENDING: { text: "Own number, waiting for approval", tone: "amber" },
  APPROVED: { text: "Own number", tone: "green" },
  REJECTED: { text: "Registration rejected", tone: "red" },
};

/** The Texting tab: the builder's number, registration and the manual override. */
export function CompanyTexting({ company, canManage, onPatch }: { company: CompanyRecord; canManage: boolean; onPatch: (changes: Partial<CompanyRecord>) => void }) {
  // Manual override, for a number registered by hand in the Telnyx portal.
  const [override, setOverride] = useState<{ smsNumber: string; smsStatus: SmsStatus } | null>(null);
  const [saving, setSaving] = useState(false);
  const status = SMS_STATUS[company.smsStatus] ?? SMS_STATUS.NONE;
  const registration = company.smsRegistration;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!override) return;
    setSaving(true);
    try {
      onPatch(await api.patch<Partial<CompanyRecord>>(`/api/admin/companies/${company.id}/sms`, { smsNumber: override.smsNumber.trim() || null, smsStatus: override.smsStatus }));
      setOverride(null);
      toast.success("Texting number saved.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <Panel title="Texting number">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <Status tone={status.tone}>{status.text}</Status>
            {company.smsNumber && <p className="text-xl font-semibold tabular-nums">{formatPhone(company.smsNumber)}</p>}
            <p className="text-[13px] text-muted-foreground">{company.smsThisMonth.toLocaleString()} texts this month</p>
          </div>
          {canManage && !override && (
            <Button variant="outline" className="h-10 px-4" onClick={() => setOverride({ smsNumber: company.smsNumber || "", smsStatus: company.smsStatus })}>Set number by hand</Button>
          )}
        </div>
        {company.smsStatus === "REJECTED" && company.smsRejectReason && <p className="mt-4 text-sm text-rose-700 dark:text-rose-400">{company.smsRejectReason}</p>}

        {override && (
          <form onSubmit={save} className="mt-5 space-y-4 border-t border-border pt-5">
            <p className="text-sm text-muted-foreground">Only for a number registered by hand in the Telnyx portal. Texts go out from it once it is approved.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sms-number">Phone number</Label>
                <Input id="sms-number" className="h-10" placeholder="+1 555 123 4567" value={override.smsNumber} onChange={(e) => setOverride({ ...override, smsNumber: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sms-status">Status</Label>
                <select
                  id="sms-status"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                  value={override.smsStatus}
                  onChange={(e) => setOverride({ ...override, smsStatus: e.target.value as SmsStatus })}
                >
                  <option value="NONE">Not registered</option>
                  <option value="PENDING">Pending</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setOverride(null)}>Cancel</Button>
              <Button type="submit" className="gap-2 bg-[#0F3B3D] text-white hover:bg-[#0F3B3D]/90" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save number
              </Button>
            </div>
          </form>
        )}
      </Panel>

      <CompanyFeatures texting companyId={company.id} canManage={canManage} workspacesKey={`${company.warrantyEnabled}-${company.salesEnabled}`} />

      <Panel title="Registration" hint={registration ? undefined : "The builder has not registered yet. They do it from Settings, Email & SMS in their Sales Hub."}>
        {registration && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <Detail label="Legal name" value={registration.legalName} />
            <Detail label="EIN" value={`•••••${registration.ein.slice(-4)}`} />
            <Detail label="Contact" value={`${registration.contactFirstName} ${registration.contactLastName}`} />
            <Detail label="Website" value={registration.website} />
          </div>
        )}
      </Panel>
    </div>
  );
}
