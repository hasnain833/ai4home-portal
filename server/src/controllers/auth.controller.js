import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import prisma from "../lib/prisma.js";
import { waitUntil } from "@vercel/functions";
import {
  createSuperadminSessionToken,
  createSuperadminChallenge,
  verifySuperadminChallenge,
  CHALLENGE_TTL_SECONDS,
  SESSION_COOKIE_OPTIONS,
  verifySuperadminSessionToken,
  currentSessionVersion,
  revokeSessions,
} from "../lib/superadmin-session.js";
import { resolveDownloadUrl } from "../lib/storage.js";
import { PHONE_ERROR, sendSms, smsSent, toE164 } from "../services/sms.service.js";
import { MailService } from "../services/mail-service.js";
import { Templates, SmsTemplates } from "../services/templates.js";
import { effectiveSalesPermissions } from "../lib/permissions.js";
import { effectiveAdminPermissions } from "../lib/admin-permissions.js";
import { resolveFeatures } from "../lib/features.js";
import { featureUpgradePlans, getPlan, TRIAL_DAYS } from "../lib/plans.js";
import { accessState } from "../lib/billing.js";
import { passwordSetupLink, getSupabaseAdmin, findSupabaseUserByEmail } from "../lib/homeowner-account.js";
import { ALERT_DEFAULTS, withAlertDefaults } from "../lib/alert-prefs.js";

const safeEqual = (a, b) => {
  const ab = Buffer.from(String(a ?? ""), "utf8");
  const bb = Buffer.from(String(b ?? ""), "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
};

// Initialize Supabase Admin client

export const getMe = async (req, res) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  if (req.user.isSuperAdmin && req.user.id === "env-superadmin") {
    return res.json({
      id: "env-superadmin",
      email: req.user.email,
      name: req.user.name || "Super Admin",
      role: "admin",
      isSuperAdmin: true,
      adminPermissions: effectiveAdminPermissions({ isSuperAdmin: true }),
      salesPermissions: effectiveSalesPermissions({ role: "ADMIN", isSuperAdmin: true }),
      hasWarrantyAccess: true,
      hasSalesAccess: true,
      verificationStatus: "VERIFIED",
      verificationDocUrl: null,
      companyLogo: null,
      companyName: "System Administration",
      avatar: null,
      online: true,
    });
  }

  const dbUser = await prisma.user.findUnique({
    where: { email: req.user.email },
    include: { company: true, properties: true },
  });

  if (!dbUser) {
    return res
      .status(404)
      .json({ message: "User profile not found in local database." });
  }

  if (dbUser.role === "SUPER_STAFF") {
    return res.json({
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      phone: dbUser.phone,
      role: "super_staff",
      isSuperAdmin: false,
      isSuperStaff: true,
      adminPermissions: effectiveAdminPermissions({ isSuperStaff: true, adminPermissions: dbUser.adminPermissions }),
      salesPermissions: [],
      hasWarrantyAccess: false,
      hasSalesAccess: false,
      verificationStatus: "VERIFIED",
      companyName: "Aiforhomebuilder",
      avatar: dbUser.avatar || null,
      online: true,
    });
  }

  const isAdmin = dbUser.role === "ADMIN" || dbUser.role === "SUPER_ADMIN";
  const isSuperAdmin = dbUser.role === "SUPER_ADMIN";
  const isStaff = dbUser.role === "STAFF";
  const avatarUrl = isAdmin
    ? dbUser.company?.logo || null
    : dbUser.avatar || null;

  const companyWarrantyEnabled = dbUser.company?.warrantyEnabled ?? true;
  const companySalesEnabled = dbUser.company?.salesEnabled ?? true;

  const isTrade = dbUser.role === "TRADE";
  const hasWarrantyAccess = isSuperAdmin
    ? true
    : !isTrade &&
      (isAdmin || isStaff || dbUser.hasWarrantyAccess) &&
      companyWarrantyEnabled;
  // Homeowners only ever use Warranty Care: the Sales Hub is for the builder's team.
  const hasSalesAccess = isSuperAdmin
    ? true
    : !isTrade && dbUser.role !== "HOMEOWNER" &&
      (isAdmin || isStaff || dbUser.hasSalesAccess) && companySalesEnabled;

  const verificationStatus = isSuperAdmin
    ? "VERIFIED"
    : dbUser.company?.verificationStatus || "VERIFIED";

  const {
    password: _password,
    emailChangeTokenHash: _emailChangeTokenHash,
    company: _company,
    ...safeUser
  } = dbUser;
  const canSeeCompanyDocs = isAdmin || isStaff;

  return res.json({
    ...safeUser,
    salesPermissions: effectiveSalesPermissions({
      role: isSuperAdmin ? "ADMIN" : dbUser.role,
      isSuperAdmin,
      salesPermissions: dbUser.salesPermissions,
    }),
    hasWarrantyAccess,
    hasSalesAccess,
    verificationStatus,
    verificationDocUrl: canSeeCompanyDocs
      ? await resolveDownloadUrl(dbUser.company?.verificationDocUrl)
      : null,
    agreementDocUrl: canSeeCompanyDocs
      ? await resolveDownloadUrl(dbUser.company?.agreementDocUrl)
      : null,
    agreementVersion: dbUser.company?.agreementVersion || null,
    avatar: avatarUrl,
    companyLogo: dbUser.company?.logo || null,
    companyName: dbUser.company?.name || null,
    role: isSuperAdmin ? "admin" : dbUser.role.toLowerCase(),
    isSuperAdmin,
    adminPermissions: effectiveAdminPermissions({ isSuperAdmin }),
    // Which features the Super Admin has switched on for this company (missing key = on).
    features: resolveFeatures(isSuperAdmin ? null : dbUser.company),
    creditsExhausted: !!dbUser.company && Number(dbUser.company.creditBalanceMicros) <= 0,
    // Trial countdown and read-only state for the portal banner (lib/billing.js accessState).
    access: isSuperAdmin ? null : accessState(dbUser.company),
    setupStep: dbUser.company?.setupStep,
    plan: dbUser.company?.plan || "trial",
    upgradePlans: featureUpgradePlans(isSuperAdmin ? null : dbUser.company),
    online: true,
  });
};

