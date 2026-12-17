import { PHONE_ERROR, toE164 } from "../services/sms.service.js";
import prisma from "../lib/prisma.js";
import bcrypt from "bcryptjs";
import { PlanLimitError, planLimitResponse } from "../lib/plan-limits.js";
import {
  SALES_PERMISSIONS,
  normalizeSalesPermissions,
} from "../lib/permissions.js";
import { createHomeownerAccount, sendAccountInvite, getSupabaseAdmin, findSupabaseUserByEmail } from "../lib/homeowner-account.js";



export const getStaff = async (req, res) => {
  const session = req.user;

  const staff = await prisma.user.findMany({
    where: {
      companyId: session.companyId,
      role: "STAFF",
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      createdAt: true,
      avatar: true,
      salesPermissions: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return res.json({ staff, permissionCatalogue: SALES_PERMISSIONS });
};

export const createStaff = async (req, res) => {
  const session = req.user;

  const { name, password } = req.body;
  const email = String(req.body.email || "").trim().toLowerCase();

  if (!name || !email) {
    return res.status(400).json({ message: "Name and email are required" });
  }
  if (password && password.length < 8) {
    return res.status(400).json({ message: "Password must be at least 8 characters" });
  }

  const phone = toE164(req.body.phone);
  if (phone === undefined) return res.status(400).json({ message: PHONE_ERROR });

  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    return res
      .status(400)
      .json({ message: "An account with this email already exists" });
  }

  let newStaff;
  try {
    newStaff = await createHomeownerAccount({
      name,
      email,
      phone,
      companyId: session.companyId,
      password: password || null,
      role: "STAFF",
    });
  } catch (err) {
    if (err instanceof PlanLimitError) return res.status(403).json(planLimitResponse(err));
    if (err.status === 400) return res.status(400).json({ message: err.message });
    throw err;
  }

  // No password typed: the staff member chooses their own from the invite.
  if (!password) {
    const invited = await sendAccountInvite({
      email,
      name,
      companyId: session.companyId,
      roleLabel: "a staff member",
    }).catch(() => false);
    if (!invited) {
      return res.status(201).json({
        ...newStaff,
        notice: "Staff member added, but the invite email did not send. They can use \"Forgot password\" on the sign-in page.",
      });
    }
  }

  return res.status(201).json(newStaff);
};

export const updateStaff = async (req, res) => {
  const session = req.user;

  const { staffId, name, password, salesPermissions } = req.body;
  // Emails are stored lowercase; a mixed-case edit would dodge the duplicate check.
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : req.body.email;

  if (!staffId || !name || !email) {
    return res
      .status(400)
      .json({ message: "Staff ID, name, and email are required" });
  }

  const phone = toE164(req.body.phone);
  if (req.body.phone !== undefined && phone === undefined) return res.status(400).json({ message: PHONE_ERROR });

  const staff = await prisma.user.findFirst({
    where: { id: staffId, companyId: session.companyId, role: "STAFF" },
  });

  if (!staff) {
    return res.status(404).json({ message: "Staff member not found" });
  }

  if (email !== staff.email) {
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "An account with this email already exists" });
    }
  }

  const supabaseAdmin = getSupabaseAdmin();
  const supabaseUser = await findSupabaseUserByEmail(supabaseAdmin, staff.email);

  if (!supabaseUser) {
    return res
      .status(404)
      .json({ message: "Supabase user not found for this staff email" });
  }

  const updateData = {
    email,
    user_metadata: { name },
    email_confirm: true,
  };

  if (password) {
    if (password.length < 8) {
      return res
        .status(400)
        .json({ message: "Password must be at least 8 characters" });
    }
    updateData.password = password;
  }

  const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(
    supabaseUser.id,
    updateData,
  );

  if (authError) {
    console.error("Supabase auth update error:", authError);
    return res.status(400).json({
      message: authError.message || "Failed to update authentication account",
    });
  }

  const dbUpdateData = {
    name,
    email,
  };

  if (password) {
    dbUpdateData.password = await bcrypt.hash(password, 10);
  }

  if (req.body.phone !== undefined) dbUpdateData.phone = phone;

  if (salesPermissions !== undefined) {
    dbUpdateData.salesPermissions = normalizeSalesPermissions(salesPermissions);
  }

  const updatedStaff = await prisma.user.update({
    where: { id: staffId },
    data: dbUpdateData,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      createdAt: true,
      avatar: true,
      salesPermissions: true,
    },
  });

  return res.json(updatedStaff);
};

export const deleteStaff = async (req, res) => {
  const session = req.user;

  const staffId = req.body.staffId;
  if (!staffId) {
    return res.status(400).json({ message: "Staff ID is required" });
  }

  // Verify the staff belongs to the admin's company
  const staff = await prisma.user.findFirst({
    where: { id: staffId, companyId: session.companyId, role: "STAFF" },
  });

  if (!staff) {
    return res.status(404).json({ message: "Staff member not found" });
  }

  // 1. Delete from Supabase Auth
  const supabaseAdmin = getSupabaseAdmin();
  const supabaseUser = await findSupabaseUserByEmail(supabaseAdmin, staff.email);

  if (supabaseUser) {
    await supabaseAdmin.auth.admin.deleteUser(supabaseUser.id);
  }

  // 2. Delete from Prisma DB
  await prisma.user.delete({ where: { id: staffId } });

  return res.json({ success: true });
};
