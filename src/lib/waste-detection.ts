// Pure Computer Vision domain model, validation schemas, severity heuristics, and export helpers.
// No mock detections, no network calls, and no fabricated confidence scores.
import { z } from "zod";

export const WASTE_CATEGORY_IDS = [
  "plastic",
  "paper",
  "cardboard",
  "glass",
  "metal",
  "organic",
  "e_waste",
  "textile",
  "mixed",
  "other",
] as const;

export type WasteCategoryId = (typeof WASTE_CATEGORY_IDS)[number];

export type RecyclabilityClass =
  | "recyclable"
  | "compostable"
  | "non_recyclable"
  | "hazardous_special"
  | "unknown";

export interface WasteCategoryMeta {
  id: WasteCategoryId;
  label: string;
  shortLabel: string;
  color: string;
  bgClass: string;
  textClass: string;
  recyclability: RecyclabilityClass;
  binGuidance: string;
  cleaningHint: string;
}

/**
 * Extensible category registry. To add a new category in the future, add an entry here,
 * append its ID to `WASTE_CATEGORY_IDS`, and update the inference service's mapping file.
 */
export const WASTE_CATEGORIES: readonly WasteCategoryMeta[] = [
  {
    id: "plastic",
    label: "Plastic",
    shortLabel: "Plastic",
    color: "#2563eb",
    bgClass: "bg-blue-600/15",
    textClass: "text-blue-700 dark:text-blue-300",
    recyclability: "recyclable",
    binGuidance: "Dry recyclable waste bin (blue).",
    cleaningHint: "Collect separately; rinse bottles when possible.",
  },
  {
    id: "paper",
    label: "Paper",
    shortLabel: "Paper",
    color: "#eab308",
    bgClass: "bg-yellow-500/15",
    textClass: "text-yellow-800 dark:text-yellow-300",
    recyclability: "recyclable",
    binGuidance: "Dry paper recycling bin (yellow/blue).",
    cleaningHint: "Keep dry; soiled paper cups go to general dry waste.",
  },
  {
    id: "cardboard",
    label: "Cardboard",
    shortLabel: "Cardboard",
    color: "#f97316",
    bgClass: "bg-orange-500/15",
    textClass: "text-orange-700 dark:text-orange-300",
    recyclability: "recyclable",
    binGuidance: "Flatten and place in dry recycling bin.",
    cleaningHint: "Break down boxes before collection.",
  },
  {
    id: "glass",
    label: "Glass",
    shortLabel: "Glass",
    color: "#06b6d4",
    bgClass: "bg-cyan-500/15",
    textClass: "text-cyan-700 dark:text-cyan-300",
    recyclability: "recyclable",
    binGuidance: "Separate glass collection container (cyan).",
    cleaningHint: "Use gloves and rigid container if broken glass is present.",
  },
  {
    id: "metal",
    label: "Metal",
    shortLabel: "Metal",
    color: "#9333ea",
    bgClass: "bg-purple-600/15",
    textClass: "text-purple-700 dark:text-purple-300",
    recyclability: "recyclable",
    binGuidance: "Dry metal/recyclable waste bin.",
    cleaningHint: "Handle sharp edges/cans carefully with gloves.",
  },
  {
    id: "organic",
    label: "Organic / Biodegradable Waste",
    shortLabel: "Organic Waste",
    color: "#16a34a",
    bgClass: "bg-green-600/15",
    textClass: "text-green-700 dark:text-green-300",
    recyclability: "compostable",
    binGuidance: "Wet / biodegradable waste bin (green).",
    cleaningHint: "Prioritize timely clearance to prevent odor.",
  },
  {
    id: "e_waste",
    label: "E-waste",
    shortLabel: "E-waste",
    color: "#dc2626",
    bgClass: "bg-red-600/15",
    textClass: "text-red-700 dark:text-red-300",
    recyclability: "hazardous_special",
    binGuidance: "Authorized e-waste drop-off point only.",
    cleaningHint: "Do not mix with regular waste; keep away from moisture.",
  },
  {
    id: "textile",
    label: "Textile Waste",
    shortLabel: "Textile",
    color: "#ec4899",
    bgClass: "bg-pink-500/15",
    textClass: "text-pink-700 dark:text-pink-300",
    recyclability: "non_recyclable",
    binGuidance: "Dry textile collection or general dry waste.",
    cleaningHint: "Bag separately if damp or torn.",
  },
  {
    id: "mixed",
    label: "Mixed Waste",
    shortLabel: "Mixed Waste",
    color: "#6b7280",
    bgClass: "bg-gray-500/15",
    textClass: "text-gray-700 dark:text-gray-300",
    recyclability: "unknown",
    binGuidance: "Segregate manually on site before disposal.",
    cleaningHint: "Sort recyclables from wet waste during collection.",
  },
  {
    id: "other",
    label: "Other / Unknown Waste",
    shortLabel: "Other / Unknown",
    color: "#475569",
    bgClass: "bg-slate-600/15",
    textClass: "text-slate-700 dark:text-slate-300",
    recyclability: "unknown",
    binGuidance: "Inspect on site and route to the appropriate bin.",
    cleaningHint: "Confirm material type manually before disposal.",
  },
];