export const updateProfile = async (req, res) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const { name, avatar, email, lastActiveWorkspace } = req.body;

  const updateData = {};
  if (name) updateData.name = name;
  if (req.body.phone !== undefined) {
    const phone = toE164(req.body.phone);
    if (phone === undefined) {
      return res.status(400).json({ message: PHONE_ERROR });
    }
    updateData.phone = phone;
  }
  if (avatar !== undefined) updateData.avatar = avatar;
  if (lastActiveWorkspace) {
    if (!["warranty", "sales"].includes(lastActiveWorkspace)) {
      return res.status(400).json({ message: "Unknown workspace" });
    }
    updateData.lastActiveWorkspace = lastActiveWorkspace;
  }

  if (email && email.toLowerCase() !== String(req.user.email || "").toLowerCase()) {
    return res.status(400).json({
      message: "Use POST /api/auth/email-change to change your sign-in email — it must be confirmed from the new address.",
    });
  }

  if (Object.keys(updateData).length === 0) {
    return res.status(200).json({ message: "No db fields updated" });
  }

  const updatedDbUser = await prisma.user.update({
    where: { email: req.user.email },
    data: updateData,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      companyId: true,
      avatar: true,
      phone: true,
      lastActiveWorkspace: true,
    },
  });

  return res.json({
    ...updatedDbUser,
    role: updatedDbUser.role.toLowerCase(),
  });
};

// Homeowner alert settings (Profile page): defaults and the senders' check live in lib/alert-prefs.js.
export const getAlertPrefs = async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { alertPrefs: true } });
  return res.json(withAlertDefaults(user?.alertPrefs));
};

