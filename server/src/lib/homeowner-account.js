import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import prisma from "./prisma.js";
import { createWithPlanLimit, checkPlanCapacity } from "./plan-limits.js";
import { MessagingService } from "../services/messaging-service.js";
import { Templates } from "../services/templates.js";

export function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase credentials");
  return createClient(url, key);
}

/** The Supabase auth user with this email, or null. Pages through every user: a bare
 *  listUsers() returns only the first 50 across ALL tenants. */
export async function findSupabaseUserByEmail(supabaseAdmin, email) {
  const target = String(email || "").toLowerCase();
  if (!target) return null;
  const perPage = 1000;
  // ponytail: linear scan over all auth users; store the Supabase user id on User if this gets slow.
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const users = data?.users || [];
    const match = users.find((u) => String(u.email || "").toLowerCase() === target);
    if (match) return match;
    if (users.length < perPage) return null;
  }
}

export async function createHomeownerAccount({ name, email, phone = null, companyId, password = null, role = "HOMEOWNER" }) {
  email = String(email || "").trim().toLowerCase();
  if (["ADMIN", "STAFF"].includes(role)) await checkPlanCapacity(companyId, "teamSeats");
  const secret = password || randomBytes(24).toString("base64url");
  const supabaseAdmin = getSupabaseAdmin();
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: secret,
    email_confirm: true,
    user_metadata: { name },
  });
  if (authError) {
    const err = new Error(authError.message || "Failed to create authentication account");
    err.status = 400;
    throw err;
  }

  try {
    const hashedPassword = await bcrypt.hash(secret, 10);
    const create = (db) => db.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role,
        companyId,
        phone,
      },
      select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true, avatar: true },
    });
    return await (["ADMIN", "STAFF"].includes(role)
      ? createWithPlanLimit(companyId, "teamSeats", create)
      : create(prisma));
  } catch (dbError) {
    // Roll back the auth account so the email is not left half-registered.
    await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
    throw dbError;
  }
}

export async function passwordSetupLink(email) {
  const { data, error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
  if (error) throw new Error(error.message);
  const tokenHash = data.properties?.hashed_token;
  if (!tokenHash) return null;
  return `${process.env.NEXT_PUBLIC_URL || ""}/forgot-password/update?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;
}

export async function sendAccountInvite({ email, name, companyId, roleLabel, existingAccount = false }) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true, email: true },
  });
  const link = existingAccount
    ? `${process.env.NEXT_PUBLIC_URL || ""}/login`
    : await passwordSetupLink(email);
  const r = await MessagingService.sendEmail({
    companyId,
    to: email,
    subject: `${company?.name || "Aiforhomebuilder"} invited you to their warranty portal`,
    html: Templates.getAccountInviteEmail(
      { name: name || "there", roleLabel, existingAccount },
      link,
      company?.name || "Aiforhomebuilder",
    ),
    fromName: company?.name || undefined,
    fromEmail: company?.email || undefined,
    source: "account-invite",
  });
  if (!r.success) console.error(`[Invite] Email to ${email} not delivered:`, r.error || r.reason);
  return !!r.success;
}
