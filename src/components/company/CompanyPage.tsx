"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Building2,
  Mail,
  Phone,
  MapPin,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Upload,
  Info,
} from "lucide-react";
import { motion } from "framer-motion";
import { fetchKey, invalidate, QUERY_KEYS } from "@/lib/use-query";
import { api, errorMessage } from "@/lib/api";
import { tourDone } from "@/lib/onboarding";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { SignInEmailField } from "@/components/auth/SignInEmailField";

// Types
interface CompanyData {
  name: string;
  logo: string;
  email: string;
  phone: string;
  address: string;
  warrantyPolicy: string;
}

// Animation variants
const fadeInUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1, delayChildren: 0.1 },
  },
};

const cardVariants = {
  hidden: { opacity: 0, scale: 0.95 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { type: "spring" as const, damping: 20 },
  },
  hover: { y: -4, transition: { duration: 0.2 } },
};

const buttonVariants = {
  tap: { scale: 0.97 },
  hover: { scale: 1.02, transition: { duration: 0.2 } },
};

export default function CompanyPage({ workspace }: { workspace: "warranty" | "sales" }) {
  const { user, updateProfile, refreshUser } = useAuth();
  // Staff can view the company profile; only the admin can change it (enforced on the server too).
  const readOnly = user?.role !== "admin";

  const [company, setCompany] = useState<CompanyData & { id?: string }>({
    name: "",
    logo: "",
    email: "",
    phone: "",
    address: "",
    warrantyPolicy: "",
  });

  // What the server last confirmed; the form differs from it only by unsaved edits.
  const [saved, setSaved] = useState<(CompanyData & { id?: string }) | null>(null);
  const [savingInfo, setSavingInfo] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
  }>({});

  useEffect(() => {
    let cancelled = false;
    fetchKey<Record<string, string>>(QUERY_KEYS.company)
      .then((data) => {
        if (cancelled || !data) return;
        const loaded = {
          id: data.id,
          name: data.name || "",
          logo: data.logo || "",
          email: data.email || "",
          phone: data.phone || "",
          address: data.address || "",
          warrantyPolicy: data.warrantyPolicy || "",
        };
        setCompany(loaded);
        setSaved(loaded);
      })
      .catch((error) => console.error("Failed to fetch company:", error));
    return () => {
      cancelled = true;
    };
  }, []);

  // Show toast notification
  const showToast = (type: "success" | "error", text: string) => {
    toast[type](text);
  };

  // Validate company info
  const validateCompanyInfo = (): boolean => {
    const newErrors: { name?: string; email?: string; phone?: string } = {};
    if (!company.name.trim()) newErrors.name = "Company name is required";
    if (!company.email.trim()) newErrors.email = "Email is required";
    else if (!/^\S+@\S+\.\S+$/.test(company.email))
      newErrors.email = "Invalid email format";
    if (!company.phone.trim()) newErrors.phone = "Phone number is required";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Save company information
  const handleSaveInfo = async () => {
    if (!validateCompanyInfo()) return false;
    setSavingInfo(true);
    try {
      await api.put("/api/company", {
        id: company.id,
        name: company.name,
        email: company.email,
        phone: company.phone,
        address: company.address,
      });
      if (user?.role === "admin") {
        updateProfile({ name: company.name, companyName: company.name });
      } else {
        updateProfile({ companyName: company.name });
      }
      invalidate(QUERY_KEYS.company);
      setSaved((s) => s && { ...s, name: company.name, email: company.email, phone: company.phone, address: company.address });
      showToast("success", "Company information saved successfully");
      tourDone("company-info");
      return true;
    } catch (error) {
      showToast("error", errorMessage(error));
      return false;
    } finally {
      setSavingInfo(false);
    }
  };

  // Save warranty policy
  const handleSavePolicy = async () => {
    setSavingPolicy(true);
    try {
      await api.put("/api/company", { id: company.id, warrantyPolicy: company.warrantyPolicy });
      invalidate(QUERY_KEYS.company);
      setSaved((s) => s && { ...s, warrantyPolicy: company.warrantyPolicy });
      showToast("success", "Warranty policy saved successfully");
      return true;
    } catch (error) {
      showToast("error", errorMessage(error));
      return false;
    } finally {
      setSavingPolicy(false);
    }
  };

  const infoDirty =
    !!saved && (["name", "email", "phone", "address"] as const).some((k) => company[k] !== saved[k]);
  const policyDirty = !!saved && company.warrantyPolicy !== saved.warrantyPolicy;
  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: infoDirty || policyDirty,
    itemName:
      infoDirty && policyDirty ? "your company details and warranty policy" : infoDirty ? "your company details" : "your warranty policy",
    onSave: async () => (infoDirty ? await handleSaveInfo() : true) && (policyDirty ? await handleSavePolicy() : true),
  });

  // Handle logo upload
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      showToast("error", "Logo file size must be less than 5MB");
      return;
    }

    setUploadingLogo(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const data = await api.post<{ url: string }>("/api/company/logo", formData);
      setCompany((c) => ({ ...c, logo: data.url }));
      invalidate(QUERY_KEYS.company);
      // The sidebar, header and browser tab read the logo from the signed-in user.
      await refreshUser();
      showToast("success", "Logo uploaded successfully");
      tourDone("company-logo");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setUploadingLogo(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout workspace={workspace}>
        {unsavedDialog}
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="space-y-[22px] p-4 sm:p-6 md:p-8 max-w-6xl mx-auto"
        >
          {/* Header */}
          <motion.div variants={fadeInUp}>
            <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
              Company Settings
            </h1>
            <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
              {workspace === "sales" ? "Manage your logo and contact details" : "Manage your profile, contact details, and warranty policy"}
            </p>
          </motion.div>

          {readOnly && (
            <p role="status" className="rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13px] text-[#005f84] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
              View only. Your company admin can change these details.
            </p>
          )}

          {/* A disabled fieldset turns off every field and button inside it for staff. */}
          <fieldset disabled={readOnly} className="grid md:grid-cols-2 items-start gap-[22px] min-w-0">
            {/* Company Information Card */}
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="overflow-hidden gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-0 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Building2 className="h-[18px] w-[18px]" />
                  </span>
                  <div>
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Company Information</CardTitle>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">Shown to homeowners and trades.</p>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5 px-5 pt-4 pb-5 md:px-[22px] md:pb-[22px]">
                  <div className="flex items-center gap-4">
                    <motion.div
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      className="relative group cursor-pointer"
                      data-tour="company-logo"
                      onClick={() => !readOnly && document.getElementById("logo-upload")?.click()}
                    >
                      <Avatar className={`h-24 w-24 rounded-[24px] border-[1.5px] border-dashed border-[#00729e]/35 bg-[#f7fbfd] p-3.5 transition-all dark:bg-white/5 ${uploadingLogo ? "opacity-50" : ""}`}>
                        <AvatarImage src={company.logo} className="rounded-none object-contain" />
                        <AvatarFallback className="rounded-none bg-transparent text-[#00729e] dark:text-[#90e0ef]">
                          <Building2 className="h-8 w-8" />
                        </AvatarFallback>
                      </Avatar>
                      <div className={`absolute inset-0 flex items-center justify-center bg-black/50 rounded-[24px] opacity-0 transition-opacity ${readOnly ? "hidden" : "group-hover:opacity-100"}`}>
                        {uploadingLogo ? (
                          <Loader2 className="h-6 w-6 text-white animate-spin" />
                        ) : (
                          <Upload className="h-6 w-6 text-white" />
                        )}
                      </div>
                    </motion.div>
                    <input
                      id="logo-upload"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleAvatarUpload}
                      disabled={uploadingLogo}
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-foreground">Company logo</p>
                      <p className="mt-0.5 mb-2 text-[12px] text-[#7890a3]">PNG or JPG, square works best.</p>
                      {!readOnly && (
                        <label
                          htmlFor="logo-upload"
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#dbe8ef] bg-card px-3 py-[5px] text-[12px] font-semibold text-[#00729e] hover:bg-[#f7fbfd] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5"
                        >
                          {uploadingLogo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          {uploadingLogo ? "Uploading..." : "Click to upload logo"}
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Form Fields */}
                  <div className="space-y-4">
                    <div>
                      <Label className="text-[12px] font-semibold text-[#7890a3]">
                        Company Name *
                      </Label>
                      <Input
                        value={company.name}
                        onChange={(e) => {
                          setCompany({ ...company, name: e.target.value });
                          if (errors.name)
                            setErrors({ ...errors, name: undefined });
                        }}
                        className={`mt-1.5 h-11 rounded-xl border-[#dbe8ef] bg-card dark:border-white/10 ${
                          errors.name
                            ? "border-red-500 focus-visible:ring-red-500"
                            : ""
                        }`}
                      />
                      {errors.name && (
                        <motion.p
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="text-xs text-red-500 mt-1"
                        >
                          {errors.name}
                        </motion.p>
                      )}
                    </div>

                    <SignInEmailField onNotify={showToast} />

                    <div>
                      <Label className="text-[12px] font-semibold text-[#7890a3]">
                        Company Contact Email *
                      </Label>
                      <div className="relative mt-1.5">
                        <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-[#7890a3]" />
                        <Input
                          type="email"
                          className="h-11 rounded-xl border-[#dbe8ef] bg-card dark:border-white/10 pl-9"
                          value={company.email}
                          onChange={(e) =>
                            setCompany({ ...company, email: e.target.value })
                          }
                          placeholder="contact@company.com"
                        />
                      </div>
                      <p className="text-[11.5px] text-[#7890a3] mt-1.5">
                        The address homeowners and the platform use to reach the business.
                        Separate from your sign-in email above.
                      </p>
                      {errors.email && (
                        <motion.p
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="text-xs text-red-500 mt-1"
                        >
                          {errors.email}
                        </motion.p>
                      )}
                    </div>

                    <div>
                      <Label className="text-[12px] font-semibold text-[#7890a3]">Phone *</Label>
                      <div className="relative mt-1.5">
                        <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-[#7890a3]" />
                        <Input
                          className="h-11 rounded-xl border-[#dbe8ef] bg-card dark:border-white/10 pl-9"
                          data-tour="company-phone"
                          aria-label="Phone"
                          value={company.phone}
                          onChange={(e) => {
                            const sanitized = e.target.value.replace(/[^0-9+\-()\s]/g, "");
                            setCompany({ ...company, phone: sanitized });
                            if (errors.phone)
                              setErrors({ ...errors, phone: undefined });
                          }}
                        />
                      </div>
                      {errors.phone && (
                        <motion.p
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="text-xs text-red-500 mt-1"
                        >
                          {errors.phone}
                        </motion.p>
                      )}
                    </div>

                    <div>
                      <Label className="text-[12px] font-semibold text-[#7890a3]">Address</Label>
                      <div className="relative mt-1.5">
                        <MapPin className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Textarea
                          rows={2}
                          className="rounded-xl border-[#dbe8ef] bg-card pl-9 dark:border-white/10"
                          value={company.address}
                          onChange={(e) =>
                            setCompany({ ...company, address: e.target.value })
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <motion.div
                    variants={buttonVariants}
                    whileTap="tap"
                    whileHover="hover"
                  >
                    <Button
                      data-tour="company-save"
                      onClick={handleSaveInfo}
                      disabled={savingInfo}
                      className="h-11 w-full gap-2 rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                    >
                      {savingInfo ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      {savingInfo ? "Saving..." : "Save Changes"}
                    </Button>
                  </motion.div>
                </CardContent>
              </Card>
            </motion.div>

            {/* Warranty Policy Card */}
            {workspace === "warranty" && <motion.div variants={cardVariants} whileHover="hover">
              <Card className="overflow-hidden gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-0 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="h-[18px] w-[18px]" />
                  </span>
                  <div>
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Warranty Policy</CardTitle>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">The Warranty Agent answers from this text.</p>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5 px-5 pt-4 pb-5 md:px-[22px] md:pb-[22px]">
                  <div>
                    <Label className="text-[12px] font-semibold text-[#7890a3]">
                      Policy Text (used by agent)
                    </Label>
                    <Textarea
                      rows={12}
                      value={company.warrantyPolicy}
                      onChange={(e) =>
                        setCompany({
                          ...company,
                          warrantyPolicy: e.target.value,
                        })
                      }
                      className="mt-1.5 min-h-[260px] rounded-xl border-[#dbe8ef] bg-card text-sm leading-relaxed dark:border-white/10"
                      placeholder="Enter your warranty policy details..."
                    />
                  </div>
                  <div className="flex items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13px] text-[#005f84] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Info className="mt-px h-[18px] w-[18px] shrink-0" />
                    <div>
                    <p className="font-bold">How this is used</p>
                    <p className="mt-0.5">
                      The AI agent will reference this warranty policy when
                      answering homeowner questions about coverage, claims, and
                      limitations.
                    </p>
                    </div>
                  </div>

                  <motion.div
                    variants={buttonVariants}
                    whileTap="tap"
                    whileHover="hover"
                  >
                    <Button
                      onClick={handleSavePolicy}
                      disabled={savingPolicy}
                      className="h-11 w-full gap-2 rounded-xl border-[#dbe8ef] font-semibold text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5"
                      variant="outline"
                    >
                      {savingPolicy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      {savingPolicy ? "Saving..." : "Save Policy"}
                    </Button>
                  </motion.div>
                </CardContent>
              </Card>
            </motion.div>}
          </fieldset>

          {/* Help Card */}
          <motion.div
            variants={fadeInUp}
            initial="hidden"
            animate="visible"
            transition={{ delay: 0.2 }}
          >
            <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
              <CardHeader className="flex flex-row items-center gap-3 space-y-0 px-5 pt-5 pb-0 md:px-[22px] md:pt-[22px]">
                <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-500/15 dark:text-violet-300">
                  <AlertCircle className="h-[18px] w-[18px]" />
                </span>
                <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Information about Aiforhomebuilder</CardTitle>
              </CardHeader>
              <CardContent className="px-5 pt-3.5 pb-5 md:px-[22px] md:pb-[22px]">
                <p className="text-sm text-[#3d5468] dark:text-muted-foreground">
                  Aiforhomebuilder is a platform that provides AI-powered solutions for home builders. Our platform helps home builders to automate their warranty management process and provides a seamless experience for homeowners.
                </p>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