export const updateAlertPrefs = async (req, res) => {
  // Keep only known alerts and channels with true/false values.
  const prefs = {};
  for (const [key, def] of Object.entries(ALERT_DEFAULTS)) {
    const sent = req.body?.[key];
    if (!sent || typeof sent !== "object") continue;
    for (const channel of Object.keys(def)) {
      if (typeof sent[channel] === "boolean") (prefs[key] ||= {})[channel] = sent[channel];
    }
  }
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { alertPrefs: true } });
  const merged = withAlertDefaults(user?.alertPrefs);
  for (const [key, value] of Object.entries(prefs)) merged[key] = { ...merged[key], ...value };
  await prisma.user.update({ where: { id: req.user.id }, data: { alertPrefs: merged } });
  return res.json(merged);
};

const EMAIL_CHANGE_TTL_HOURS = 24;
const EMAIL_RE = /^\S+@\S+\.\S+$/;

const hashToken = (raw) => crypto.createHash("sha256").update(String(raw)).digest("hex");


export const requestEmailChange = async (req, res) => {
  if (!req.user) return res.status(401).json({ message: "Unauthorized" });
  if (req.user.isSuperAdmin && req.user.id === "env-superadmin") {
    return res.status(400).json({
      message:
        "The environment super-admin address is set in configuration and cannot be changed here.",
    });
  }

  const newEmail = String(req.body?.email || "").trim().toLowerCase();
  const currentEmail = String(req.user.email || "").toLowerCase();

  if (!newEmail) return res.status(400).json({ message: "Email is required" });
  if (!EMAIL_RE.test(newEmail)) return res.status(400).json({ message: "Invalid email format" });
  if (newEmail === currentEmail) {
    return res.status(400).json({ message: "That is already your sign-in email" });
  }

  const taken = await prisma.user.findUnique({ where: { email: newEmail } });
  if (taken) {
    return res.status(400).json({ message: "An account with this email already exists" });
  }

  const user = await prisma.user.findUnique({ where: { email: currentEmail } });
  if (!user) return res.status(404).json({ message: "User profile not found" });

  if (!MailService.hasPlatformSender()) {
    return res.status(503).json({
      message:
        "Email is not configured on this deployment, so the confirmation link cannot be sent. " +
        "Set SMTP_USER and SMTP_PASS and try again.",
    });
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + EMAIL_CHANGE_TTL_HOURS * 60 * 60 * 1000);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      pendingEmail: newEmail,
      emailChangeTokenHash: hashToken(rawToken),
      emailChangeExpiresAt: expiresAt,
    },
  });

  const confirmUrl = `${process.env.NEXT_PUBLIC_URL}/api/auth/email-change/confirm?token=${rawToken}`;

  const verify = await MailService.sendEmail({
    to: newEmail,
    subject: "Confirm your new sign-in email",
    companyId: user.companyId,
    source: "email-change",
    noReply: true,
    html: Templates.getEmailChangeVerifyEmail(
      user.name,
      currentEmail,
      newEmail,
      confirmUrl,
      EMAIL_CHANGE_TTL_HOURS,
    ),
  });

  if (!verify?.success) {
    await prisma.user.update({
      where: { id: user.id },
      data: { pendingEmail: null, emailChangeTokenHash: null, emailChangeExpiresAt: null },
    });
    console.error("[Auth] Email-change verification mail failed:", verify?.error);
    return res
      .status(502)
      .json({ message: "Could not send the confirmation email. Please try again." });
  }

  try {
    await MailService.sendEmail({
      to: currentEmail,
      subject: "Sign-in email change requested",
      html: Templates.getEmailChangeNoticeEmail(
        user.name,
        currentEmail,
        newEmail,
        EMAIL_CHANGE_TTL_HOURS,
      ),
      companyId: user.companyId,
      source: "email-change-notice",
    });
  } catch (noticeError) {
    console.error("[Auth] Email-change notice to the old address failed:", noticeError.message);
  }

  return res.json({
    message: `Confirmation sent to ${newEmail}. Your sign-in email changes once you open that link.`,
    pendingEmail: newEmail,
    expiresAt,
  });
};

