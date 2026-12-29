"use client";

import { Sparkles } from "lucide-react";

type Props = {
  title?: string;
  items: string[];
  onSelect: (item: string) => void;
  disabled?: boolean;
};

export default function PromptSuggestions({
  title = "Suggestions",
  items,
  onSelect,
  disabled = false,
}: Props) {
  if (!items.length) return null;

  return (
    <div className="mb-2 rounded-2xl border border-[#dbe8ef] bg-[#f7fbfd] p-3 dark:border-slate-800 dark:bg-slate-900/60">
      <p className="mb-2 text-xs font-semibold text-[#3d5468] dark:text-slate-200">{title}</p>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <button
            key={item}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(item)}
            title={item}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#dbe8ef] bg-white px-3 py-1.5 text-xs text-[#0e2438] transition-colors hover:border-[#90e0ef] hover:bg-[#00b4d8]/10 hover:text-[#00729e] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Sparkles size={12} className="shrink-0 text-[#00b4d8]" />
            <span className="truncate">{item}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
