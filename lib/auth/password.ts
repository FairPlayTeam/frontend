import { z } from "zod";

export const PASSWORD_MAX_BYTES = 72;
export const passwordInputSchema = z
  .string()
  .refine(
    (value) => new TextEncoder().encode(value).byteLength <= PASSWORD_MAX_BYTES,
    "Password must be at most 72 UTF-8 bytes",
  )
  .refine((value) => !value.includes("\0"), "Password must not contain NUL characters");