export const confirmEmailChange = async (req, res) => {
  const redirect = (params) =>
    res.redirect(`${process.env.NEXT_PUBLIC_URL}/login?${new URLSearchParams(params).toString()}`);

  try {
    const rawToken = String(req.query?.token || "");
    if (!rawToken) return redirect({ emailChange: "invalid" });

    const user = await prisma.user.findFirst({
      where: { emailChangeTokenHash: hashToken(rawToken) },
    });

    if (!user || !user.pendingEmail) return redirect({ emailChange: "invalid" });

    const clearPending = () =>
      prisma.user.update({
        where: { id: user.id },
        data: { pendingEmail: null, emailChangeTokenHash: null, emailChangeExpiresAt: null },
      });

    if (!user.emailChangeExpiresAt || user.emailChangeExpiresAt.getTime() < Date.now()) {
      await clearPending();
      return redirect({ emailChange: "expired" });
    }

    const newEmail = user.pendingEmail.toLowerCase();

    const taken = await prisma.user.findUnique({ where: { email: newEmail } });
    if (taken && taken.id !== user.id) {
      await clearPending();
      return redirect({ emailChange: "taken" });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const supabaseUser = await findSupabaseUserByEmail(supabaseAdmin, user.email);
    if (!supabaseUser) {
      console.error(`[Auth] No Supabase auth user for ${user.email} — email change aborted.`);
      return redirect({ emailChange: "failed" });
    }

    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(supabaseUser.id, {
      email: newEmail,
      email_confirm: true,
    });
    if (authError) {
      console.error("[Auth] Supabase email update failed:", authError.message);
      return redirect({ emailChange: "failed" });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        email: newEmail,
        pendingEmail: null,
        emailChangeTokenHash: null,
        emailChangeExpiresAt: null,
      },
    });

    console.log(`[Auth] Sign-in email changed for user ${user.id}.`);
    return redirect({ emailChange: "success", email: newEmail });
  } catch (error) {
    console.error("[Auth] Email change confirmation failed:", error);
    return redirect({ emailChange: "failed" });
  }
};

/// Drops a pending change so the field stops showing "awaiting confirmation".
export const cancelEmailChange = async (req, res) => {
  if (!req.user) return res.status(401).json({ message: "Unauthorized" });
  await prisma.user.updateMany({
    where: { email: String(req.user.email || "").toLowerCase() },
    data: { pendingEmail: null, emailChangeTokenHash: null, emailChangeExpiresAt: null },
  });
  return res.json({ message: "Pending email change cancelled" });
};

async function startSuperadminSession(res, claims) {
  // Stamped with the current version, so signing out (which bumps it) ends this session too.
  const sv = await currentSessionVersion(claims.id);
  res.cookie("superadmin_session", createSuperadminSessionToken({ ...claims, sv }), SESSION_COOKIE_OPTIONS);
  return res.json({ message: "Authenticated", isSuperAdmin: true });
}

// The password was right; the session waits for the emailed code.
async function challengeSuperadmin(res, claims) {
  // Way back in if email delivery is down. Set it only for as long as that lasts.
  if (process.env.SUPERADMIN_MFA_DISABLED === "1") {
    console.warn("[Auth] SUPERADMIN_MFA_DISABLED is set: Super Admin signed in without a code.");
    return startSuperadminSession(res, claims);
  }

  const { code, challenge } = createSuperadminChallenge(claims);
  const mail = await MailService.sendEmail({
    to: claims.email,
    subject: "Your Super Admin sign-in code",
    html: Templates.getSuperadminCodeEmail(code),
    source: "superadmin-mfa",
    noReply: true,
    branding: "platform",
  });
  if (!mail.success) {
    console.error("[Auth] Super Admin code not delivered:", mail.error);
    return res.status(502).json({
      message: "We couldn't email your sign-in code. Please try again.",
      code: "MFA_SEND_FAILED",
    });
  }
  return res.json({ mfaRequired: true, challenge });
}

