"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Mail, RotateCcw } from "lucide-react";
import { resendVerificationEmail, verifyEmail } from "@/lib/auth/api";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function VerifyPendingPage() {
  const params = useSearchParams();
  const email = params.get("email") ?? "";
  const { refetchUser } = useAuth();
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [code, setCode] = useState("");
  const [verifyStatus, setVerifyStatus] = useState<"idle" | "loading" | "error">("idle");

  const verify = async () => {
    if (!email || !/^\d{6}$/.test(code) || verifyStatus === "loading") return;
    setVerifyStatus("loading");
    try {
      await verifyEmail(email, code);
      await refetchUser();
      window.location.replace("/explore");
    } catch {
      setVerifyStatus("error");
    }
  };

  const resend = async () => {
    if (!email || status === "sending" || status === "sent") return;
    setStatus("sending");
    try {
      await resendVerificationEmail(email);
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <Mail className="size-10 text-muted-foreground" />
          <div>
            <p className="text-lg font-semibold">Check your inbox</p>
            <p className="mt-1 text-sm text-muted-foreground">
              We sent a six-digit verification code to{" "}
              <span className="font-medium text-foreground">{email || "your email address"}</span>.
              Enter it below to activate your account.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="123456"
            value={code}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
              setVerifyStatus("idle");
            }}
            className="text-center text-lg tracking-[0.35em]"
          />
          <Button
            className="w-full"
            onClick={verify}
            disabled={!email || code.length !== 6 || verifyStatus === "loading"}
          >
            {verifyStatus === "loading" ? "Verifying..." : "Verify email"}
          </Button>
          {verifyStatus === "error" && (
            <p className="text-center text-xs text-destructive">
              Invalid or expired code. Please try again.
            </p>
          )}
        </div>

        {status !== "sent" && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-sm text-muted-foreground">Didn&apos;t receive it?</p>
            <Button
              variant="outline"
              size="sm"
              onClick={resend}
              disabled={!email || status === "sending"}
              className="gap-2"
            >
              <RotateCcw className={`size-3.5 ${status === "sending" ? "animate-spin" : ""}`} />
              {status === "sending" ? "Sending..." : "Resend verification code"}
            </Button>
            {status === "error" && (
              <p className="text-xs text-destructive">Failed to send. Please try again.</p>
            )}
          </div>
        )}

        {status === "sent" && (
          <p className="text-center text-sm text-muted-foreground">
            Code resent. Check your inbox.
          </p>
        )}
      </div>
    </div>
  );
}
