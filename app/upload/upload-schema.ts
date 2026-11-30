import * as z from "zod";
import { normalizeTags } from "./upload-utils";

const VIDEO_LICENSES = [
  "all_rights_reserved",
  "cc_by",
  "cc_by_sa",
  "cc_by_nd",
  "cc_by_nc",
  "cc_by_nc_sa",
  "cc_by_nc_nd",
  "cc0",
] as const;

export type VideoLicense = (typeof VIDEO_LICENSES)[number];

export const LICENSE_LABELS: Record<VideoLicense, string> = {
  all_rights_reserved: "All Rights Reserved",
  cc_by: "CC BY",
  cc_by_sa: "CC BY-SA",
  cc_by_nd: "CC BY-ND",
  cc_by_nc: "CC BY-NC",
  cc_by_nc_sa: "CC BY-NC-SA",
  cc_by_nc_nd: "CC BY-NC-ND",
  cc0: "CC0 (Public Domain)",
};

export const uploadSchema = z.object({
  title: z
    .string()
    .trim()
    .max(120, "Title cannot be longer than 120 characters.")
    .refine((value) => value.trim().length > 0, "Title is required"),
  description: z
    .string()
    .trim()
    .max(5000, "Description cannot be longer than 5000 characters.")
    .optional(),
  tags: z
    .string()
    .refine((value) => normalizeTags(value).length <= 20, "Use at most 20 tags.")
    .refine(
      (value) => normalizeTags(value).every((tag) => tag.length <= 40),
      "Each tag must be at most 40 characters.",
    )
    .optional(),
  allowComments: z.boolean().default(true),
  license: z.enum(VIDEO_LICENSES).default("all_rights_reserved"),
});

export type UploadFormValues = z.input<typeof uploadSchema>;