export const superadminVerifyCode = async (req, res) => {
  const { challenge, code } = req.body || {};
  const verified = verifySuperadminChallenge(challenge, String(code ?? "").trim());
  if (!verified) {
    return res.status(401).json({ message: "That code is incorrect or has expired." });
  }

  // Single use: the primary key refuses a second claim on the same challenge.
  try {
    await prisma.rateLimit.create({
      data: {
        key: `superadmin-mfa:${verified.jti}`,
        count: 1,
        resetAt: new Date(Date.now() + CHALLENGE_TTL_SECONDS * 1000),
      },
    });
  } catch (err) {
    if (err?.code !== "P2002") throw err;
    return res.status(401).json({ message: "That code is incorrect or has expired." });
  }

  return startSuperadminSession(res, verified.claims);
};

export const superadminLogin = async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password || typeof email !== "string" || typeof password !== "string") {
    return res
      .status(400)
      .json({ message: "Email and password are required" });
  }

  const envEmail = process.env.SUPERADMIN_EMAIL;
  const envPassword = process.env.SUPERADMIN_PASSWORD;
  const emailMatches =
    !!envEmail &&
    String(email).trim().toLowerCase() === envEmail.trim().toLowerCase();

  if (
    envEmail &&
    envPassword &&
    emailMatches &&
    safeEqual(password, envPassword)
  ) {
    return await challengeSuperadmin(res, {
      id: "env-superadmin",
      email: envEmail.trim(),
      name: "Super Admin",
      role: "SUPER_ADMIN",
      companyId: null,
    });
  }

  const dbUser = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });

  if (!dbUser || dbUser.role !== "SUPER_ADMIN") {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const passwordMatch = await bcrypt.compare(password, dbUser.password);
  if (!passwordMatch) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  return await challengeSuperadmin(res, {
    id: dbUser.id,
    email: dbUser.email,
    name: dbUser.name || "Super Admin",
    role: dbUser.role,
    companyId: dbUser.companyId || null,
  });
};

export const logout = async (req, res) => {
  // Signing out ends this admin's sessions on every device, not just this browser's cookie.
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)superadmin[_-]session=([^;]+)/)?.[1];
  const session = cookie ? verifySuperadminSessionToken(decodeURIComponent(cookie)) : null;
  if (session?.id) {
    await revokeSessions(session.id).catch((e) => console.error("[Auth] Session revoke failed:", e.message));
  }
  res.clearCookie("superadmin_session", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
  return res.json({ message: "Logged out" });
};

/**
 * A signup whose email was never confirmed holds its email: signing up again said "User
 * already exists" and signing in said "Email not confirmed", so a lost verification email (or
 * someone signing up with another builder's address first) locked the email out for good.
 * Such a pending signup (an admin, alone in a company, whose Supabase login was never
 * confirmed) is deleted so the new signup can go ahead. Returns false, leaving everything as
 * it is, for any confirmed or otherwise real account.
 */
async function discardUnconfirmedSignup(user) {
  if (user.role !== "ADMIN" || !user.companyId) return false;
  try {
    const members = await prisma.user.count({ where: { companyId: user.companyId } });
    if (members !== 1) return false;
    const supabaseAdmin = getSupabaseAdmin();
    const authUser = await findSupabaseUserByEmail(supabaseAdmin, user.email);
    if (!authUser || authUser.email_confirmed_at || authUser.last_sign_in_at) return false;

    await supabaseAdmin.auth.admin.deleteUser(authUser.id);
    await prisma.$transaction([
      prisma.user.delete({ where: { id: user.id } }),
      prisma.company.delete({ where: { id: user.companyId } }),
    ]);
    console.log(`[Signup] Replaced an unconfirmed signup for company ${user.companyId}.`);
    return true;
  } catch (error) {
    console.error("[Signup] Could not replace an unconfirmed signup:", error.message);
    return false;
  }
}

