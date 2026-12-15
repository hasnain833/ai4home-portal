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

export default function CompanyPage() {
  const { user, updateProfile } = useAuth();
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
      setCompany({ ...company, logo: data.url });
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
      <PortalLayout>
        {unsavedDialog}
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="space-y-6 p-4 sm:p-6 md:p-8 max-w-6xl mx-auto"
        >
          {/* Header */}
          <motion.div variants={fadeInUp}>
            <h1 className="text-2xl md:text-3xl lg:text-4xl font-bold flex items-center gap-3">
              <Building2 className="h-8 w-8 text-[#0F3B3D] dark:text-[#b48c3c]" />
              <span className="bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent dark:from-[#b48c3c] dark:to-[#d4af6c]">
                Company Settings
              </span>
            </h1>
            <p className="text-muted-foreground text-sm md:text-base mt-1">
              Manage your profile, contact details, and warranty policy
            </p>
          </motion.div>

          {readOnly && (
            <p role="status" className="rounded-lg border bg-muted px-4 py-3 text-sm text-muted-foreground">
              View only. Your company admin can change these details and the warranty policy.
            </p>
          )}

          {/* A disabled fieldset turns off every field and button inside it for staff. */}
          <fieldset disabled={readOnly} className="grid md:grid-cols-2 gap-6 min-w-0">
            {/* Company Information Card */}
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="shadow-sm hover:shadow-md transition-shadow duration-300 overflow-hidden">
                <CardHeader className="border-b border-border/50">
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="h-5 w-5 text-primary" />
                    Company Information
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5 pt-6">
                  <div className="flex flex-col items-center gap-3 mb-2">
                    <motion.div
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      className="relative group cursor-pointer"
                      data-tour="company-logo"
                      onClick={() => !readOnly && document.getElementById("logo-upload")?.click()}
                    >
                      <Avatar className={`h-24 w-24 ring-2 ring-primary/20 transition-all group-hover:ring-primary/40 ${uploadingLogo ? "opacity-50" : ""}`}>
                        <AvatarImage src={company.logo} />
                        <AvatarFallback className="bg-linear-to-br from-primary/20 to-primary/5 text-primary text-2xl font-bold">
                          {company.name.charAt(0) || "C"}
                        </AvatarFallback>
                      </Avatar>
                      <div className={`absolute inset-0 flex items-center justify-center bg-black/50 rounded-full opacity-0 transition-opacity ${readOnly ? "hidden" : "group-hover:opacity-100"}`}>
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
                    <p className="text-xs text-muted-foreground">
                      {readOnly ? "Company logo" : uploadingLogo ? "Uploading..." : "Click to upload logo"}
                    </p>
                  </div>

                  {/* Form Fields */}
                  <div className="space-y-4">
                    <div>
                      <Label className="text-sm font-semibold">
                        Company Name *
                      </Label>
                      <Input
                        value={company.name}
                        onChange={(e) => {
                          setCompany({ ...company, name: e.target.value });
                          if (errors.name)
                            setErrors({ ...errors, name: undefined });
                        }}
                        className={
                          errors.name
                            ? "border-red-500 focus-visible:ring-red-500"
                            : ""
                        }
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
                      <Label className="text-sm font-semibold">
                        Company Contact Email *
                      </Label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          type="email"
                          className="pl-9"
                          value={company.email}
                          onChange={(e) =>
                            setCompany({ ...company, email: e.target.value })
                          }
                          placeholder="contact@company.com"
                        />
                      </div>
                      <p className="text-xs text-muted-foreground mt-1.5">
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
                      <Label className="text-sm font-semibold">Phone *</Label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          className="pl-9"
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
                      <Label className="text-sm font-semibold">Address</Label>
                      <div className="relative">
                        <MapPin className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                        <Textarea
                          rows={2}
                          className="pl-9"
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
                      className="w-full gap-2"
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
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="shadow-sm hover:shadow-md transition-shadow duration-300 overflow-hidden">
                <CardHeader className="border-b border-border/50">
                  <CardTitle className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-primary" />
                    Warranty Policy
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5 pt-6">
                  <div>
                    <Label className="text-sm font-semibold">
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
                      className="mt-2 font-mono text-sm"
                      placeholder="Enter your warranty policy details..."
                    />
                  </div>
                  <div className="bg-muted/30 rounded-lg p-3 text-xs text-muted-foreground">
                    <p className="font-medium mb-1">ℹ️ How this is used</p>
                    <p>
                      The AI agent will reference this warranty policy when
                      answering homeowner questions about coverage, claims, and
                      limitations.
                    </p>
                  </div>

                  <motion.div
                    variants={buttonVariants}
                    whileTap="tap"
                    whileHover="hover"
                  >
                    <Button
                      onClick={handleSavePolicy}
                      disabled={savingPolicy}
                      className="w-full gap-2"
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
            </motion.div>
          </fieldset>

          {/* Help Card */}
          <motion.div
            variants={fadeInUp}
            initial="hidden"
            animate="visible"
            transition={{ delay: 0.2 }}
          >
            <Card className="border-l-4 border-l-secondary bg-linear-to-r from-secondary/5 to-transparent dark:from-secondary/10">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-secondary" />
                  Information about Aiforhomebuilder
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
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