export const WASTE_CATEGORY_MAP: Record<WasteCategoryId, WasteCategoryMeta> = WASTE_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<WasteCategoryId, WasteCategoryMeta>,
);

/** Confidence below this threshold is explicitly labeled as low confidence in the UI. */
export const LOW_CONFIDENCE_THRESHOLD = 0.5;

const LABEL_ALIASES: Record<string, WasteCategoryId> = {
  plastic: "plastic",
  "plastic bottle": "plastic",
  bottle: "plastic",
  "plastic bag": "plastic",
  wrapper: "plastic",
  "plastic cup": "plastic",
  polythene: "plastic",
  straw: "plastic",
  paper: "paper",
  "paper cup": "paper",
  newspaper: "paper",
  tissue: "paper",
  napkin: "paper",
  cardboard: "cardboard",
  carton: "cardboard",
  box: "cardboard",
  glass: "glass",
  "glass bottle": "glass",
  jar: "glass",
  metal: "metal",
  can: "metal",
  "aluminium can": "metal",
  "aluminum can": "metal",
  tin: "metal",
  foil: "metal",
  organic: "organic",
  "organic waste": "organic",
  biodegradable: "organic",
  food: "organic",
  "food waste": "organic",
  leaf: "organic",
  leaves: "organic",
  ewaste: "e_waste",
  "e-waste": "e_waste",
  e_waste: "e_waste",
  electronic: "e_waste",
  battery: "e_waste",
  cable: "e_waste",
  wire: "e_waste",
  textile: "textile",
  cloth: "textile",
  fabric: "textile",
  clothes: "textile",
  mixed: "mixed",
  "mixed waste": "mixed",
  trash: "mixed",
  garbage: "mixed",
  other: "other",
  unknown: "other",
};

export function normalizeWasteCategory(raw: string): WasteCategoryId {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (cleaned in LABEL_ALIASES) {
    return LABEL_ALIASES[cleaned] ?? "other";
  }
  for (const [alias, id] of Object.entries(LABEL_ALIASES)) {
    if (cleaned.includes(alias)) return id;
  }
  return "other";
}

export function getWasteCategoryMeta(id: WasteCategoryId): WasteCategoryMeta {
  return WASTE_CATEGORY_MAP[id];
}

export const normalizedBBoxSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().min(0).max(1),
]);

export const polygonPointSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
]);

export const wasteDetectionItemSchema = z.object({
  id: z.string().min(1),
  category: z.enum(WASTE_CATEGORY_IDS),
  rawLabel: z.string().min(1),
  confidence: z.number().min(0).max(1),
  /** Normalized [x1, y1, x2, y2] coordinates in 0..1 image space. */
  bbox: normalizedBBoxSchema,
  /** Optional normalized instance segmentation polygon(s) in 0..1 image space. */
  segmentation: z.array(z.array(polygonPointSchema).min(3)).optional(),
});

export type WasteDetectionItem = z.infer<typeof wasteDetectionItemSchema>;

export const severityLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH"]);
export type SeverityLevel = z.infer<typeof severityLevelSchema>;

export const severityAssessmentSchema = z.object({
  level: severityLevelSchema,
  reasons: z.array(z.string()).min(1),
  approximateAreaPercent: z.number().min(0).max(100),
  objectCount: z.number().int().min(0),
  categoryCount: z.number().int().min(0),
  disclaimer: z.string(),
  isAiRecommendation: z.literal(true),
});

