import { api } from "../../lib/api";
import type { UploadFormValues } from "./upload-schema";
import { clampPercentage, normalizeTags } from "./upload-utils";

type CreatedVideo = {
  publicId: string;
  title: string;
  thumbnailPath: string | null;
};

type UploadSession = {
  id: string;
  publicId: string;
  expiresAt: string;
  partSizeBytes: number;
};

type UploadProgressSnapshot = { progress: number; label: string };
type ProgressHandler = (snapshot: UploadProgressSnapshot) => void;

const API_TIMEOUT_MS = 30 * 1000;
const PART_UPLOAD_TIMEOUT_MS = 20 * 60 * 1000;
const COMPLETE_UPLOAD_TIMEOUT_MS = 20 * 60 * 1000;
const MAX_SIGNED_PARTS_PER_REQUEST = 1;
const PREPARING_PROGRESS = 2;
const PART_PROGRESS_START = 5;
const PART_PROGRESS_END = 95;
const FINALIZING_PROGRESS = 98;

const emitProgress = (onProgress: ProgressHandler | undefined, progress: number, label: string) => {
  onProgress?.({ progress: clampPercentage(Math.round(progress)), label });
};

const mapUploadProgress = (uploadedBytes: number, totalBytes: number) => {
  const ratio = Math.max(0, Math.min(1, uploadedBytes / Math.max(totalBytes, 1)));
  return PART_PROGRESS_START + ratio * (PART_PROGRESS_END - PART_PROGRESS_START);
};

const uploadPresignedPart = ({
  url,
  body,
  signal,
  onProgress,
}: {
  url: string;
  body: Blob;
  signal?: AbortSignal;
  onProgress?: (uploadedBytes: number) => void;
}) =>
  new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abortRequest = () => request.abort();

    const cleanup = () => signal?.removeEventListener("abort", abortRequest);
    const fail = (message: string) => {
      cleanup();
      reject(new Error(message));
    };

    request.open("PUT", url);
    request.withCredentials = false;
    request.timeout = PART_UPLOAD_TIMEOUT_MS;
    request.upload.onprogress = (event) => onProgress?.(event.loaded);
    request.onerror = () => fail("The video part could not be sent to the object store.");
    request.ontimeout = () => fail("The video part upload timed out.");
    request.onabort = () => fail("The video part upload was cancelled.");
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        fail(`The object store rejected a video part (HTTP ${request.status}).`);
        return;
      }

      const etag = request.getResponseHeader("ETag");
      if (!etag?.trim()) {
        fail("The object store did not return an ETag for an uploaded part.");
        return;
      }

      cleanup();
      resolve(etag);
    };

    if (signal?.aborted) {
      fail("The video part upload was cancelled.");
      return;
    }
    signal?.addEventListener("abort", abortRequest, { once: true });

    // Presigned URLs include their own authentication and signed headers. Adding the
    // BFF cookie, Authorization or a guessed Content-Type invalidates that signature.
    request.send(body);
  });

const createVideoMetadata = (values: UploadFormValues) => ({
  title: values.title.trim(),
  description: values.description?.trim() || null,
  tags: normalizeTags(values.tags ?? ""),
  license: values.license ?? "all_rights_reserved",
  allowComments: values.allowComments ?? true,
});

const abortMultipartUpload = async (publicId: string, uploadSessionId: string) => {
  try {
    await api.post(
      `/videos/${encodeURIComponent(publicId)}/upload/multipart/${encodeURIComponent(uploadSessionId)}/abort`,
      undefined,
      { timeout: API_TIMEOUT_MS },
    );
  } catch {
    // The backend also expires abandoned sessions; cleanup remains best-effort.
  }
};

const uploadThumbnail = async (
  publicId: string,
  uploadSessionId: string,
  thumbnail: File,
  signal?: AbortSignal,
) => {
  const formData = new FormData();
  formData.append("thumbnail", thumbnail);
  await api.put(
    `/videos/${encodeURIComponent(publicId)}/upload/multipart/${encodeURIComponent(uploadSessionId)}/thumbnail`,
    formData,
    {
      signal,
      timeout: API_TIMEOUT_MS,
      headers: { "Content-Type": "multipart/form-data" },
    },
  );
};

