"use client";

import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";

const FIELDS = [
  ["name", "Your name", "text", true, "name"],
  ["company", "Company", "text", true, "organization"],
  ["email", "Work email", "email", true, "email"],
  ["phone", "Phone", "tel", false, "tel"],
  ["homes", "Homes you build a year", "text", false, "off"],
] as const;

/** The Enterprise "Contact us" form on the pricing page. */
export function EnterpriseRequestDialog({ open, onOpenChange, defaults }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaults?: Partial<Record<(typeof FIELDS)[number][0], string>>;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      await api.post("/api/public/enterprise-request", Object.fromEntries(new FormData(e.currentTarget)));
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setSent(false); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{sent ? "Thanks, we got your request" : "Talk to us about Enterprise"}</DialogTitle>
          <DialogDescription>
            {sent ? "We will email you soon to set up a call." : "Custom price, credits and limits, your own email domain and texting number, and setup done for you."}
          </DialogDescription>
        </DialogHeader>
        {sent ? (
          <DialogFooter><Button onClick={() => onOpenChange(false)}>Close</Button></DialogFooter>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {FIELDS.map(([name, label, type, required, autoComplete]) => (
                <div key={name} className="space-y-1.5">
                  <Label htmlFor={`ent-${name}`}>{label}{!required && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
                  <Input id={`ent-${name}`} name={name} type={type} required={required} maxLength={160} autoComplete={autoComplete} defaultValue={defaults?.[name]} />
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ent-message">What do you need? <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id="ent-message" name="message" rows={4} maxLength={2000} />
            </div>
            {/* Hidden from people; bots fill it in. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="submit" disabled={sending} className="gap-2">{sending && <Loader2 className="h-4 w-4 animate-spin" />} Send request</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
