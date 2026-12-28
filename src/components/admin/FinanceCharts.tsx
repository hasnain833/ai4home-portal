export const OCEAN = "#00729e";
export const CYAN = "#00b4d8";
export const ICE = "#90cfe0";
export const MARGIN = "#d9822b";
const RED = "#b42318";

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents < 10_000 ? 2 : 0 });
const short = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
const Empty = ({ text }: { text: string }) => <p className="py-10 text-center text-sm text-muted-foreground">{text}</p>;

export function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-4 text-[13px] text-muted-foreground">
      {items.map(([label, color]) => (
        <span key={label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />{label}</span>
      ))}
    </div>
  );
}

export function TrendChart({ trend, fixedCents }: { trend: { month: string; revenueCents: number | null; costCents: number }[]; fixedCents: number }) {
  const W = 800, H = 260, L = 48, B = 28, T = 26;
  const rows = trend.map((t) => ({ ...t, cost: t.costCents + fixedCents }));
  const max = Math.max(100, ...rows.map((r) => Math.max(r.revenueCents ?? 0, r.cost))) * 1.1;
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  const step = (W - L) / rows.length, bw = Math.min(38, step / 2 - 8);
  const x = (i: number) => L + i * step + step / 2 - bw - 2;
  const pts = rows.flatMap((r, i) => (r.revenueCents ? [[x(i) + bw + 2, H - B - Math.max(0, (r.revenueCents - r.cost) / r.revenueCents) * (H - B - T), Math.round(((r.revenueCents - r.cost) / r.revenueCents) * 100)]] : []));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Revenue and cost by month">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W} y1={y(max * f / 1.1)} y2={y(max * f / 1.1)} className="stroke-border" />
          <text x={L - 8} y={y(max * f / 1.1) + 4} textAnchor="end" fontSize="12" className="fill-muted-foreground">{usd(Math.round(max * f / 1.1))}</text>
        </g>
      ))}
      {rows.map((r, i) => (
        <g key={r.month}>
          <rect x={x(i)} y={y(r.revenueCents ?? 0)} width={bw} height={y(0) - y(r.revenueCents ?? 0)} rx="5" fill={OCEAN}><title>{`${short(r.month)} revenue ${r.revenueCents === null ? "unknown" : usd(r.revenueCents)}`}</title></rect>
          <rect x={x(i) + bw + 4} y={y(r.cost)} width={bw} height={y(0) - y(r.cost)} rx="5" fill={ICE}><title>{`${short(r.month)} cost ${usd(r.cost)}`}</title></rect>
          <text x={x(i) + bw + 2} y={H - 8} textAnchor="middle" fontSize="13" className="fill-muted-foreground">{short(r.month)}</text>
        </g>
      ))}
      {pts.length > 1 && <polyline points={pts.map((p) => `${p[0]},${p[1]}`).join(" ")} fill="none" stroke={MARGIN} strokeWidth="2.5" />}
      {pts.map(([px, py, m]) => (
        <g key={px}>
          <circle cx={px} cy={py} r="4" fill={MARGIN} />
          <text x={px} y={py - 9} textAnchor="middle" fontSize="12" fontWeight="600" className="fill-[#a15c07] dark:fill-amber-300">{m}%</text>
        </g>
      ))}
    </svg>
  );
}

export function Ring({ parts }: { parts: { label: string; cents: number; color: string }[] }) {
  const total = parts.reduce((n, p) => n + p.cents, 0);
  if (!total) return <Empty text="No usage cost this month." />;
  const R = 95, r0 = 62, c = 110, at = (t: number, rr: number) => [c + rr * Math.cos(t), c + rr * Math.sin(t)];
  let a = -Math.PI / 2;
  return (
    <div className="space-y-4">
      <svg viewBox="0 0 220 220" className="mx-auto block w-48" role="img" aria-label="Usage cost by channel">
        {parts.length === 1 ? <circle cx={c} cy={c} r={(R + r0) / 2} fill="none" stroke={parts[0].color} strokeWidth={R - r0} /> : parts.map((p) => {
          const b = a + Math.max((p.cents / total) * 2 * Math.PI, 0.02), big = b - a > Math.PI ? 1 : 0;
          const [x1, y1] = at(a, R), [x2, y2] = at(b, R), [x3, y3] = at(b, r0), [x4, y4] = at(a, r0);
          a = b;
          return <path key={p.label} d={`M${x1} ${y1}A${R} ${R} 0 ${big} 1 ${x2} ${y2}L${x3} ${y3}A${r0} ${r0} 0 ${big} 0 ${x4} ${y4}Z`} fill={p.color} className="stroke-card" strokeWidth="2"><title>{`${p.label} ${usd(p.cents)}`}</title></path>;
        })}
        <text x={c} y={c - 2} textAnchor="middle" fontSize="24" fontWeight="700" className="fill-foreground">{usd(total)}</text>
        <text x={c} y={c + 18} textAnchor="middle" fontSize="12" className="fill-muted-foreground">usage cost</text>
      </svg>
      <div className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-x-3 gap-y-2 text-sm">
        {parts.map((p) => [
          <span key={`${p.label}-c`} className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />,
          <span key={`${p.label}-l`}>{p.label}</span>,
          <b key={`${p.label}-v`} className="text-right tabular-nums">{usd(p.cents)}</b>,
          <span key={`${p.label}-p`} className="text-right tabular-nums text-muted-foreground">{((p.cents / total) * 100).toFixed(1)}%</span>,
        ])}
      </div>
    </div>
  );
}

