// Full-screen loader shown while the signed-in user loads (design only).
export function PageLoader({ label = "Loading your portal" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" data-page-loader="" className="flex h-screen flex-col items-center justify-center gap-5 bg-background">
      <div className="relative h-[72px] w-[72px]">
        {/* Track and spinning brand arc */}
        <svg viewBox="0 0 72 72" className="absolute inset-0 h-full w-full motion-safe:animate-spin [animation-duration:1.1s]" aria-hidden="true">
          <defs>
            <linearGradient id="page-loader-arc" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#00b4d8" />
              <stop offset="100%" stopColor="#00729e" />
            </linearGradient>
          </defs>
          <circle cx="36" cy="36" r="33" fill="none" stroke="currentColor" strokeWidth="3" className="text-[#00b4d8]/15" />
          <circle cx="36" cy="36" r="33" fill="none" stroke="url(#page-loader-arc)" strokeWidth="3" strokeLinecap="round" strokeDasharray="56 151" />
        </svg>
        {/* Logo tile */}
        <div className="absolute inset-[10px] flex items-center justify-center rounded-2xl bg-white p-2 shadow-[0_8px_20px_-10px_rgba(5,15,27,0.45)] ring-1 ring-black/5">
          <img src="/logo.svg" alt="" className="h-full w-full object-contain" />
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
        {label}
        <span className="flex gap-1" aria-hidden="true">
          <span className="h-1 w-1 rounded-full bg-[#00b4d8] motion-safe:animate-bounce [animation-delay:-0.3s]" />
          <span className="h-1 w-1 rounded-full bg-[#00b4d8] motion-safe:animate-bounce [animation-delay:-0.15s]" />
          <span className="h-1 w-1 rounded-full bg-[#00b4d8] motion-safe:animate-bounce" />
        </span>
      </div>
    </div>
  );
}