export type SeverityAssessment = z.infer<typeof severityAssessmentSchema>;

export const categorySummarySchema = z.object({
  category: z.enum(WASTE_CATEGORY_IDS),
  label: z.string(),
  color: z.string(),
  count: z.number().int().min(1),
  avgConfidence: z.number().min(0).max(1),
  minConfidence: z.number().min(0).max(1),
  maxConfidence: z.number().min(0).max(1),
  percentage: z.number().min(0).max(100),
  hasLowConfidence: z.boolean(),
});

export type CategorySummary = z.infer<typeof categorySummarySchema>;

export const inferenceServiceResponseSchema = z.object({
  model_name: z.string().min(1),
  model_version: z.string().min(1),
  model_architecture: z.string().min(1),
  supports_segmentation: z.boolean(),
  supported_categories: z.array(z.enum(WASTE_CATEGORY_IDS)),
  missing_categories: z.array(z.enum(WASTE_CATEGORY_IDS)).optional(),
  image_width: z.number().int().positive(),
  image_height: z.number().int().positive(),
  inference_ms: z.number().min(0),
  confidence_threshold: z.number().min(0).max(1),
  detections: z.array(wasteDetectionItemSchema),
  annotated_image_base64: z.string().optional(),
  annotated_image_mime: z.string().optional(),
});

export type InferenceServiceResponse = z.infer<typeof inferenceServiceResponseSchema>;

export interface WasteAnalysisResult {
  id: string;
  complaintId: string;
  runNumber: number;
  status: "completed" | "no_detections";
  modelName: string;
  modelVersion: string;
  modelArchitecture: string;
  supportsSegmentation: boolean;
  supportedCategories: WasteCategoryId[];
  missingCategories: WasteCategoryId[];
  imageWidth: number;
  imageHeight: number;
  inferenceMs: number;
  confidenceThreshold: number;
  totalObjects: number;
  hasLowConfidence: boolean;
  detections: WasteDetectionItem[];
  categories: CategorySummary[];
  severity: SeverityAssessment;
  severityOverride: SeverityLevel | null;
  severityOverrideReason: string | null;
  originalImageUrl: string | null;
  annotatedImageUrl: string | null;
  annotatedImagePath: string | null;
  analysedAt: string;
  analysedBy: string;
  persistedToDb: boolean;
  persistenceNote: string | null;
}

/** Groups individual object detections into per-category statistics sorted by object count. */
export function summarizeDetections(detections: readonly WasteDetectionItem[]): CategorySummary[] {
  if (detections.length === 0) return [];
  const groups = new Map<WasteCategoryId, number[]>();
  for (const d of detections) {
    const list = groups.get(d.category) ?? [];
    list.push(d.confidence);
    groups.set(d.category, list);
  }
  const total = detections.length;
  return Array.from(groups.entries())
    .map(([category, scores]) => {
      const meta = WASTE_CATEGORY_MAP[category];
      const count = scores.length;
      const sum = scores.reduce((a, b) => a + b, 0);
      const min = Math.min(...scores);
      const max = Math.max(...scores);
      return {
        category,
        label: meta.shortLabel,
        color: meta.color,
        count,
        avgConfidence: sum / count,
        minConfidence: min,
        maxConfidence: max,
        percentage: Math.round((count / total) * 1000) / 10,
        hasLowConfidence: min < LOW_CONFIDENCE_THRESHOLD,
      };
    })
    .sort((a, b) => b.count - a.count || b.avgConfidence - a.avgConfidence);
}

/** Approximates total covered normalized image area (clamped at 100%) using bounding boxes. */
export function estimateCoveragePercent(detections: readonly WasteDetectionItem[]): number {
  if (detections.length === 0) return 0;
  let sumArea = 0;
  for (const d of detections) {
    const [x1, y1, x2, y2] = d.bbox;
    const width = Math.max(0, x2 - x1);
    const height = Math.max(0, y2 - y1);
    sumArea += width * height;
  }
  return Math.min(100, Math.round(sumArea * 1000) / 10);
}

const SEVERITY_DISCLAIMER =
  "AI-assisted recommendation based only on visible objects and coverage area. It does not assess contamination or health hazards. Review and override if needed.";

/**
 * Computes an explainable, deterministic LOW / MEDIUM / HIGH severity recommendation
 * from detected object counts, category diversity, and approximate visible coverage area.
 */
