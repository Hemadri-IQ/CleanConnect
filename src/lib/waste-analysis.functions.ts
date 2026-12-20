// Server-side API proxy for AI visual waste detection.
// Credentials (WASTE_CV_SERVICE_URL, WASTE_CV_API_KEY) remain strictly server-side.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PHOTO_BUCKET } from "@/lib/queries";
import {
  assessWasteSeverity,
  inferenceServiceResponseSchema,
  LOW_CONFIDENCE_THRESHOLD,
  severityLevelSchema,
  summarizeDetections,
  WASTE_CATEGORY_IDS,
  type WasteAnalysisResult,
  type WasteCategoryId,
} from "@/lib/waste-detection";

export type CvServiceHealthStatus =
  | { state: "not_configured"; message: string }
  | { state: "offline"; message: string }
  | {
      state: "model_not_loaded";
      message: string;
      modelName: string;
      modelVersion: string;
    }
  | {
      state: "online";
      modelName: string;
      modelVersion: string;
      modelArchitecture: string;
      supportsSegmentation: boolean;
      supportedCategories: WasteCategoryId[];
      missingCategories: WasteCategoryId[];
    };

export type AnalyzeImageResponse =
  | { ok: true; analysis: WasteAnalysisResult }
  | {
      ok: false;
      code: "NOT_CONFIGURED" | "FORBIDDEN" | "NO_IMAGE" | "SERVICE_UNAVAILABLE" | "INVALID_RESPONSE";
      message: string;
    };

const analyzeInputSchema = z.object({
  complaintId: z.string().uuid(),
  confidenceThreshold: z.number().min(0.05).max(0.95).default(0.25),
  iouThreshold: z.number().min(0.1).max(0.9).default(0.45),
  runNumber: z.number().int().min(1).default(1),
});

const overrideInputSchema = z.object({
  analysisId: z.string().min(1),
  severityOverride: severityLevelSchema,
  reason: z.string().max(500).optional(),
});

let cachedDotEnv: Record<string, string> | null = null;

async function readServerEnvFallback(key: string): Promise<string> {
  const fromProcess = process.env[key];
  if (fromProcess && fromProcess.trim()) return fromProcess.trim();
  // On Vercel/production, environment variables are injected directly into process.env.
  if (process.env["VERCEL"] || process.env["NODE_ENV"] === "production") {
    return "";
  }
  if (cachedDotEnv === null) {
    cachedDotEnv = {};
    try {
      const fsModule = "node:" + "fs";
      const pathModule = "node:" + "path";
      const fs = (await import(/* @vite-ignore */ fsModule)) as typeof import("node:fs");
      const path = (await import(/* @vite-ignore */ pathModule)) as typeof import("node:path");
      const envPath = path.resolve(process.cwd(), ".env");
      if (fs.existsSync(envPath)) {
        for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith("#") || !line.includes("=")) continue;
          const idx = line.indexOf("=");
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
          if (k) cachedDotEnv[k] = v;
        }
      }
    } catch {
      // ignore read errors on non-fs runtimes (e.g. Cloudflare Workers)
    }
  }
  return (cachedDotEnv[key] ?? "").trim();
}

async function getCvConfig() {
  const url = (await readServerEnvFallback("WASTE_CV_SERVICE_URL")).replace(/\/+$/, "");
  const apiKey = await readServerEnvFallback("WASTE_CV_API_KEY");
  const timeoutRaw = Number((await readServerEnvFallback("WASTE_CV_TIMEOUT_MS")) || "30000");
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 3000 ? timeoutRaw : 30000;
  return { url, apiKey, timeoutMs };
}