const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "yandex.com", "zoho.com"]);

// One trial per company: same work email domain or same phone (last 10 digits).
export async function hadTrial(email, phone) {
  const domain = email.split("@")[1];
  if (!FREE_MAIL.has(domain) && await prisma.company.findFirst({ where: { email: { endsWith: `@${domain}`, mode: "insensitive" } }, select: { id: true } })) return true;
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return false;
  const rows = await prisma.$queryRaw`SELECT 1 FROM "Company" WHERE right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = ${digits} LIMIT 1`;
  return rows.length > 0;
}

export const signup = async (req, res) => {
  try {
    const { companyName, password, companyPhone, companyAddress } = req.body || {};
    // Supabase stores emails lowercased and requireAuth looks users up by that exact
    // value, so a mixed-case email here would create an account that can never sign in.
    const companyEmail = String(req.body?.companyEmail || "").trim().toLowerCase();

    if (!companyName || !companyEmail || !password || typeof password !== "string") {
      return res.status(400).json({ message: "Missing required fields" });
    }
    if (!EMAIL_RE.test(companyEmail)) {
      return res.status(400).json({ message: "Invalid email format" });
    }

    if (password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: companyEmail },
    });
    if (existingUser && !(await discardUnconfirmedSignup(existingUser))) {
      return res.status(400).json({ message: "User already exists" });
    }

    if (await hadTrial(companyEmail, companyPhone)) {
      return res.status(409).json({ message: "This company already has an account. Sign in, or contact us to start again." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const trialGrant = getPlan("trial").initialCreditsMicros;
    const trialEndsAt = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
    const newCompany = await prisma.company.create({
      data: {
        name: companyName,
        trialEndsAt,
        creditBalanceMicros: trialGrant,
        creditBudgetMicros: trialGrant,
        creditLedger: { create: { kind: "grant", amountMicros: trialGrant, balanceMicros: trialGrant } },
        creditGrants: { create: { kind: "trial", amountMicros: trialGrant, remainingMicros: trialGrant, expiresAt: trialEndsAt } },
        email: companyEmail,
        phone: companyPhone || null,
        address: companyAddress || null,
        warrantyEnabled: true,
        // Every plan includes both workspaces (lib/plans.js); the Super Admin can switch one off.
        salesEnabled: true,
        verificationStatus: "VERIFIED",
      },
    });

    await prisma.user.create({
      data: {
        email: companyEmail,
        password: hashedPassword,
        name: companyName,
        role: "ADMIN",
        companyId: newCompany.id,
      },
    });

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    );

    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "signup",
      email: companyEmail,
      password,
      options: {
        redirectTo: `${process.env.NEXT_PUBLIC_URL}/login?signup=success`,
        data: {
          name: companyName,
          role: "ADMIN",
          companyName,
          companyEmail,
          companyPhone,
          companyAddress,
        },
      },
    });

    if (error) {
      await prisma.user.delete({ where: { email: companyEmail } });
      await prisma.company.delete({ where: { id: newCompany.id } });
      return res.status(400).json({ message: error.message });
    }

    // The login page trades this one-time token for a session (verifyOtp), so the
    // verification click signs the builder in and opens their dashboard.
    const tokenHash = data.properties?.hashed_token;
    const actionLink = tokenHash && `${process.env.NEXT_PUBLIC_URL}/login?token_hash=${encodeURIComponent(tokenHash)}&type=signup`;
    if (!actionLink) {
      await prisma.user.delete({ where: { email: companyEmail } });
      await prisma.company.delete({ where: { id: newCompany.id } });
      return res
        .status(500)
        .json({ message: "Failed to generate action link" });
    }

    // Registration mail is platform-owned — the tenant has no SMTP config yet.
    const verificationMail = await MailService.sendEmail({
      to: companyEmail,
      subject: "Verify Your Account",
      html: Templates.getSignupVerificationEmail(companyName, actionLink),
      companyId: newCompany.id,
      source: "signup-verification",
      noReply: true,
    });

    if (!verificationMail.success) {
      console.error(
        "Email send failure, rolling back registration:",
        verificationMail.error,
      );
      await prisma.user.delete({ where: { email: companyEmail } });
      await prisma.company.delete({ where: { id: newCompany.id } });

      // Pages through every auth user; the first page alone missed anyone past user 50,
      // leaving an orphan that blocked signing up again with the same email.
      const supabaseUser = await findSupabaseUserByEmail(supabaseAdmin, companyEmail).catch(() => null);
      if (supabaseUser) {
        await supabaseAdmin.auth.admin.deleteUser(supabaseUser.id);
      }

      return res.status(500).json({
        message:
          "Failed to send verification email. Account creation rolled back.",
      });
    }

    try {
      const adminNotifyEmail = process.env.SUPERADMIN_EMAIL;
      const adminNotifyPhone = process.env.SUPERADMIN_PHONE;
      const adminUrl = `${process.env.NEXT_PUBLIC_URL || ""}/admin/verifications`;

      if (adminNotifyEmail) {
        await MailService.sendEmail({
          to: adminNotifyEmail,
          subject: `New tenant registration: ${companyName}`,
          html: Templates.getAdminNewTenantEmail(companyName, companyEmail, companyPhone, adminUrl),
          companyId: newCompany.id,
          source: "new-tenant-alert",
          noReply: true,
        });
      } else {
        console.warn(
          "[Signup] SUPERADMIN_EMAIL missing - skipping admin email notification.",
        );
      }

      if (adminNotifyPhone) {
        const adminSms = await sendSms({
          to: adminNotifyPhone,
          tag: "tenant-registration",
          body: SmsTemplates.getAdminNewTenantSms(companyName, companyEmail, companyPhone),
          companyId: newCompany.id,
          source: "new-tenant-alert",
          // Addressed to platform staff, not the tenant, so it is not branded.
          brand: false,
        });
        if (!smsSent(adminSms)) {
          console.warn(
            `[Signup] Admin SMS not delivered (${adminSms.outcome}): ${adminSms.error}`,
          );
        }
      } else {
        console.warn(
          "[Signup] SUPERADMIN_PHONE missing - skipping admin SMS notification.",
        );
      }
    } catch (adminMailError) {
      console.error(
        "[Signup] Failed to notify admin of new registration:",
        adminMailError,
      );
    }

    return res.json({ message: "Verification email sent successfully" });
  } catch (error) {
    console.error("Signup link error:", error);
    return res
      .status(500)
      .json({ message: error.message || "Internal server error" });
  }
};

async function sendPasswordReset(email) {
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return;

    const actionLink = await passwordSetupLink(email);
    if (!actionLink) throw new Error("no action link generated");

    const result = await MailService.sendEmail({
      to: email,
      subject: "Password Reset Request",
      html: Templates.getForgotPasswordEmail(actionLink),
      source: "password-reset",
      noReply: true,
      branding: "platform",
    });
    if (!result.success) throw new Error(result.error || "email not delivered");
  } catch (error) {
    console.error("Recovery link error:", error);
  }
}

export const forgotPassword = async (req, res) => {
  const { email } = req.body || {};

  if (!email || typeof email !== "string") {
    return res.status(400).json({ message: "Email is required" });
  }

  // Answers before the lookup, so neither the reply nor its timing says whether
  // the account exists. Delivery failures therefore show only in the logs.
  waitUntil(sendPasswordReset(email.trim().toLowerCase()));
  return res.json({ message: "If that email has an account, a reset link is on its way." });
};
