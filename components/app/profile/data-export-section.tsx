"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AuthPasswordField } from "@/components/app/auth/auth-password-field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api-error";
import { passwordInputSchema } from "@/lib/auth/password";
import { exportUserData } from "@/lib/users";

const exportFormSchema = z.object({
  currentPassword: passwordInputSchema.min(1, "Current password is required."),
});

type ExportFormValues = z.infer<typeof exportFormSchema>;

export function DataExportSection() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const {
    register,
    handleSubmit,
    resetField,
    reset,
    setError,
    setFocus,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<ExportFormValues>({
    resolver: zodResolver(exportFormSchema),
    defaultValues: { currentPassword: "" },
  });

  const handleExport = async ({ currentPassword }: ExportFormValues) => {
    clearErrors("root");
    try {
      const response = await exportUserData(currentPassword);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download = "fairplay-user-data-export.json";
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        // Let the browser start reading the download before releasing the Blob URL.
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setIsDialogOpen(false);
      toast.success("Your data export is ready to download.");
    } catch (error) {
      setError("root", {
        message: getApiErrorMessage(error, "Unable to export your data. Please try again."),
      });
    } finally {
      resetField("currentPassword");
    }
  };

  return (
    <section
      aria-labelledby="data-export-heading"
      className="flex items-center justify-between gap-4"
    >
      <h3 id="data-export-heading" className="text-xl font-semibold">
        Export your data
      </h3>
      <AlertDialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          if (isSubmitting) return;
          reset();
          setIsDialogOpen(open);
        }}
      >
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" className="shrink-0">
            Download data
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            setFocus("currentPassword");
          }}
        >
          <form onSubmit={handleSubmit(handleExport)} aria-busy={isSubmitting}>
            <fieldset disabled={isSubmitting} className="grid gap-6">
              <AlertDialogHeader>
                <AlertDialogTitle>Download your data</AlertDialogTitle>
                <AlertDialogDescription>
                  Enter your current password to download a copy of your personal data as a JSON
                  file.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AuthPasswordField
                id="data-export-password"
                label="Current password"
                autoComplete="current-password"
                registration={register("currentPassword")}
                error={errors.currentPassword?.message}
              />
              {errors.root?.message ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.root.message}
                </p>
              ) : null}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Preparing export..." : "Download data"}
                </Button>
              </AlertDialogFooter>
            </fieldset>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