export function DailyChart({ days, month }: { days: number[]; month: string }) {
  if (!days.some(Boolean)) return <Empty text="No usage cost on any day this month." />;
  const W = 1200, H = 180, L = 48, B = 24, max = Math.max(...days) * 1.15;
  const avg = days.reduce((a, b) => a + b, 0) / days.length, hi = days.indexOf(Math.max(...days));
  const bw = (W - L) / Math.max(days.length, 28) - 6, y = (v: number) => H - B - (v / max) * (H - B - 18);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Usage cost per day">
      <line x1={L} x2={W} y1={y(0)} y2={y(0)} className="stroke-border" />
      {days.map((v, i) => {
        const X = L + i * (bw + 6) + 3;
        return (
          <g key={i}>
            <rect x={X} y={y(v)} width={bw} height={y(0) - y(v)} rx="4" fill={i === hi ? OCEAN : CYAN}><title>{`${short(month)} ${i + 1}: ${usd(v)}`}</title></rect>
            {i % 3 === 0 && <text x={X + bw / 2} y={H - 6} textAnchor="middle" fontSize="12" className="fill-muted-foreground">{i + 1}</text>}
            {i === hi && <text x={X + bw / 2} y={y(v) - 6} textAnchor="middle" fontSize="12" fontWeight="600" className="fill-foreground">{usd(v)}</text>}
          </g>
        );
      })}
      <line x1={L} x2={W} y1={y(avg)} y2={y(avg)} className="stroke-foreground" strokeDasharray="5 5" />
      <text x={W - 4} y={y(avg) - 6} textAnchor="end" fontSize="12" fontWeight="600" className="fill-foreground stroke-card" strokeWidth="5" strokeLinejoin="round" paintOrder="stroke">avg {usd(avg)}/day</text>
    </svg>
  );
}

export function CompanyBars({ rows, cap }: { rows: { id: string; name: string; revenueCents: number | null; costCents: number; costShare: number | null }[]; cap: number }) {
  if (!rows.length) return <Empty text="No paying companies or usage this month." />;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.revenueCents ?? 0, r.costCents)));
  return (
    <div className="space-y-3">
      {rows.map((r) => {
        const over = r.costShare !== null && r.costShare > cap;
        return (
          <div key={r.id} className="grid grid-cols-[130px_1fr] items-center gap-3 text-[13px]">
            <span className="truncate font-semibold">{r.name}</span>
            <div className="space-y-1">
              {[[r.revenueCents ?? 0, OCEAN, usd(r.revenueCents ?? 0)], [r.costCents, over ? RED : ICE, `${usd(r.costCents)}${over ? " · over cap" : ""}`]].map(([v, color, shown], i) => (
                <div key={i} className="flex items-center gap-2">
                  <div className="h-3 rounded-sm" style={{ width: `${Math.max(0.5, ((v as number) / max) * 80)}%`, background: color as string }} />
                  <span className={`tabular-nums ${i && over ? "font-semibold text-[#b42318] dark:text-rose-300" : "text-muted-foreground"}`}>{shown}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CreditBars({ rows }: { rows: { id: string; name: string; creditsUsed: number; creditsLeft: number }[] }) {
  const shown = rows.filter((r) => r.creditsUsed + r.creditsLeft > 0);
  if (!shown.length) return <Empty text="No credits held yet." />;
  return (
    <div className="space-y-3">
      {shown.map((r) => {
        const used = r.creditsUsed / (r.creditsUsed + r.creditsLeft), low = used > 0.9;
        return (
          <div key={r.id} className="grid grid-cols-[130px_1fr_80px] items-center gap-3 text-[13px]">
            <span className="truncate font-semibold">{r.name}</span>
            <div className="h-5 overflow-hidden rounded-full bg-[#e1edf3] dark:bg-white/10" title={`${Math.round(r.creditsUsed).toLocaleString()} used, ${Math.round(r.creditsLeft).toLocaleString()} left`}>
              <div className="h-5 rounded-full" style={{ width: `${Math.max(1, used * 100)}%`, background: low ? RED : OCEAN }} />
            </div>
            <span className={`text-right font-semibold tabular-nums ${low ? "text-[#b42318] dark:text-rose-300" : "text-muted-foreground"}`}>{Math.round(used * 100)}% used</span>
          </div>
        );
      })}
    </div>
  );
}
