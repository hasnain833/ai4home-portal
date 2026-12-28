"use client";

import { useState, type FormEvent } from "react";
import { FileText, Loader2, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { CompanyFeatures } from "./CompanyFeatures";
import { Detail, Panel, StatusPill, fieldSelect, formatPhone, pillButton, plainButton, primaryButton, type CompanyRecord, type SmsStatus, type Tone } from "./company-info";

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
    <div className="space-y-[22px]">
      <div className="grid items-start gap-[22px] lg:grid-cols-2">
      <Panel icon={Phone} title="Texting number" aside={<StatusPill tone={status.tone}>{status.text}</StatusPill>}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Number in use</p>
            {company.smsNumber && <p className="mt-0.5 text-xl font-bold tabular-nums">{formatPhone(company.smsNumber)}</p>}
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">{company.smsThisMonth.toLocaleString()} texts this month</p>
          </div>
          {canManage && !override && (
            <Button variant="outline" className={pillButton} onClick={() => setOverride({ smsNumber: company.smsNumber || "", smsStatus: company.smsStatus })}>Set number by hand</Button>
          )}
        </div>
        {company.smsStatus === "REJECTED" && company.smsRejectReason && <p className="mt-4 text-sm text-rose-700 dark:text-rose-400">{company.smsRejectReason}</p>}

        {override && (
          <form onSubmit={save} className="mt-5 space-y-4 border-t border-border pt-5">
            <p className="text-sm text-muted-foreground">Only for a number registered by hand in the Telnyx portal. Texts go out from it once it is approved.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sms-number">Phone number</Label>
                <Input id="sms-number" className="h-10 rounded-xl" placeholder="+1 555 123 4567" value={override.smsNumber} onChange={(e) => setOverride({ ...override, smsNumber: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sms-status">Status</Label>
                <select
                  id="sms-status"
                  className={fieldSelect}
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
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" className={plainButton} disabled={saving} onClick={() => setOverride(null)}>Cancel</Button>
              <Button type="submit" className={primaryButton} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save number
              </Button>
            </div>
          </form>
        )}
      </Panel>

      <Panel icon={FileText} title="Registration" hint={registration ? "Sent by the builder from Settings." : "The builder has not registered yet. They do it from Settings, Email & SMS in their Sales Hub."}>
        {registration && (
          <div>
            <Detail label="Legal name" value={registration.legalName} />
            <Detail label="EIN" value={`•••••${registration.ein.slice(-4)}`} />
            <Detail label="Contact" value={`${registration.contactFirstName} ${registration.contactLastName}`} />
            <Detail label="Website" value={registration.website} />
          </div>
        )}
      </Panel>
      </div>

      <CompanyFeatures texting companyId={company.id} canManage={canManage} workspacesKey={`${company.warrantyEnabled}-${company.salesEnabled}`} />
    </div>
  );
}
