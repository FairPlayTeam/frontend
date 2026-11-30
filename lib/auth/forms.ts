import { z } from "zod";
import { passwordInputSchema } from "./password";

export const PASSWORD_RULES = [
  { label: "At least 8 characters", test: (password: string) => password.length >= 8 },
  { label: "At least one uppercase letter", test: (password: string) => /[A-Z]/.test(password) },
  { label: "At least one number", test: (password: string) => /[0-9]/.test(password) },
  {
    label: "At least one special character (!@#$...)",
    test: (password: string) => /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
  },
] as const;

export const loginFormSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Email or username is required")
    .transform((value) => value.toLowerCase()),
  password: passwordInputSchema.min(1, "Password is required"),
});

const passwordSchema = passwordInputSchema
  .min(8, "Password must be at least 8 characters")
  .superRefine((value, ctx) => {
    for (const rule of PASSWORD_RULES) {
      if (!rule.test(value)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: rule.label });
      }
    }
  });

export const forgotPasswordFormSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Invalid email")
    .max(254, "Email is too long")
    .transform((value) => value.toLowerCase()),
});

export const registerFormSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Invalid email")
      .max(254, "Email is too long")
      .transform((value) => value.toLowerCase()),
    username: z
      .string()
      .trim()
      .min(3, "Username is too short")
      .max(20, "Username is too long")
      .regex(/^[A-Za-z0-9_]+$/, "Use letters, numbers and underscores only")
      .transform((v) => v.toLowerCase()),
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Password is required"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const resetPasswordFormSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Invalid email")
      .max(254, "Email is too long")
      .transform((value) => value.toLowerCase()),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Enter the six-digit code"),
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Password is required"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;
export type RegisterFormValues = z.infer<typeof registerFormSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;
