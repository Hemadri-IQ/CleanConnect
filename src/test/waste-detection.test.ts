import { describe, expect, it } from "vitest";
import {
  assessWasteSeverity,
  buildExportReport,
  estimateCoveragePercent,
  LOW_CONFIDENCE_THRESHOLD,
  normalizeWasteCategory,
  summarizeDetections,
  WASTE_CATEGORIES,
  type WasteDetectionItem,
} from "@/lib/waste-detection";

const sampleDetections: WasteDetectionItem[] = [
  { id: "d1", category: "plastic", rawLabel: "plastic bottle", confidence: 0.94, bbox: [0.1, 0.1, 0.2, 0.3] },
  { id: "d2", category: "plastic", rawLabel: "plastic bottle", confidence: 0.92, bbox: [0.25, 0.1, 0.35, 0.3] },
  { id: "d3", category: "plastic", rawLabel: "wrapper", confidence: 0.96, bbox: [0.4, 0.15, 0.5, 0.25] },
  { id: "d4", category: "paper", rawLabel: "paper cup", confidence: 0.89, bbox: [0.6, 0.2, 0.7, 0.35] },
  { id: "d5", category: "organic", rawLabel: "food waste", confidence: 0.41, bbox: [0.1, 0.5, 0.3, 0.7] },
];

describe("WASTE_CATEGORIES registry", () => {
  it("defines all 10 required waste categories with distinct colors", () => {
    expect(WASTE_CATEGORIES).toHaveLength(10);
    const colors = new Set(WASTE_CATEGORIES.map((c) => c.color));
    expect(colors.size).toBe(10);
  });
});

describe("normalizeWasteCategory", () => {
  it("maps raw YOLO/dataset labels to canonical waste categories", () => {
    expect(normalizeWasteCategory("plastic bottle")).toBe("plastic");
    expect(normalizeWasteCategory("paper cup")).toBe("paper");
    expect(normalizeWasteCategory("Carton box")).toBe("cardboard");
    expect(normalizeWasteCategory("glass bottle")).toBe("glass");
    expect(normalizeWasteCategory("aluminium can")).toBe("metal");
    expect(normalizeWasteCategory("food waste")).toBe("organic");
    expect(normalizeWasteCategory("e-waste battery")).toBe("e_waste");
    expect(normalizeWasteCategory("old fabric")).toBe("textile");
    expect(normalizeWasteCategory("mixed waste")).toBe("mixed");
    expect(normalizeWasteCategory("mystery object")).toBe("other");
  });
});

describe("summarizeDetections", () => {
  it("returns empty summary for zero detections", () => {
    expect(summarizeDetections([])).toEqual([]);
  });

  it("counts objects, computes average confidence, percentage distribution, and low-confidence flag", () => {
    const summary = summarizeDetections(sampleDetections);
    expect(summary[0]?.category).toBe("plastic");
    expect(summary[0]?.count).toBe(3);
    expect(summary[0]?.percentage).toBe(60);
    expect(summary[0]?.avgConfidence).toBeCloseTo(0.94, 5);
    expect(summary[0]?.hasLowConfidence).toBe(false);

    const organic = summary.find((s) => s.category === "organic");
    expect(organic?.count).toBe(1);
    expect(organic?.hasLowConfidence).toBe(true);
    expect(organic?.avgConfidence).toBeLessThan(LOW_CONFIDENCE_THRESHOLD);
  });
});

describe("assessWasteSeverity", () => {
  it("returns LOW with manual inspection note for zero detections", () => {
    const sev = assessWasteSeverity([]);
    expect(sev.level).toBe("LOW");
    expect(sev.objectCount).toBe(0);
    expect(sev.isAiRecommendation).toBe(true);
  });

  it("flags small localized cluster as LOW", () => {
    const sev = assessWasteSeverity([sampleDetections[0]!]);
    expect(sev.level).toBe("LOW");
  });

  it("flags 4+ objects or 3+ categories as MEDIUM", () => {
    const sev = assessWasteSeverity(sampleDetections.slice(0, 4));
    expect(sev.level).toBe("MEDIUM");
  });

  it("flags high object count or high coverage as HIGH", () => {
    const many: WasteDetectionItem[] = Array.from({ length: 9 }, (_, i) => ({
      id: `m${i}`,
      category: "plastic",
      rawLabel: "bottle",
      confidence: 0.9,
      bbox: [0.05 * i, 0.1, 0.05 * i + 0.1, 0.3],
    }));
    expect(assessWasteSeverity(many).level).toBe("HIGH");
  });

  it("flags e_waste as at least MEDIUM for safe manual verification", () => {
    const ewaste: WasteDetectionItem[] = [
      { id: "e1", category: "e_waste", rawLabel: "battery", confidence: 0.88, bbox: [0.2, 0.2, 0.3, 0.3] },
    ];
    expect(assessWasteSeverity(ewaste).level).toBe("MEDIUM");
  });
});

describe("estimateCoveragePercent and buildExportReport", () => {
  it("clamps box coverage at 100%", () => {
    const full: WasteDetectionItem[] = [
      { id: "a", category: "mixed", rawLabel: "trash", confidence: 0.8, bbox: [0, 0, 1, 1] },
      { id: "b", category: "mixed", rawLabel: "trash", confidence: 0.7, bbox: [0, 0, 1, 1] },
    ];
    expect(estimateCoveragePercent(full)).toBe(100);
  });

  it("includes override metadata in exported report", () => {
    const report = buildExportReport(
      {
        id: "an-1",
        complaintId: "c-1",
        runNumber: 1,
        status: "completed",
        modelName: "test-yolo",
        modelVersion: "1.0",
        modelArchitecture: "YOLOv8s",
        supportsSegmentation: false,
        supportedCategories: ["plastic", "paper", "organic"],
        missingCategories: ["e_waste"],
        imageWidth: 800,
        imageHeight: 600,
        inferenceMs: 120,
        confidenceThreshold: 0.25,
        totalObjects: sampleDetections.length,
        hasLowConfidence: true,
        detections: sampleDetections,
        categories: summarizeDetections(sampleDetections),
        severity: assessWasteSeverity(sampleDetections),
        severityOverride: "HIGH",
        severityOverrideReason: "Blocking walkway",
        originalImageUrl: "https://example.com/orig.jpg",
        annotatedImageUrl: "https://example.com/ann.jpg",
        annotatedImagePath: "u/c/ai/ann.jpg",
        analysedAt: "2026-12-20T12:00:00Z",
        analysedBy: "user-1",
        persistedToDb: false,
        persistenceNote: null,
      },
      "CC-2026-00001",
    );
    expect(report.complaint_code).toBe("CC-2026-00001");
    expect(report.severity_assessment.effective_level).toBe("HIGH");
    expect(report.detections).toHaveLength(5);
  });
});
