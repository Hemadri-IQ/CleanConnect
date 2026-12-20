import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  History,
  Info,
  Loader2,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  analyzeComplaintImage,
  getWasteCvServiceStatus,
  overrideWasteSeverity,
} from "@/lib/waste-analysis.functions";
import {
  buildExportReport,
  getWasteCategoryMeta,
  LOW_CONFIDENCE_THRESHOLD,
  WASTE_CATEGORIES,
  type SeverityLevel,
  type WasteAnalysisResult,
  type WasteDetectionItem,
} from "@/lib/waste-detection";
import { cn } from "@/lib/utils";

type ViewMode = "original" | "detected";

const SEVERITY_STYLE: Record<SeverityLevel, string> = {
  LOW: "bg-primary-soft text-primary ring-primary/25",
  MEDIUM: "bg-warning/20 text-warning-foreground ring-warning/40",
  HIGH: "bg-destructive/10 text-destructive ring-destructive/25",
};

const RECYCLABILITY_LABEL = {
  recyclable: "Recyclable",
  compostable: "Compostable",
  non_recyclable: "Non-recyclable",
  hazardous_special: "Special / E-waste",
  unknown: "Manual sort",
} as const;

export function AiWasteAnalysisPanel({
  complaintId,
  complaintCode,
  originalImageUrl,
}: {
  complaintId: string;
  complaintCode: string;
  originalImageUrl: string | null;
}) {
  const [history, setHistory] = useState<WasteAnalysisResult[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("original");
  const [hoveredDetectionId, setHoveredDetectionId] = useState<string | null>(null);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideLevel, setOverrideLevel] = useState<SeverityLevel | "">("");

  const statusQuery = useQuery({
    queryKey: ["waste-cv-status"],
    queryFn: () => getWasteCvServiceStatus(),
    staleTime: 60_000,
  });

  const active = useMemo(
    () => history.find((item) => item.id === selectedId) ?? history[0] ?? null,
    [history, selectedId],
  );

  const analyse = useMutation({
    mutationFn: () =>
      analyzeComplaintImage({
        data: {
          complaintId,
          confidenceThreshold: 0.25,
          iouThreshold: 0.45,
          runNumber: history.length + 1,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        setServiceNotice(res.message);
        toast.error(res.message);
        return;
      }
      setServiceNotice(null);
      setHistory((prev) => [res.analysis, ...prev]);
      setSelectedId(res.analysis.id);
      setViewMode("detected");
      setOverrideLevel("");
      setOverrideReason("");
      if (res.analysis.totalObjects === 0) {
        toast.info("Analysis complete — no detectable waste objects found.");
      } else {
        toast.success(`Analysis complete — ${res.analysis.totalObjects} objects detected.`);
      }
      if (res.analysis.persistenceNote) {
        toast.info(res.analysis.persistenceNote);
      }
    },
    onError: (err: Error) => {
      setServiceNotice(err.message);
      toast.error(err.message);
    },
  });

  const applyOverride = useMutation({
    mutationFn: async () => {
      if (!active || !overrideLevel) throw new Error("Choose a severity level first.");
      const res = await overrideWasteSeverity({
        data: {
          analysisId: active.id,
          severityOverride: overrideLevel,
          reason: overrideReason.trim() || undefined,
        },
      });
      if (!res.ok) throw new Error(res.message ?? "Could not override severity.");
      return { res, level: overrideLevel, reason: overrideReason.trim() || null };
    },
    onSuccess: ({ res, level, reason }) => {
      if (!active) return;
      setHistory((prev) =>
        prev.map((item) =>
          item.id === active.id
            ? { ...item, severityOverride: level, severityOverrideReason: reason }
            : item,
        ),
      );
      toast.success(res.persisted ? "Severity override saved." : (res.message ?? "Severity override applied."));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function exportReport() {
    if (!active) return;
    const payload = buildExportReport(active, complaintCode);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${complaintCode}-ai-waste-report-run${active.runNumber}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const cvStatus = statusQuery.data;
  const effectiveSeverity = active ? (active.severityOverride ?? active.severity.level) : null;

  return (
    <section className="surface overflow-hidden p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <ScanSearch className="size-4.5" />
            </span>
            <h2 className="text-lg font-semibold">AI Waste Detection</h2>
            <ServiceBadge status={cvStatus} loading={statusQuery.isLoading} />
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Object-level waste detection using YOLO and OpenCV. Authorized employees and administrators only.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {active ? (
            <Button type="button" variant="outline" size="sm" onClick={exportReport}>
              <Download />
              Export report
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={!originalImageUrl || analyse.isPending}
            onClick={() => analyse.mutate()}
            className="font-semibold tracking-wide"
          >
            {analyse.isPending ? (
              <Loader2 className="animate-spin" />
            ) : active ? (
              <RefreshCw />
            ) : (
              <Sparkles />
            )}
            {analyse.isPending
              ? "ANALYSING…"
              : active
                ? "REANALYSE IMAGE"
                : "ANALYSE IMAGE WITH AI"}
          </Button>
        </div>
      </div>

      {/* Honest status notice when service or checkpoint is missing */}
      {cvStatus && cvStatus.state !== "online" ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-dashed border-input bg-muted/50 p-4 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {cvStatus.state === "not_configured"
                ? "Inference service not connected yet"
                : cvStatus.state === "model_not_loaded"
                  ? "Inference service connected, but no trained model is loaded"
                  : "Inference service currently unreachable"}
            </p>
            <p className="text-muted-foreground">{cvStatus.message}</p>
            <p className="text-xs text-muted-foreground">
              No fake detections or fabricated confidence scores will ever be generated.
            </p>
          </div>
        </div>
      ) : null}

      {serviceNotice ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>{serviceNotice}</p>
        </div>
      ) : null}

      {/* Reanalysis history switcher */}
      {history.length > 1 ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-muted-foreground">
            <History className="size-3.5" />
            Analysis history:
          </span>
          {history.map((run) => (
            <button
              key={run.id}
              type="button"
              onClick={() => {
                setSelectedId(run.id);
                setOverrideLevel("");
                setOverrideReason("");
              }}
              className={cn(
                "rounded-full border px-3 py-1 font-medium transition-colors",
                run.id === active?.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card hover:bg-muted",
              )}
            >
              Run #{run.runNumber} · {format(new Date(run.analysedAt), "h:mm a")}
            </button>
          ))}
        </div>
      ) : null}

      {/* Image viewer with Original / AI Detected switcher */}
      {originalImageUrl && (active || analyse.isPending) ? (
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border bg-muted/50 p-1" role="tablist" aria-label="Image view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "original"}
                onClick={() => setViewMode("original")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                  viewMode === "original" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Eye className="size-3.5" />
                ORIGINAL IMAGE
              </button>
              <button
                type="button"
                role="tab"
                disabled={!active}
                aria-selected={viewMode === "detected"}
                onClick={() => setViewMode("detected")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50",
                  viewMode === "detected" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ScanSearch className="size-3.5" />
                AI DETECTED IMAGE
              </button>
            </div>
            {active ? (
              <p className="text-xs text-muted-foreground">
                Model: <span className="font-mono font-medium text-foreground">{active.modelName}</span> v{active.modelVersion} ·{" "}
                {active.modelArchitecture} · {Math.round(active.inferenceMs)} ms
              </p>
            ) : null}
          </div>

          <div className="relative overflow-hidden rounded-xl border bg-muted">
            {viewMode === "detected" && active ? (
              active.annotatedImageUrl ? (
                <img
                  src={active.annotatedImageUrl}
                  alt="AI annotated waste detection output"
                  className="max-h-[520px] w-full object-contain"
                />
              ) : (
                <DetectionOverlayImage
                  imageUrl={active.originalImageUrl ?? originalImageUrl}
                  detections={active.detections}
                  hoveredId={hoveredDetectionId}
                  onHover={setHoveredDetectionId}
                />
              )
            ) : (
              <img
                src={originalImageUrl}
                alt="Original complaint photograph"
                className="max-h-[520px] w-full object-contain"
              />
            )}

            {analyse.isPending ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/70 backdrop-blur-[2px]">
                <div className="h-0.5 w-full max-w-xs animate-pulse bg-primary" />
                <div className="flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm font-semibold shadow-sm">
                  <Loader2 className="size-4 animate-spin text-primary" />
                  Running object detection…
                </div>
              </div>
            ) : null}
          </div>

          {/* Interactive category legend */}
          <div className="flex flex-wrap gap-2 pt-1">
            {WASTE_CATEGORIES.map((cat) => (
              <span
                key={cat.id}
                className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
              >
                <span className="size-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                {cat.shortLabel}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* AI Waste Detection Report */}
      {active ? (
        <div className="mt-6 space-y-5 border-t pt-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-bold tracking-wide">AI WASTE DETECTION REPORT</h3>
              <p className="text-xs text-muted-foreground">
                Analysed {format(new Date(active.analysedAt), "d MMM yyyy, h:mm a")} · Run #{active.runNumber} · Confidence threshold{" "}
                {Math.round(active.confidenceThreshold * 100)}%
              </p>
            </div>
            <div className="rounded-lg bg-primary-soft px-3.5 py-2 text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">Total detected objects</p>
              <p className="font-display text-2xl font-bold tabular-nums text-primary">{active.totalObjects}</p>
            </div>
          </div>

          {active.totalObjects === 0 ? (
            <div className="flex items-start gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
              <div>
                <p className="font-semibold">No detectable waste objects found</p>
                <p className="mt-0.5 text-muted-foreground">
                  The model returned zero detections above the {Math.round(active.confidenceThreshold * 100)}% confidence threshold. Perform a manual check if waste is very small or poorly lit.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {active.categories.map((cat) => {
                const meta = getWasteCategoryMeta(cat.category);
                return (
                  <div key={cat.category} className="rounded-xl border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="size-3.5 shrink-0 rounded-full" style={{ backgroundColor: cat.color }} />
                        <div>
                          <p className="text-sm font-semibold">{meta.label}</p>
                          <p className="text-xs text-muted-foreground">
                            {cat.count} {cat.count === 1 ? "object" : "objects"} detected · {RECYCLABILITY_LABEL[meta.recyclability]}
                          </p>
                        </div>
                      </div>
                      <span className="font-display text-sm font-bold tabular-nums">{cat.percentage}%</span>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${Math.min(100, cat.percentage)}%`, backgroundColor: cat.color }}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        Avg confidence: <strong className="text-foreground">{Math.round(cat.avgConfidence * 100)}%</strong>
                      </span>
                      {cat.hasLowConfidence ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warning/20 px-2 py-0.5 font-medium text-warning-foreground">
                          <AlertTriangle className="size-3" />
                          Includes low confidence (&lt;{Math.round(LOW_CONFIDENCE_THRESHOLD * 100)}%)
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">{meta.binGuidance}</p>
                  </div>
                );
              })}
            </div>
          )}

          {active.hasLowConfidence ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs text-warning-foreground">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                One or more detections scored below {Math.round(LOW_CONFIDENCE_THRESHOLD * 100)}% confidence and are drawn with dashed outlines. Treat them as uncertain predictions pending human review.
              </p>
            </div>
          ) : null}

          {active.missingCategories.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Categories not covered by the current checkpoint ({active.missingCategories.length}):{" "}
              {active.missingCategories.map((id) => getWasteCategoryMeta(id).shortLabel).join(", ")}.
            </p>
          ) : null}

          {/* Waste Severity Assessment + Override */}
          <div className="rounded-xl border bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="size-4.5 text-foreground" />
                <h4 className="text-sm font-semibold">Waste Severity Recommendation</h4>
              </div>
              <div className="flex items-center gap-2">
                {effectiveSeverity ? (
                  <span
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-bold ring-1 ring-inset",
                      SEVERITY_STYLE[effectiveSeverity],
                    )}
                  >
                    {effectiveSeverity}
                  </span>
                ) : null}
                {active.severityOverride ? (
                  <span className="text-xs text-muted-foreground">(Overridden from {active.severity.level})</span>
                ) : null}
              </div>
            </div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {active.severity.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            {active.severityOverride && active.severityOverrideReason ? (
              <p className="mt-2 text-xs text-foreground">
                <span className="font-semibold">Staff override note:</span> {active.severityOverrideReason}
              </p>
            ) : null}
            <p className="mt-2 text-[11px] text-muted-foreground">{active.severity.disclaimer}</p>

            <div className="mt-4 grid gap-2 sm:grid-cols-[160px_minmax(0,1fr)_auto] sm:items-end">
              <div className="space-y-1">
                <Label htmlFor="severity-override" className="text-xs">
                  Override severity
                </Label>
                <Select
                  value={overrideLevel}
                  onValueChange={(v) => setOverrideLevel(v as SeverityLevel)}
                >
                  <SelectTrigger id="severity-override" className="h-9 bg-card">
                    <SelectValue placeholder="Choose level" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">LOW</SelectItem>
                    <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                    <SelectItem value="HIGH">HIGH</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="override-reason" className="text-xs">
                  Reason (optional)
                </Label>
                <Input
                  id="override-reason"
                  className="h-9 bg-card"
                  maxLength={500}
                  value={overrideReason}
                  placeholder="e.g. Blocking entrance corridor"
                  onChange={(e) => setOverrideReason(e.target.value)}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!overrideLevel || applyOverride.isPending}
                onClick={() => applyOverride.mutate()}
              >
                Save override
              </Button>
            </div>
          </div>

          {!active.persistedToDb && active.persistenceNote ? (
            <p className="text-xs text-muted-foreground">{active.persistenceNote}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ServiceBadge({
  status,
  loading,
}: {
  status: Awaited<ReturnType<typeof getWasteCvServiceStatus>> | undefined;
  loading: boolean;
}) {
  if (loading || !status) {
    return (
      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
        Checking service…
      </span>
    );
  }
  if (status.state === "online") {
    return (
      <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-semibold text-primary">
        Model online
      </span>
    );
  }
  if (status.state === "model_not_loaded") {
    return (
      <span className="rounded-full bg-warning/20 px-2.5 py-0.5 text-[11px] font-semibold text-warning-foreground">
        Model not loaded
      </span>
    );
  }
  if (status.state === "offline") {
    return (
      <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-[11px] font-semibold text-destructive">
        Service offline
      </span>
    );
  }
  return (
    <span className="rounded-full border border-dashed border-input px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
      Not connected yet
    </span>
  );
}

function DetectionOverlayImage({
  imageUrl,
  detections,
  hoveredId,
  onHover,
}: {
  imageUrl: string;
  detections: readonly WasteDetectionItem[];
  hoveredId: string | null;
  onHover: (id: string | null) => void;
}) {
  return (
    <div className="relative w-full">
      <img src={imageUrl} alt="Complaint photograph with AI detections" className="block max-h-[520px] w-full object-contain" />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 size-full"
        aria-label="Object detection overlay"
      >
        {detections.map((d) => {
          const meta = getWasteCategoryMeta(d.category);
          const [x1, y1, x2, y2] = d.bbox;
          const lowConf = d.confidence < LOW_CONFIDENCE_THRESHOLD;
          const isHovered = hoveredId === d.id;
          return (
            <g
              key={d.id}
              className="pointer-events-auto cursor-pointer"
              onMouseEnter={() => onHover(d.id)}
              onMouseLeave={() => onHover(null)}
            >
              {d.segmentation?.map((poly, idx) => (
                <polygon
                  key={idx}
                  points={poly.map(([px, py]) => `${px * 100},${py * 100}`).join(" ")}
                  fill={meta.color}
                  fillOpacity={isHovered ? 0.35 : 0.22}
                  stroke={meta.color}
                  strokeWidth={0.5}
                />
              ))}
              <rect
                x={x1 * 100}
                y={y1 * 100}
                width={Math.max(0.5, (x2 - x1) * 100)}
                height={Math.max(0.5, (y2 - y1) * 100)}
                fill="transparent"
                stroke={meta.color}
                strokeWidth={isHovered ? 0.9 : 0.6}
                strokeDasharray={lowConf ? "2 1.2" : undefined}
              />
              <title>
                {`${meta.shortLabel} (${d.rawLabel}) — ${Math.round(d.confidence * 100)}%${lowConf ? " (low confidence)" : ""}`}
              </title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
