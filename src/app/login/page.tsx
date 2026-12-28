"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import Image from "next/image";
import loginHome from "@/assets/images/login-home.jpg";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  CheckCircle,
  AlertCircle,
  Home,
  ArrowRight,
  Building,
  Phone
} from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { BrandLogo } from "@/components/BrandLogo";
import { api, errorMessage } from "@/lib/api";
import { PageLoader } from "@/components/ui/page-loader";

const getPasswordStrength = (password: string) => {
  let score = 0;
  if (password.length >= 8) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^a-zA-Z\d]/.test(password)) score++;
  const levels = ["", "Weak", "Fair", "Good", "Strong"];
  return { score, label: levels[score] || "Very Weak" };
};

function AuthContainer() {
  const { login, verifySuperadminCode, refreshUser } = useAuth();
  const router = useRouter();
  const verifying = useRef(false);
  const reduceMotion = useReducedMotion();
  const searchParams = useSearchParams();

  // Mode: login, signup, verify, forgot, code (Super Admin's emailed sign-in code)
  const [mode, setMode] = useState<"login" | "signup" | "verify" | "forgot" | "code">("login");
  const [mfaChallenge, setMfaChallenge] = useState("");
  const [mfaCode, setMfaCode] = useState("");

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState("");

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);

  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem("remembered_email");
      if (savedEmail) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only value, read after mount
        setLoginEmail(savedEmail);
        setRememberMe(true);
      }
    } catch {
      // ignore
    }
  }, []);

  // Signup states
  // Signup states
  const [companyName, setCompanyName] = useState("");
  const [companyEmail, setCompanyEmail] = useState("");
  const [companyPhone, setCompanyPhone] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState({ score: 0, label: "" });

  // Shared UX states
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const initialMode = searchParams.get("mode");
    if (initialMode === "signup") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only value, read after mount
      setMode("signup");
    } else {
      setMode("login");
    }

    if (searchParams.get("signup") === "success") {
      setSuccess("Account created successfully! Please sign in.");
    } else if (searchParams.get("reset") === "success") {
      setSuccess("Password reset successfully! You can now sign in with your new password.");
    }

    // Landing back here from a confirmation link in an email-change message.
    const emailChange = searchParams.get("emailChange");
    if (emailChange === "success") {
      const confirmed = searchParams.get("email") || "";
      setSuccess(
        confirmed
          ? `Email confirmed. Sign in with ${confirmed} from now on.`
          : "Email confirmed. Sign in with your new address from now on.",
      );
      if (confirmed) setLoginEmail(confirmed);
    } else if (emailChange === "expired") {
      setError("That confirmation link has expired. Request the email change again.");
    } else if (emailChange === "taken") {
      setError("That email address has since been claimed by another account.");
    } else if (emailChange === "invalid") {
      setError("That confirmation link is not valid. It may have already been used.");
    } else if (emailChange === "failed") {
      setError("We could not complete the email change. Your current address still works.");
    }
  }, [searchParams]);


  // The signup verification email links here with a one-time token: trading it
  // for a session confirms the email, signs the builder in and opens the dashboard.
  useEffect(() => {
    const tokenHash = searchParams.get("token_hash");
    if (!tokenHash || searchParams.get("type") !== "signup" || verifying.current) return;
    verifying.current = true;
    void (async () => {
      const { error: verifyError } = await createClient().auth.verifyOtp({ token_hash: tokenHash, type: "email" });
      window.history.replaceState(null, "", "/login");
      if (verifyError) {
        setError("This verification link has expired or was already used. Sign in below.");
        return;
      }
      setSuccess("Email verified. Opening your dashboard…");
      await refreshUser();
      router.replace("/");
    })();
  }, [searchParams, refreshUser, router]);

  const updatePassword = (pwd: string) => {
    setSignupPassword(pwd);
    setPasswordStrength(getPasswordStrength(pwd));
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!loginEmail.trim() || !/^[^\s@]+@([^\s@.,]+\.)+[^\s@.,]{2,}$/.test(loginEmail)) {
      setError("Please enter a valid email address");
      return;
    }
    if (!loginPassword) {
      setError("Password is required");
      return;
    }

    if (rememberMe) {
      localStorage.setItem("remembered_email", loginEmail);
    } else {
      localStorage.removeItem("remembered_email");
    }

    const redirectPath = searchParams.get("redirect") || undefined;

    setIsLoading(true);
    try {
      const result = await login(loginEmail, loginPassword, redirectPath);
      if (result?.mfaChallenge) {
        setMfaChallenge(result.mfaChallenge);
        setMfaCode("");
        setLoginPassword("");
        setMode("code");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Login failed. Please check your credentials.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfaCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    setIsLoading(true);
    try {
      await verifySuperadminCode(mfaChallenge, mfaCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code is incorrect or has expired.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!forgotEmail.trim() || !/^[^\s@]+@([^\s@.,]+\.)+[^\s@.,]{2,}$/.test(forgotEmail)) {
      setError("Please enter a valid email address");
      return;
    }

    setIsLoading(true);
    try {
      await api.post("/api/auth/forgot-password", { email: forgotEmail });
      setSuccess("If that email has an account, a recovery link is on its way.");
      setForgotEmail("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!companyName.trim()) { setError("Company name is required"); return; }
    if (!/^[^\s@]+@([^\s@.,]+\.)+[^\s@.,]{2,}$/.test(companyEmail)) { setError("Please enter a valid company email address"); return; }
    if (signupPassword.length < 8) { setError("Password must be at least 8 characters"); return; }
    if (signupPassword !== confirmPassword) { setError("Passwords do not match"); return; }
    if (!agreeTerms) { setError("You must agree to the Terms of Service"); return; }

    setIsLoading(true);
    try {
      await api.post("/api/auth/signup", {
        companyName,
        companyEmail,
        password: signupPassword,
        companyPhone,
        companyAddress,
      });
      setSuccess("Account created! We've sent a verification link to your email. Please check your inbox (and spam folder) to activate your account.");

      // Optionally switch to login mode so they can login after clicking the link
      setTimeout(() => setMode("login"), 5000);

    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative isolate flex h-dvh flex-col overflow-hidden bg-[#050f1b] px-5 py-5 text-white sm:px-10 sm:py-7">
      {/* Background photo with a slow drift */}
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 -z-20"
        initial={{ scale: 1.04 }}
        animate={reduceMotion ? { scale: 1.04 } : { scale: 1.1, x: "-1%", y: "-1%" }}
        transition={reduceMotion ? { duration: 0 } : { duration: 28, ease: "easeInOut", repeat: Infinity, repeatType: "reverse" }}
      >
        <Image
          src={loginHome}
          placeholder="blur"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover"
          style={{ objectPosition: "center 62%" }}
        />
      </motion.div>
      {/* Brand overlay, like the aiforhomebuilders.com hero: navy tint and cyan glow top-right */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(60% 80% at 85% 20%, rgba(0,180,216,.22), rgba(0,180,216,0) 70%), radial-gradient(50% 60% at 10% 90%, rgba(0,114,158,.22), rgba(0,114,158,0) 70%), linear-gradient(180deg, rgba(8,26,44,.86) 0%, rgba(16,46,74,.82) 35%, rgba(16,46,74,.82) 70%, rgba(8,26,44,.92) 100%)",
        }}
      />

      {/* Branding */}
      <header className="flex shrink-0 items-center gap-3 [text-shadow:0_1px_12px_rgba(0,0,0,.45)]">
        <BrandLogo onDark alt="AI4HB — AI For Home Builders" className="h-12 w-auto shrink-0 object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,.35)] sm:h-14 [@media(max-height:820px)]:sm:h-11" />
        <span className="font-serif text-xl font-bold tracking-tight sm:text-[22px]">Aiforhomebuilder</span>
      </header>

      {/* Glass sign-in card */}
      <main className="flex min-h-0 flex-1 items-center justify-center py-4">
        <motion.div
          layout
          initial={reduceMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.15, ease: [0.23, 1, 0.32, 1] }}
          className={`max-h-full w-full overflow-y-auto rounded-[30px] border border-[#90e0ef]/30 bg-[#102e4a]/30 px-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,.7)] backdrop-blur-[7px] backdrop-saturate-125 [scrollbar-width:none] [text-shadow:0_1px_12px_rgba(0,0,0,.55)] sm:px-[38px] [&::-webkit-scrollbar]:hidden ${mode === "signup" ? "max-w-[640px] py-7 [@media(max-height:820px)]:py-5" : "max-w-[440px] py-8 sm:pt-10 sm:pb-8"}`}
          style={{
            background: "linear-gradient(160deg, rgba(255,255,255,.20) 0%, rgba(255,255,255,.07) 45%, rgba(5,15,27,.18) 100%)",
            boxShadow: "inset 0 1px 0 rgba(255,255,255,.45), inset 0 -1px 0 rgba(255,255,255,.08), 0 40px 90px -30px rgba(0,0,0,.7)",
          }}
        >
          <div>
            <h3 className={`font-serif leading-[1.05] font-bold tracking-tight ${mode === "signup" ? "text-3xl sm:text-[38px] [@media(max-height:820px)]:sm:text-[32px]" : "text-4xl sm:text-[44px]"}`}>
              {mode === "login" && "Welcome back"}
              {mode === "signup" && "Create Account"}
              {mode === "verify" && "Verify Your Email"}
              {mode === "forgot" && "Forgot Password"}
              {mode === "code" && "Enter Your Code"}
            </h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-white/90">
              {mode === "login" && "Enter your credentials to access your account"}
              {mode === "signup" && "Register your company profile to access the admin portal"}
              {mode === "verify" && `Enter the 6-digit validation code dispatched to ${companyEmail}`}
              {mode === "forgot" && "Enter your email address to receive a secure password reset link"}
              {mode === "code" && `We emailed a 6-digit sign-in code to ${loginEmail}. It works for 10 minutes.`}
            </p>
          </div>

          {error && (
            <div role="alert" className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-300/50 bg-red-900/55 p-3 text-sm font-medium text-white backdrop-blur-md [text-shadow:none] animate-in fade-in duration-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          {success && (
            <div role="status" className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-300/50 bg-emerald-900/55 p-3 text-sm font-medium text-white backdrop-blur-md [text-shadow:none] animate-in fade-in duration-200">
              <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {success}
            </div>
          )}

          <div className="mt-6 [@media(max-height:820px)]:mt-4">
            <AnimatePresence mode="wait">
              {mode === "login" && (
                <motion.form
                  key="login-form"
                  initial={{ opacity: 0, x: -15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 15 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleLogin}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="email" className={labelClass}>Email Address</Label>
                    <div className="group relative">
                      <Mail className={iconClass} />
                      <Input
                        id="email"
                        type="email"
                        placeholder="you@example.com"
                        className={`${inputClass} pr-4`}
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="password" className={labelClass}>Password</Label>
                    <div className="group relative">
                      <Lock className={iconClass} />
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        placeholder="••••••••"
                        className={`${inputClass} pr-12`}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className={eyeClass}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        id="remember"
                        checked={rememberMe}
                        onCheckedChange={(checked) => setRememberMe(checked === true)}
                        className={checkboxClass}
                      />
                      <Label htmlFor="remember" className="cursor-pointer text-sm font-medium text-white">
                        Remember email
                      </Label>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMode("forgot");
                        setError("");
                        setSuccess("");
                      }}
                      className={linkClass}
                    >
                      Forgot password?
                    </button>
                  </div>

                  <Button type="submit" className={buttonClass} disabled={isLoading}>
                    {isLoading ? (
                      <span className="flex items-center justify-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#050f1b] border-t-transparent" />
                        Logging in...
                      </span>
                    ) : (
                      "Sign In"
                    )}
                  </Button>
                </motion.form>
              )}

              {mode === "signup" && (
                <motion.form
                  key="signup-form"
                  initial={{ opacity: 0, x: 15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -15 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleSignup}
                  className="space-y-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="companyName" className={labelClass}>Company Name *</Label>
                    <div className="group relative">
                      <Building className={iconClass} />
                      <Input
                        id="companyName"
                        type="text"
                        placeholder="Acme Construction"
                        className={`${inputClass} pr-4`}
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="companyEmail" className={labelClass}>Company Email *</Label>
                      <div className="group relative">
                        <Mail className={iconClass} />
                        <Input
                          id="companyEmail"
                          type="email"
                          placeholder="info@acme.com"
                          className={`${inputClass} pr-4`}
                          value={companyEmail}
                          onChange={(e) => setCompanyEmail(e.target.value)}
                          disabled={isLoading}
                          required
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="companyPhone" className={labelClass}>Company Phone</Label>
                      <div className="group relative">
                        <Phone className={iconClass} />
                        <Input
                          id="companyPhone"
                          type="text"
                          placeholder="(555) 123-4567"
                          className={`${inputClass} pr-4`}
                          value={companyPhone}
                          onChange={(e) => {
                            const sanitized = e.target.value.replace(/[^0-9+\-()\s]/g, "");
                            setCompanyPhone(sanitized);
                          }}
                          disabled={isLoading}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="companyAddress" className={labelClass}>Company Address</Label>
                    <div className="group relative">
                      <Home className={iconClass} />
                      <Input
                        id="companyAddress"
                        type="text"
                        placeholder="123 Main St, City, State"
                        className={`${inputClass} pr-4`}
                        value={companyAddress}
                        onChange={(e) => setCompanyAddress(e.target.value)}
                        disabled={isLoading}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-password" className={labelClass}>Password *</Label>
                    <div className="group relative">
                      <Lock className={iconClass} />
                      <Input
                        id="signup-password"
                        type={showPassword ? "text" : "password"}
                        placeholder="At least 8 characters"
                        className={`${inputClass} pr-12`}
                        value={signupPassword}
                        onChange={(e) => updatePassword(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className={eyeClass}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {signupPassword && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/20">
                          <div
                            className={`h-full transition-all duration-500 ${passwordStrength.label === "Strong" ? "w-full bg-emerald-400" :
                              passwordStrength.label === "Good" ? "w-3/4 bg-sky-400" :
                                passwordStrength.label === "Fair" ? "w-1/2 bg-amber-400" : "w-1/4 bg-red-400"
                              }`}
                          />
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-white/85">{passwordStrength.label || "Very Weak"}</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="confirm-password" className={labelClass}>Confirm Password *</Label>
                    <div className="group relative">
                      <Lock className={iconClass} />
                      <Input
                        id="confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        placeholder="Confirm your password"
                        className={`${inputClass} pr-12`}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className={eyeClass}
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  </div>

                  <div className="flex items-start gap-2.5 pt-1">
                    <Checkbox
                      id="terms"
                      checked={agreeTerms}
                      onCheckedChange={(c) => setAgreeTerms(c === true)}
                      className={`${checkboxClass} mt-0.5`}
                    />
                    <Label htmlFor="terms" className="cursor-pointer text-sm leading-normal font-medium text-white">
                      <span>
                        I consent to the{" "}
                        <Link href="/terms" className={linkClass}>Terms</Link>
                        {" "}and{" "}
                        <Link href="/privacy" className={linkClass}>Privacy Policy</Link>
                      </span>
                    </Label>
                  </div>

                  <Button type="submit" className={buttonClass} disabled={isLoading}>
                    {isLoading ? (
                      <span className="flex items-center justify-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#050f1b] border-t-transparent" />
                        Creating Account...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        Create Account <ArrowRight className="h-4 w-4" />
                      </span>
                    )}
                  </Button>
                </motion.form>
              )}

              {mode === "forgot" && (
                <motion.form
                  key="forgot-form"
                  initial={{ opacity: 0, x: 15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -15 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleForgotPassword}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="forgot-email" className={labelClass}>Email Address</Label>
                    <div className="group relative">
                      <Mail className={iconClass} />
                      <Input
                        id="forgot-email"
                        type="email"
                        placeholder="you@example.com"
                        className={`${inputClass} pr-4`}
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        disabled={isLoading}
                        required
                      />
                    </div>
                  </div>

                  <Button type="submit" className={buttonClass} disabled={isLoading}>
                    {isLoading ? (
                      <span className="flex items-center justify-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#050f1b] border-t-transparent" />
                        Sending link...
                      </span>
                    ) : (
                      "Send Reset Link"
                    )}
                  </Button>
                </motion.form>
              )}

              {mode === "code" && (
                <motion.form
                  key="code-form"
                  initial={{ opacity: 0, x: 15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -15 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleMfaCode}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="mfa-code" className={labelClass}>Sign-in Code</Label>
                    <Input
                      id="mfa-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      className={`${inputClass} px-4 tracking-widest`}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      disabled={isLoading}
                      required
                      autoFocus
                    />
                  </div>

                  <Button type="submit" className={buttonClass} disabled={isLoading}>
                    {isLoading ? "Checking..." : "Verify and Sign In"}
                  </Button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>

          <div className="mt-6 border-t border-white/25 pt-5 text-center text-sm text-white/90 [@media(max-height:820px)]:mt-4 [@media(max-height:820px)]:pt-3">
            {mode === "login" ? (
              <p>
                New company?{" "}
                <button
                  onClick={() => {
                    setMode("signup");
                    setError("");
                    setSuccess("");
                  }}
                  className={linkClass}
                >
                  Create account
                </button>
                <span className="mx-2.5 text-white/50">·</span>
                <Link href="/pricing" className={linkClass}>Plans &amp; pricing</Link>
              </p>
            ) : mode === "forgot" || mode === "code" ? (
              <button
                onClick={() => {
                  setMode("login");
                  setError("");
                  setSuccess("");
                }}
                className={linkClass}
              >
                Back to Sign In
              </button>
            ) : (
              <p>
                Already registered?{" "}
                <button
                  onClick={() => {
                    setMode("login");
                    setError("");
                    setSuccess("");
                  }}
                  className={linkClass}
                >
                  Sign In
                </button>
              </p>
            )}
          </div>
        </motion.div>
      </main>

      <footer className="shrink-0 text-center text-xs text-white/85 [text-shadow:0_1px_8px_rgba(0,0,0,.6)] sm:text-[13px]">
        © 2026 Aiforhomebuilder Technologies Inc.
      </footer>
    </div>
  );
}

// Shared styles for the glass sign-in card
const labelClass = "block text-sm font-semibold text-white";
const iconClass =
  "pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#90e0ef]/80 transition-colors group-focus-within:text-[#00b4d8]";
const inputClass =
  "h-12 [@media(max-height:820px)]:h-11 w-full rounded-xl border-[#90e0ef]/25 bg-[#050f1b]/55 pl-11 text-[15px] text-white [text-shadow:none] placeholder:text-white/55 hover:border-[#90e0ef]/50 focus-visible:border-[#00b4d8] focus-visible:bg-[#050f1b]/65 focus-visible:ring-4 focus-visible:ring-[#00b4d8]/25 md:text-[15px] dark:bg-[#050f1b]/55 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#18283a] [&:-webkit-autofill]:[-webkit-text-fill-color:#ffffff] [&:-webkit-autofill]:[caret-color:#ffffff] [&:-webkit-autofill]:[transition:background-color_9999s]";
const eyeClass =
  "absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white";
const checkboxClass =
  "size-[18px] border-white/70 bg-white/10 dark:bg-white/10 data-checked:border-[#00b4d8] data-checked:bg-[#00b4d8] data-checked:text-[#050f1b] dark:data-checked:bg-[#00b4d8]";
const linkClass =
  "inline-flex cursor-pointer items-center border-none bg-transparent p-0 text-sm font-semibold text-[#90e0ef] hover:text-white hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
const buttonClass =
  "mt-2 flex h-12 [@media(max-height:820px)]:h-11 w-full cursor-pointer items-center justify-center rounded-xl border-0 bg-[#00b4d8] text-[15px] font-bold text-[#050f1b] shadow-[0_10px_28px_-10px_rgba(0,180,216,.75)] transition-all duration-200 [text-shadow:none] hover:bg-[#2cc4e3] hover:shadow-[0_14px_34px_-10px_rgba(0,180,216,.9)] active:scale-[0.985] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-white/70";


export default function LoginPage() {
  return (
    <Suspense fallback={
      <PageLoader label="Loading" />
    }>
      <AuthContainer />
    </Suspense>
  );
}
