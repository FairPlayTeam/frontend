import { z } from "zod";

export const commentContentSchema = z
  .string()
  .trim()
  .min(1, "Comment is required")
  .max(800, "Comment cannot be longer than 800 characters.")
  .refine((content) => !content.includes("\u0000"), "Comment cannot contain NUL characters.")
  .refine(
    (content) =>
      content.replace(/[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Control}]/gu, "").length >
      0,
    "Comment must contain visible characters.",
  );
