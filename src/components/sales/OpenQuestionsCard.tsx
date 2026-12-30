"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

type OpenQuestion = {
  id: string;
  question: string;
  community: string | null;
  channel: string;
  createdAt: string;
  lead: { id: string; firstName: string; lastName: string } | null;
};

const CHANNELS: Record<string, string> = { WEBCHAT: "chat", SMS: "text", EMAIL: "email" };
const BASE = "/api/sales/kb/open-questions";

/** Questions the sales agent couldn't answer. Hidden when there are none. */
export default function OpenQuestionsCard({ onAnswered }: { onAnswered: () => void }) {
  const [questions, setQuestions] = useState<OpenQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api
        .get<{ questions: OpenQuestion[] }>(BASE)
        .then((d) => setQuestions(d.questions ?? []))
        .catch((e) => toast.error(errorMessage(e))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, run: () => Promise<string>) => {
    setBusyId(id);
    try {
      toast.success(await run());
      setQuestions((prev) => prev.filter((q) => q.id !== id));
    } catch (e) {
      toast.error(errorMessage(e));
      void load();
    } finally {
      setBusyId(null);
    }
  };

  const answer = (q: OpenQuestion) =>
    act(q.id, async () => {
      const r = await api.post<{ buyerNotified: boolean }>(`${BASE}/${q.id}/answer`, { answer: answers[q.id] });
      onAnswered();
      if (r.buyerNotified) return "Answer saved and sent to the buyer.";
      return q.lead ? "Answer saved. The buyer could not be messaged, so please follow up." : "Answer saved.";
    });

  const dismiss = (q: OpenQuestion) =>
    act(q.id, async () => {
      await api.post(`${BASE}/${q.id}/dismiss`, {});
      return "Question dismissed.";
    });

  if (!questions.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Questions the agent couldn&apos;t answer ({questions.length})</CardTitle>
        <CardDescription>
          Your answer is added to the knowledge base. If we know who asked and they agreed to be contacted, it is sent to them too.
        </CardDescription>
      </CardHeader>
      <CardContent className="divide-y divide-border">
        {questions.map((q) => (
          <div key={q.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
            <p className="text-sm font-semibold">{q.question}</p>
            <p className="text-xs text-muted-foreground">
              {q.community ? `${q.community} · ` : ""}
              {q.lead ? (
                <Link href={`/sales/leads/${q.lead.id}`} className="underline">
                  {q.lead.firstName} {q.lead.lastName === "-" ? "" : q.lead.lastName}
                </Link>
              ) : (
                "Buyer not known"
              )}
              {` · by ${CHANNELS[q.channel] || q.channel} · ${new Date(q.createdAt).toLocaleDateString()}`}
            </p>
            <textarea
              aria-label={`Answer: ${q.question}`}
              value={answers[q.id] || ""}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
              maxLength={2000}
              rows={2}
              placeholder="Write the answer as the buyer should read it"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => answer(q)} disabled={busyId !== null || !answers[q.id]?.trim()}>
                {busyId === q.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {q.lead ? "Save and send to buyer" : "Save answer"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => dismiss(q)} disabled={busyId !== null}>
                Dismiss
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
