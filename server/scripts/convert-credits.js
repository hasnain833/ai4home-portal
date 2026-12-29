import prisma from "../src/lib/prisma.js";

const DAY = 86_400_000;
const apply = process.argv.includes("--apply");
const now = Date.now();
const companies = await prisma.company.findMany({
  where: { creditBalanceMicros: { gt: 0 }, creditGrants: { none: {} } },
  select: { id: true, name: true, plan: true, trialEndsAt: true, creditBalanceMicros: true, creditPurchasedMicros: true },
});
for (const c of companies) {
  const balance = Number(c.creditBalanceMicros);
  const bought = Math.min(balance, Number(c.creditPurchasedMicros));
  const monthly = balance - bought;
  const trial = c.plan === "trial";
  const trialEnd = c.trialEndsAt && +c.trialEndsAt > now ? +c.trialEndsAt : now + 14 * DAY;
  const grants = [
    monthly > 0 && { kind: trial ? "trial" : "monthly", micros: monthly, expiresAt: new Date(trial ? trialEnd : now + 90 * DAY) },
    bought > 0 && { kind: "purchased", micros: bought, expiresAt: new Date(now + 365 * DAY) },
  ].filter(Boolean);
  console.log(c.name, "|", c.plan, "|", grants.map((g) => `${g.kind} ${g.micros / 1000} credits until ${g.expiresAt.toISOString().slice(0, 10)}`).join(", "));
  if (apply) {
    await prisma.creditGrant.createMany({ data: grants.map((g) => ({
      companyId: c.id, kind: g.kind, amountMicros: g.micros, remainingMicros: g.micros, expiresAt: g.expiresAt, reference: `convert:${c.id}:${g.kind}`,
    })) });
  }
}
console.log(`${companies.length} companies${apply ? " converted" : " (dry run)"}`);
await prisma.$disconnect();
