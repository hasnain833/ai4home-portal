"use client";

import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { Loader2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { parseCsv } from "@/lib/csv";

export type CommunityType = "UNIT_HOMES" | "SHARED_HOMES";

export interface CommunityInfo {
  id: string;
  name: string;
  type: CommunityType;
  color: string;
  /** Sold (warranty) plus not-yet-sold sales homes — what the limit counts. */
  homeCount: number;
  propertyCount: number;
  /** Sales homes not marked SOLD. */
  salesHomeCount: number;
  /** Sales homes marked SOLD. */
  soldSalesHomeCount?: number;
  kbCount: number;
  isFull: boolean;
}

export const COMMUNITY_TYPE_LABELS: Record<CommunityType, string> = {
  UNIT_HOMES: "Single-Family Detached",
  SHARED_HOMES: "Single-Family Attached",
};

/** Header name in the file -> field name the import endpoint expects. */
const COLUMN_ALIASES: Record<string, string> = {
  address: "address",
  propertyaddress: "address",
  city: "city",
  state: "state",
  zip: "zipCode",
  zipcode: "zipCode",
  units: "units",
  coedate: "coeDate",
  homeowneremail: "homeownerEmail",
  email: "homeownerEmail",
  homeownername: "homeownerName",
  homeowner: "homeownerName",
  homeownerphone: "homeownerPhone",
  phone: "homeownerPhone",
  community: "community",
  communityname: "community",
};

export function HomesCsvImport({
  disabled,
  onImported,
  showToast,
}: {
  disabled: boolean;
  onImported: () => void;
  showToast: (msg: string) => void;
}) {
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<{ line: number; message: string }[]>([]);
  const [someSaved, setSomeSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportErrors([]);
    try {
      const rows = await parseCsv(await file.text(), COLUMN_ALIASES);
      if (rows.length === 0) {
        toast.error("That file has no rows.");
        return;
      }
      const data = await api.post<{ created: number; invited: number; errors: { line: number; message: string }[] }>("/api/properties/import", { rows });
      showToast(
        `Imported ${data.created} home${data.created === 1 ? "" : "s"}.` +
          (data.invited ? ` Welcome emails are going to ${data.invited} new homeowner${data.invited === 1 ? "" : "s"}.` : ""),
      );
      setSomeSaved(data.created > 0);
      setImportErrors(data.errors);
      onImported();
    } catch (e) {
      // A rejected import lists the bad rows; anything else is the file itself.
      const body = e instanceof ApiError ? (e.body as { errors?: { line: number; message: string }[] } | null) : null;
      setSomeSaved(false);
      setImportErrors(body?.errors ?? []);
      toast.error(e instanceof ApiError ? e.message : "Could not read that file.");
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <>
      <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={onFile} className="hidden" />
      <Button
        variant="outline"
        data-tour="homes-csv"
        onClick={() => fileRef.current?.click()}
        disabled={importing || disabled}
        disabledReason={disabled ? "Add a community first — every imported home belongs to one." : undefined}
        className="gap-2 font-semibold self-start sm:self-auto"
        title="CSV columns: address, city, state, zipCode, coeDate, units, homeownerName, homeownerEmail, homeownerPhone, community"
      >
        {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
        Upload homes CSV
      </Button>

      <Dialog open={importErrors.length > 0} onOpenChange={(open) => !open && setImportErrors([])}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{someSaved ? "Some homes were not imported" : "Nothing was imported"}</DialogTitle>
            <DialogDescription>{someSaved ? "The other homes are saved. Upload only these rows again." : "Fix these rows and upload the file again."}</DialogDescription>
          </DialogHeader>
          <ul className="text-sm text-rose-700 dark:text-rose-400 space-y-1 max-h-80 overflow-y-auto">
            {importErrors.map((e, i) => (
              <li key={i}>
                Line {e.line}: {e.message}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
