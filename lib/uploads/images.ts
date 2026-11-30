import { api } from "../api";
import { toPublicMediaUrl } from "../api-path";

type UploadImageResponse = {
  avatarUrl?: string | null;
  bannerUrl?: string | null;
};

export const uploadImage = async (file: File, type: "avatar" | "banner") => {
  const formData = new FormData();
  formData.append(type, file);

  const res = await api.put<{
    message: string;
    avatar?: { url: string };
    banner?: { url: string };
  }>(`/auth/me/${type}`, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  return {
    avatarUrl: toPublicMediaUrl(res.data.avatar?.url),
    bannerUrl: toPublicMediaUrl(res.data.banner?.url),
  } satisfies UploadImageResponse;
};