export const uploadVideo = async ({
  file,
  thumbnail,
  values,
  onProgress,
  signal,
}: {
  file: File;
  thumbnail?: File | null;
  values: UploadFormValues;
  onProgress?: ProgressHandler;
  signal?: AbortSignal;
}) => {
  let publicId: string | null = null;
  let uploadSessionId: string | null = null;
  let completionStarted = false;
  let stopObserving: (() => Promise<void>) | undefined;

  try {
    emitProgress(onProgress, PREPARING_PROGRESS, "Preparing upload");
    const videoResponse = await api.post<{ video: CreatedVideo }>(
      "/videos",
      createVideoMetadata(values),
      { signal, timeout: API_TIMEOUT_MS },
    );
    const createdVideo = videoResponse.data.video;
    const publicVideoId = createdVideo.publicId;
    publicId = publicVideoId;
    if (!/^[A-Za-z0-9_]{10}$/.test(publicId))
      throw new Error("The API returned an invalid public video id.");

    const initResponse = await api.post<{ uploadSession: UploadSession }>(
      `/videos/${encodeURIComponent(publicId)}/upload/multipart/init`,
      { sizeBytes: file.size },
      { signal, timeout: API_TIMEOUT_MS },
    );
    const uploadSession = initResponse.data.uploadSession;
    if (
      uploadSession.publicId !== publicId ||
      !uploadSession.id ||
      !Number.isSafeInteger(uploadSession.partSizeBytes) ||
      uploadSession.partSizeBytes <= 0 ||
      !Number.isFinite(Date.parse(uploadSession.expiresAt))
    ) {
      throw new Error("The API returned an invalid upload session.");
    }
    uploadSessionId = uploadSession.id;
    const sessionId = uploadSession.id;
    const observer = new AbortController();
    const abortObserver = () => observer.abort();
    signal?.addEventListener("abort", abortObserver, { once: true });
    if (signal?.aborted) abortObserver();
    let lastCompletedPart: number | undefined;
    let observationError: unknown;
    const signParts = async (partNumbers: number[], signingSignal = signal) => {
      const response = await api.post<{
        uploadSessionId: string;
        expiresAt: string;
        parts: Array<{ partNumber: number; url: string }>;
      }>(
        `/videos/${encodeURIComponent(publicVideoId)}/upload/multipart/${encodeURIComponent(sessionId)}/parts/sign`,
        { partNumbers },
        { signal: signingSignal, timeout: API_TIMEOUT_MS },
      );
      const signed = response.data;
      if (
        signed.uploadSessionId !== sessionId ||
        !Number.isFinite(Date.parse(signed.expiresAt)) ||
        signed.parts.length !== partNumbers.length ||
        new Set(signed.parts.map((part) => part.partNumber)).size !== partNumbers.length ||
        partNumbers.some(
          (partNumber) => !signed.parts.some((part) => part.partNumber === partNumber),
        )
      ) {
        throw new Error("The API returned an invalid multipart signature response.");
      }
      return signed.parts;
    };
    const observing = (async () => {
      while (!observer.signal.aborted) {
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            observer.signal.removeEventListener("abort", finish);
            resolve();
          };
          const timer = setTimeout(finish, 5_000);
          observer.signal.addEventListener("abort", finish, { once: true });
        });
        if (!observer.signal.aborted && lastCompletedPart !== undefined)
          await signParts([lastCompletedPart], observer.signal);
      }
    })().catch((error: unknown) => {
      if (!observer.signal.aborted) observationError = error;
    });
    stopObserving = async () => {
      signal?.removeEventListener("abort", abortObserver);
      observer.abort();
      await observing;
    };

    if (thumbnail) {
      emitProgress(onProgress, PREPARING_PROGRESS, "Uploading thumbnail");
      await uploadThumbnail(publicId, uploadSessionId, thumbnail, signal);
    }

    const partCount = Math.ceil(file.size / uploadSession.partSizeBytes);
    const completedParts: Array<{ partNumber: number; etag: string }> = [];
    let uploadedBytes = 0;

    for (let batchStart = 1; batchStart <= partCount; batchStart += MAX_SIGNED_PARTS_PER_REQUEST) {
      const partNumbers = Array.from(
        { length: Math.min(MAX_SIGNED_PARTS_PER_REQUEST, partCount - batchStart + 1) },
        (_, index) => batchStart + index,
      );
      if (observationError) throw observationError;
      const signedParts = await signParts(partNumbers);
      for (const signedPart of signedParts) {
        const start = (signedPart.partNumber - 1) * uploadSession.partSizeBytes;
        const end = Math.min(start + uploadSession.partSizeBytes, file.size);
        const chunk = file.slice(start, end);
        const label =
          partCount > 1
            ? `Uploading part ${signedPart.partNumber} of ${partCount}`
            : "Uploading video";
        const etag = await uploadPresignedPart({
          url: signedPart.url,
          body: chunk,
          signal,
          onProgress: (loaded) => {
            const currentBytes = Math.max(0, Math.min(chunk.size, loaded));
            emitProgress(
              onProgress,
              mapUploadProgress(uploadedBytes + currentBytes, file.size),
              label,
            );
          },
        });
        completedParts.push({ partNumber: signedPart.partNumber, etag });
        lastCompletedPart = signedPart.partNumber;
        if (signedPart.partNumber < partCount) await signParts([signedPart.partNumber]);
        uploadedBytes += chunk.size;
        emitProgress(onProgress, mapUploadProgress(uploadedBytes, file.size), label);
      }
    }

    await stopObserving();
    if (observationError) throw observationError;
    completionStarted = true;
    emitProgress(onProgress, FINALIZING_PROGRESS, "Finalizing upload");
    const completeResponse = await api.post<{ uploadSession: { status: string } }>(
      `/videos/${encodeURIComponent(publicId)}/upload/multipart/${encodeURIComponent(uploadSessionId)}/complete`,
      { parts: completedParts },
      { signal, timeout: COMPLETE_UPLOAD_TIMEOUT_MS },
    );
    if (completeResponse.data.uploadSession.status !== "completed") {
      throw new Error("The backend did not confirm the completed upload.");
    }

    emitProgress(onProgress, 100, "Upload complete");

    return {
      id: createdVideo.publicId,
      title: createdVideo.title,
      thumbnailUrl: createdVideo.thumbnailPath,
    };
  } catch (error) {
    if (publicId && uploadSessionId && !completionStarted) {
      await abortMultipartUpload(publicId, uploadSessionId);
    }
    throw error;
  } finally {
    await stopObserving?.();
  }
};