async function isAuthorizedStaff(
  supabase: { from: (t: "user_roles") => any },
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  if (error || !Array.isArray(data)) return false;
  return data.some((r: { role?: string }) => r.role === "admin" || r.role === "employee");
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Checks whether the Python YOLO/OpenCV inference service is configured and reachable. */
export const getWasteCvServiceStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CvServiceHealthStatus> => {
    const allowed = await isAuthorizedStaff(context.supabase, context.userId);
    if (!allowed) {
      return {
        state: "not_configured",
        message: "AI waste analysis is restricted to authorized employees and administrators.",
      };
    }

    const { url, apiKey } = await getCvConfig();
    if (!url) {
      return {
        state: "not_configured",
        message:
          "No inference endpoint is configured yet. Deploy cv-service/ with a trained YOLO waste model and set WASTE_CV_SERVICE_URL on the server.",
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers["X-API-Key"] = apiKey;
      const resp = await fetch(`${url}/health`, { headers, signal: controller.signal });
      if (!resp.ok) {
        return {
          state: "offline",
          message: `Inference service responded with HTTP ${resp.status}.`,
        };
      }
      const body = (await resp.json()) as {
        model_loaded?: boolean;
        model_name?: string;
        model_version?: string;
        model_architecture?: string;
        supports_segmentation?: boolean;
        supported_categories?: string[];
        missing_categories?: string[];
        error?: string | null;
      };
      if (!body.model_loaded) {
        return {
          state: "model_not_loaded",
          message:
            body.error ??
            "Inference service is reachable, but no trained waste-detection YOLO checkpoint (.pt) is loaded.",
          modelName: body.model_name ?? "unconfigured",
          modelVersion: body.model_version ?? "0.0.0",
        };
      }
      const validIds = new Set<string>(WASTE_CATEGORY_IDS);
      const supported = (body.supported_categories ?? []).filter((c): c is WasteCategoryId =>
        validIds.has(c),
      );
      const missing = (body.missing_categories ?? []).filter((c): c is WasteCategoryId =>
        validIds.has(c),
      );
      return {
        state: "online",
        modelName: body.model_name ?? "yolo-waste-detector",
        modelVersion: body.model_version ?? "1.0.0",
        modelArchitecture: body.model_architecture ?? "YOLO",
        supportsSegmentation: Boolean(body.supports_segmentation),
        supportedCategories: supported,
        missingCategories: missing,
      };
    } catch {
      return {
        state: "offline",
        message: "Configured inference service is currently unreachable.",
      };
    } finally {
      clearTimeout(timer);
    }
  });

/** Runs real object detection on a complaint's original report photo via the external CV service. */
export const analyzeComplaintImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => analyzeInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<AnalyzeImageResponse> => {
    const allowed = await isAuthorizedStaff(context.supabase, context.userId);
    if (!allowed) {
      return {
        ok: false,
        code: "FORBIDDEN",
        message: "Only authorized employees and administrators can run AI waste analysis.",
      };
    }

    const { url, apiKey, timeoutMs } = await getCvConfig();
    if (!url) {
      return {
        ok: false,
        code: "NOT_CONFIGURED",
        message:
          "AI inference service is not connected yet. Set WASTE_CV_SERVICE_URL (and WASTE_CV_API_KEY) on the server to point at your deployed cv-service/ YOLO endpoint. No fake detections were generated.",
      };
    }

    // Fetch original complaint report photo (never overwritten).
    const { data: imageRows, error: imgError } = await context.supabase
      .from("complaint_images")
      .select("id, path, kind, created_at")
      .eq("complaint_id", data.complaintId)
      .eq("kind", "report")
      .order("created_at", { ascending: true })
      .limit(1);

    if (imgError) {
      return {
        ok: false,
        code: "NO_IMAGE",
        message: `Could not read complaint image record: ${imgError.message}`,
      };
    }
    const original = imageRows?.[0];
    if (!original) {
      return {
        ok: false,
        code: "NO_IMAGE",
        message: "This complaint does not have an original photograph to analyse.",
      };
    }

    const { data: signedOriginal, error: signError } = await context.supabase.storage
      .from(PHOTO_BUCKET)
      .createSignedUrl(original.path, 300);

    if (signError || !signedOriginal?.signedUrl) {
      return {
        ok: false,
        code: "NO_IMAGE",
        message: signError?.message ?? "Could not create a temporary read link for the original photo.",
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let rawJson: unknown;
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey) headers["X-API-Key"] = apiKey;
      const resp = await fetch(`${url}/api/v1/analyze`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          image_url: signedOriginal.signedUrl,
          confidence_threshold: data.confidenceThreshold,
          iou_threshold: data.iouThreshold,
        }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        if (resp.status === 401) {
          return {
            ok: false,
            code: "SERVICE_UNAVAILABLE",
            message:
              "CV service rejected the API key (401). Make sure WASTE_CV_API_KEY in Vercel matches CV_API_KEY on Render exactly.",
          };
        }
        let detail = `HTTP ${resp.status}`;
        try {
          const errBody = (await resp.json()) as { detail?: string };
          if (errBody.detail) detail = errBody.detail;
        } catch {
          // keep HTTP status text
        }
        return {
          ok: false,
          code: "SERVICE_UNAVAILABLE",
          message: `Inference service error: ${detail}`,
        };
      }
      rawJson = await resp.json();
    } catch (err) {
      return {
        ok: false,
        code: "SERVICE_UNAVAILABLE",
        message:
          err instanceof Error && err.name === "AbortError"
            ? "Inference request timed out. Try again or increase WASTE_CV_TIMEOUT_MS."
            : "Could not reach the AI inference service.",
      };
    } finally {
      clearTimeout(timer);
    }

    const parsed = inferenceServiceResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      return {
        ok: false,
        code: "INVALID_RESPONSE",
        message: "The inference service returned an invalid detection payload.",
      };
    }

    const cv = parsed.data;
    const detections = cv.detections;
    const categories = summarizeDetections(detections);
    const severity = assessWasteSeverity(detections);
    const hasLowConfidence = detections.some((d) => d.confidence < LOW_CONFIDENCE_THRESHOLD);
    const analysisId = crypto.randomUUID();
    const analysedAt = new Date().toISOString();

    // Store annotated image separately — NEVER overwrite the original report photo.
    let annotatedPath: string | null = null;
    let annotatedUrl: string | null = null;
    if (cv.annotated_image_base64) {
      const mime = cv.annotated_image_mime ?? "image/jpeg";
      const ext = mime.includes("png") ? "png" : "jpg";
      const candidatePath = `${context.userId}/${data.complaintId}/ai/${analysisId}.${ext}`;
      const upload = await context.supabase.storage
        .from(PHOTO_BUCKET)
        .upload(candidatePath, base64ToBytes(cv.annotated_image_base64), {
          contentType: mime,
          upsert: false,
        });
      if (!upload.error) {
        annotatedPath = candidatePath;
        const signed = await context.supabase.storage
          .from(PHOTO_BUCKET)
          .createSignedUrl(candidatePath, 3600);
        if (signed.data?.signedUrl) {
          annotatedUrl = signed.data.signedUrl;
        }
      }
    }

    // Attempt persistence to public.waste_ai_analyses when the DB migration has been applied.
    let persistedToDb = false;
    let persistenceNote: string | null = null;
    try {
      const dbClient = context.supabase as unknown as {
        from: (table: string) => {
          insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
        };
      };
      const { error: dbError } = await dbClient.from("waste_ai_analyses").insert({
        id: analysisId,
        complaint_id: data.complaintId,
        run_number: data.runNumber,
        original_image_path: original.path,
        annotated_image_path: annotatedPath,
        status: detections.length === 0 ? "no_detections" : "completed",
        model_name: cv.model_name,
        model_version: cv.model_version,
        model_architecture: cv.model_architecture,
        supports_segmentation: cv.supports_segmentation,
        supported_categories: cv.supported_categories,
        missing_categories: cv.missing_categories ?? [],
        image_width: cv.image_width,
        image_height: cv.image_height,
        inference_ms: cv.inference_ms,
        confidence_threshold: cv.confidence_threshold,
        total_objects: detections.length,
        has_low_confidence: hasLowConfidence,
        categories_summary: categories,
        detections,
        severity_level: severity.level,
        severity_reasons: severity.reasons,
        approximate_area_percent: severity.approximateAreaPercent,
        analysed_by: context.userId,
        analysed_at: analysedAt,
      });
      if (dbError) {
        persistenceNote =
          "Result shown for this session. Apply the waste_ai_analyses migration in Lovable to persist analysis history across reloads.";
      } else {
        persistedToDb = true;
      }
    } catch {
      persistenceNote =
        "Result shown for this session. Apply the waste_ai_analyses migration in Lovable to persist analysis history across reloads.";
    }

    const analysis: WasteAnalysisResult = {
      id: analysisId,
      complaintId: data.complaintId,
      runNumber: data.runNumber,
      status: detections.length === 0 ? "no_detections" : "completed",
      modelName: cv.model_name,
      modelVersion: cv.model_version,
      modelArchitecture: cv.model_architecture,
      supportsSegmentation: cv.supports_segmentation,
      supportedCategories: cv.supported_categories,
      missingCategories: cv.missing_categories ?? [],
      imageWidth: cv.image_width,
      imageHeight: cv.image_height,
      inferenceMs: cv.inference_ms,
      confidenceThreshold: cv.confidence_threshold,
      totalObjects: detections.length,
      hasLowConfidence,
      detections,
      categories,
      severity,
      severityOverride: null,
      severityOverrideReason: null,
      originalImageUrl: signedOriginal.signedUrl,
      annotatedImageUrl: annotatedUrl,
      annotatedImagePath: annotatedPath,
      analysedAt,
      analysedBy: context.userId,
      persistedToDb,
      persistenceNote,
    };

    return { ok: true, analysis };
  });

/** Saves an employee or administrator override of the AI severity recommendation. */
export const overrideWasteSeverity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => overrideInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean; persisted: boolean; message?: string }> => {
    const allowed = await isAuthorizedStaff(context.supabase, context.userId);
    if (!allowed) {
      return { ok: false, persisted: false, message: "Only employees and administrators can override severity." };
    }
    try {
      const dbClient = context.supabase as unknown as {
        from: (table: string) => {
          update: (row: Record<string, unknown>) => {
            eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
          };
        };
      };
      const { error } = await dbClient
        .from("waste_ai_analyses")
        .update({
          severity_override: data.severityOverride,
          severity_override_reason: data.reason?.trim() || null,
          severity_overridden_by: context.userId,
          severity_overridden_at: new Date().toISOString(),
        })
        .eq("id", data.analysisId);
      if (error) {
        return {
          ok: true,
          persisted: false,
          message: "Severity override applied locally (apply the DB migration to persist overrides).",
        };
      }
      return { ok: true, persisted: true };
    } catch {
      return {
        ok: true,
        persisted: false,
        message: "Severity override applied locally (apply the DB migration to persist overrides).",
      };
    }
  });