export function assessWasteSeverity(detections: readonly WasteDetectionItem[]): SeverityAssessment {
  const objectCount = detections.length;
  if (objectCount === 0) {
    return {
      level: "LOW",
      reasons: [
        "No waste objects were detected above the active confidence threshold.",
        "Manual visual inspection is recommended before closing.",
      ],
      approximateAreaPercent: 0,
      objectCount: 0,
      categoryCount: 0,
      disclaimer: SEVERITY_DISCLAIMER,
      isAiRecommendation: true,
    };
  }

  const categories = new Set(detections.map((d) => d.category));
  const categoryCount = categories.size;
  const areaPercent = estimateCoveragePercent(detections);
  const reasons: string[] = [];

  reasons.push(`${objectCount} visible ${objectCount === 1 ? "object" : "objects"} detected across ${categoryCount} ${categoryCount === 1 ? "category" : "categories"}.`);
  reasons.push(`Approximate bounding-box coverage: ${areaPercent.toFixed(1)}% of the frame.`);

  const hasSpecialCategory = categories.has("e_waste") || categories.has("glass");
  if (categories.has("e_waste")) {
    reasons.push("Possible e-waste detected — route to authorized e-waste collection for manual verification.");
  }
  if (categories.has("glass")) {
    reasons.push("Possible glass item detected — inspect manually for safe handling.");
  }

  let level: SeverityLevel = "LOW";
  if (objectCount >= 8 || areaPercent >= 30 || (objectCount >= 5 && categoryCount >= 3)) {
    level = "HIGH";
    reasons.push("High visible object count or wide frame coverage suggests significant accumulation.");
  } else if (objectCount >= 4 || areaPercent >= 12 || categoryCount >= 3 || hasSpecialCategory) {
    level = "MEDIUM";
    reasons.push("Moderate visible accumulation or multiple waste categories warrant prioritized cleanup.");
  } else {
    reasons.push("Small, localized cluster of visible waste items.");
  }

  return {
    level,
    reasons,
    approximateAreaPercent: areaPercent,
    objectCount,
    categoryCount,
    disclaimer: SEVERITY_DISCLAIMER,
    isAiRecommendation: true,
  };
}

/** Builds a downloadable JSON report object from a completed analysis. */
export function buildExportReport(analysis: WasteAnalysisResult, complaintCode: string) {
  return {
    report_title: "Clean Connect — AI Waste Detection Report",
    complaint_code: complaintCode,
    complaint_id: analysis.complaintId,
    analysis_id: analysis.id,
    run_number: analysis.runNumber,
    analysed_at: analysis.analysedAt,
    model: {
      name: analysis.modelName,
      version: analysis.modelVersion,
      architecture: analysis.modelArchitecture,
      supports_segmentation: analysis.supportsSegmentation,
      confidence_threshold: analysis.confidenceThreshold,
      inference_ms: analysis.inferenceMs,
      supported_categories: analysis.supportedCategories,
      missing_categories: analysis.missingCategories,
    },
    summary: {
      status: analysis.status,
      total_detected_objects: analysis.totalObjects,
      has_low_confidence_detections: analysis.hasLowConfidence,
      categories: analysis.categories.map((c) => ({
        category: c.category,
        label: c.label,
        color: c.color,
        count: c.count,
        average_confidence_percent: Math.round(c.avgConfidence * 100),
        percentage_distribution: c.percentage,
        has_low_confidence: c.hasLowConfidence,
      })),
    },
    severity_assessment: {
      recommended_level: analysis.severity.level,
      override_level: analysis.severityOverride,
      override_reason: analysis.severityOverrideReason,
      effective_level: analysis.severityOverride ?? analysis.severity.level,
      approximate_area_percent: analysis.severity.approximateAreaPercent,
      reasons: analysis.severity.reasons,
      disclaimer: analysis.severity.disclaimer,
    },
    detections: analysis.detections.map((d) => ({
      id: d.id,
      category: d.category,
      raw_label: d.rawLabel,
      confidence_percent: Math.round(d.confidence * 100),
      low_confidence: d.confidence < LOW_CONFIDENCE_THRESHOLD,
      normalized_bbox: d.bbox,
      has_segmentation: Boolean(d.segmentation && d.segmentation.length > 0),
    })),
  };
}
