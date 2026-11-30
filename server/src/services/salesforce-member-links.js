// Each team member's booking page (/demo/<slug>) on their Salesforce User, so Salesforce email
// templates can use {!User.AI4HB_Booking_Link__c} and every rep sends their own link.
import { createHash } from "crypto";
import prisma from "../lib/prisma.js";
import { appUrl } from "../lib/b2b.js";
import { listBookableMembers } from "../lib/staff-booking.js";
import { platformSalesforceSyncState, savePlatformSalesforceSyncState } from "../lib/platform-salesforce.js";

const API = "/services/data/v59.0";
export const USER_LINK_FIELD = "AI4HB_Booking_Link__c";
const ENV_SUPERADMIN_ID = "env-superadmin";
const soqlString = (v) => `'${String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** Members taking bookings, with the email their Salesforce User is matched on. */
export async function memberLinks() {
  const profiles = await listBookableMembers();
  const users = await prisma.user.findMany({ where: { id: { in: profiles.map((p) => p.userId) } }, select: { id: true, email: true } });
  return profiles
    .map((p) => ({
      email: String((p.userId === ENV_SUPERADMIN_ID ? process.env.SUPERADMIN_EMAIL : users.find((u) => u.id === p.userId)?.email) || "").toLowerCase(),
      link: `${appUrl()}/demo/${p.slug}`,
    }))
    .filter((m) => m.email);
}

/** True when the User object has the booking-link field and this Salesforce user can edit it. */
export async function userLinkFieldReady(client) {
  const describe = await client.apiRequest(`${API}/sobjects/User/describe`);
  return !!(describe.fields || []).find((f) => f.name.toLowerCase() === USER_LINK_FIELD.toLowerCase())?.updateable;
}

/**
 * Sync phase: writes each member's link onto their active Salesforce User (matched by email).
 * Skipped without any API call while the links are unchanged since the last push. A member with
 * no matching Salesforce user is reported once; "Full resync" clears the hash to try again.
 */
export async function pushMemberLinks(client) {
  const out = { more: false, pushed: 0, errors: [] };
  const members = await memberLinks();
  const hash = createHash("sha1").update(JSON.stringify(members)).digest("hex");
  if ((await platformSalesforceSyncState()).memberLinksHash === hash) return out;
  if (!members.length || !(await userLinkFieldReady(client))) return out; // field added later: next run pushes

  const { records = [] } = await client.query(
    `SELECT Id, Email, ${USER_LINK_FIELD} FROM User WHERE IsActive = true AND Email IN (${members.map((m) => soqlString(m.email)).join(", ")})`,
  );
  let failed = false;
  for (const m of members) {
    const user = records.find((r) => String(r.Email || "").toLowerCase() === m.email);
    if (!user) {
      out.errors.push(`No active Salesforce user with the email ${m.email}, so their booking link wasn't added.`);
      continue;
    }
    if (user[USER_LINK_FIELD] === m.link) continue;
    try {
      await client.apiRequest(`${API}/sobjects/User/${user.Id}`, { method: "PATCH", body: JSON.stringify({ [USER_LINK_FIELD]: m.link }) });
      out.pushed++;
    } catch (e) {
      failed = true; // a write error (permission, outage) is retried next run
      out.errors.push(`Salesforce user ${m.email}: ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  if (!failed) await savePlatformSalesforceSyncState({ ...(await platformSalesforceSyncState()), memberLinksHash: hash });
  return out;
}
