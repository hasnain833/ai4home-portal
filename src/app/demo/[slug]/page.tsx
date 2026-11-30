"use client";

import { useCallback, useEffect, useState, use } from "react";
import { CalendarDays, Clock, CheckCircle2 } from "lucide-react";
import { api, ApiError, isSlotTaken, serverMessageOr } from "@/lib/api";

type MemberBooking = {
  member: { displayName: string; active: boolean };
  slotDuration: number;
  timezone: string;
  slots: string[];
};

const MEETING_CONSENT = "Email me the confirmation and a reminder for this meeting.";
// Same wording as the website forms (server/src/lib/website-inquiry.js WEBSITE_CONSENT_TEXT).
const MARKETING_CONSENT = "Send me occasional AI for Homebuilders updates and resources. Optional; unsubscribe anytime.";

const viewerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Public page for booking a meeting with one team member, from the link in their emails. */
export default function MemberBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [data, setData] = useState<MemberBooking | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [selected, setSelected] = useState("");
  const [form, setForm] = useState({ name: "", company: "", email: "", phone: "", meetingConsent: false, marketingConsent: false });
  const [booking, setBooking] = useState(false);
  const [confirmed, setConfirmed] = useState<{ when: string; emailSent: boolean | null } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api.get<MemberBooking>(`/api/public/b2b/member/${encodeURIComponent(slug)}`));
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load();
  }, [load]);

  const ready = selected && form.name.trim() && form.company.trim() && form.email.trim() && form.phone.trim() && form.meetingConsent;

  const book = async () => {
    if (!ready) return;
    setBooking(true);
    setError("");
    try {
      const result = await api.post<{ label: string; confirmationEmailSent?: boolean }>(`/api/public/b2b/member/${encodeURIComponent(slug)}`, {
        ...form,
        startTime: selected,
      });
      setConfirmed({
        when: `${dayLabel(selected)} at ${timeLabel(selected)}`,
        emailSent: typeof result.confirmationEmailSent === "boolean" ? result.confirmationEmailSent : null,
      });
    } catch (e) {
      if (!(e instanceof ApiError && e.status)) {
        setError("Something went wrong. Please try again.");
        return;
      }
      setError(serverMessageOr(e, "Could not book that time."));
      if (isSlotTaken(e)) {
        setSelected("");
        await load();
      }
    } finally {
      setBooking(false);
    }
  };

  if (loading) return <Shell><p className="text-slate-400 text-sm py-20 text-center">Loading available times…</p></Shell>;
  if (notFound || !data) {
    return <Shell><p className="text-slate-500 text-sm py-20 text-center">This booking link is no longer valid. Please contact us directly.</p></Shell>;
  }
  if (!data.member.active) {
    return <Shell><p className="text-slate-500 text-sm py-20 text-center">{data.member.displayName} isn&apos;t taking bookings right now. Please contact us directly.</p></Shell>;
  }
  if (confirmed) {
    return (
      <Shell>
        <div className="text-center py-10">
          <CheckCircle2 className="h-14 w-14 text-green-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-[#0F3B3D] dark:text-white">You&apos;re booked with {data.member.displayName}!</h2>
          <p className="text-slate-600 dark:text-slate-300 mt-2">{confirmed.when}</p>
          <p className="text-xs text-slate-400 mt-6">
            {confirmed.emailSent === true ? "A confirmation was sent to your email. " :
              confirmed.emailSent === false ? "Your meeting is saved, but the confirmation email could not be sent. " : "Your meeting is saved. "}
            Need to change it? Reply to the confirmation email.
          </p>
        </div>
      </Shell>
    );
  }

  const groups: { day: string; slots: string[] }[] = [];
  for (const iso of data.slots) {
    const day = dayLabel(iso);
    let g = groups.find((x) => x.day === day);
    if (!g) groups.push((g = { day, slots: [] }));
    g.slots.push(iso);
  }
  const field = (key: "name" | "company" | "email" | "phone", label: string, type = "text", autoComplete = "") => (
    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
      {label}
      <input
        type={type}
        autoComplete={autoComplete || undefined}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm focus:border-[#b48c3c] focus:outline-none"
      />
    </label>
  );

  return (
    <Shell>
      <div className="mb-5">
        <h2 className="text-lg font-bold text-[#0F3B3D] dark:text-white flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-[#b48c3c]" /> Book a call with {data.member.displayName}
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Pick a time that works for you. Each call is {data.slotDuration} minutes. Times are shown in {viewerZone().replace(/_/g, " ")}.
        </p>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

      {groups.length === 0 ? (
        <p className="text-slate-400 text-sm py-10 text-center">No times are currently available. Please check back soon.</p>
      ) : (
        <>
          <div className="space-y-5 max-h-[40vh] overflow-y-auto pr-1">
            {groups.map((g) => (
              <div key={g.day}>
                <p className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> {g.day}
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {g.slots.map((iso) => (
                    <button
                      key={iso}
                      type="button"
                      aria-pressed={selected === iso}
                      onClick={() => setSelected(iso)}
                      className={`px-2 py-2 rounded-lg text-xs font-medium border transition ${
                        selected === iso ? "bg-[#0F3B3D] text-white border-[#0F3B3D]" : "border-slate-200 dark:border-slate-700 hover:border-[#b48c3c]"
                      }`}
                    >
                      {timeLabel(iso)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {field("name", "Your name", "text", "name")}
            {field("company", "Company", "text", "organization")}
            {field("email", "Email", "email", "email")}
            {field("phone", "Phone", "tel", "tel")}
          </div>
          <label className="mt-4 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="mt-0.5" checked={form.meetingConsent} onChange={(e) => setForm({ ...form, meetingConsent: e.target.checked })} />
            <span>{MEETING_CONSENT} <span className="text-slate-400">(required)</span></span>
          </label>
          <label className="mt-2 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="mt-0.5" checked={form.marketingConsent} onChange={(e) => setForm({ ...form, marketingConsent: e.target.checked })} />
            <span>{MARKETING_CONSENT}</span>
          </label>

          <button
            type="button"
            onClick={book}
            disabled={!ready || booking}
            className="w-full mt-6 bg-[#b48c3c] text-white py-3 rounded-lg font-semibold text-sm disabled:opacity-50"
          >
            {booking ? "Booking…" : selected ? `Book ${dayLabel(selected)}, ${timeLabel(selected)}` : "Pick a time above"}
          </button>
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-lg border border-slate-100 dark:border-slate-800 overflow-hidden">
        <div className="bg-[#0F3B3D] px-8 py-5 border-b-4 border-[#b48c3c]">
          <h1 className="text-white font-bold text-lg">Aiforhomebuilder</h1>
        </div>
        <div className="p-6 sm:p-8">{children}</div>
      </div>
    </div>
  );
}
