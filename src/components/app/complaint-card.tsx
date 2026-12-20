import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import {
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  Hourglass,
  MapPin,
  MessageCircle,
  Share2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { OverdueBadge, Photo, StatusBadge, WasteCategory } from "@/components/app/bits";
import { ComplaintCommentsSection } from "@/components/app/complaint-comments";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMe } from "@/hooks/use-me";
import {
  buildComplaintShareUrl,
  toggleComplaintSupport,
  type CommunityComplaint,
} from "@/lib/community";
import { categoryLabel, formatLocation, isOverdue } from "@/lib/domain";
import { feedStatusBucket } from "@/lib/feed";
import type { Complaint } from "@/lib/queries";
import { cn } from "@/lib/utils";

export function reportPhoto(c: Complaint) {
  return c.images.find((i) => i.kind === "report")?.url ?? null;
}

function toCommunityShape(c: Complaint | CommunityComplaint): CommunityComplaint {
  if ("afterImageUrl" in c) return c;
  return {
    ...c,
    afterImageUrl: c.images.find((i) => i.kind === "after")?.url ?? null,
    supportCount: 0,
    commentCount: 0,
    supportedByMe: false,
    supporters: [],
  };
}

export function ComplaintCard({
  complaint: raw,
  supportsAvailable = false,
  commentsAvailable = false,
}: {
  complaint: Complaint | CommunityComplaint;
  supportsAvailable?: boolean;
  commentsAvailable?: boolean;
}) {
  const c = toCommunityShape(raw);
  const { user } = useMe();
  const queryClient = useQueryClient();

  const [showComments, setShowComments] = useState(false);
  const [sameIssueOpen, setSameIssueOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; label: string } | null>(null);
  const [optimisticSupported, setOptimisticSupported] = useState<boolean | null>(null);
  const [optimisticDelta, setOptimisticDelta] = useState(0);

  const isSupported = optimisticSupported ?? c.supportedByMe;
  const supportCount = Math.max(0, c.supportCount + optimisticDelta);
  const beforeUrl = reportPhoto(c);
  const bucket = feedStatusBucket(c.status);
  const reporterDisplay = c.reporter?.full_name?.trim() || "Campus Member";
  const elapsed = formatDistanceToNow(new Date(c.created_at), { addSuffix: false });

  const supportMutation = useMutation({
    mutationFn: () =>
      toggleComplaintSupport({
        complaintId: c.id,
        userId: user.id,
        currentlySupported: isSupported,
      }),
    onMutate: () => {
      const next = !isSupported;
      setOptimisticSupported(next);
      setOptimisticDelta((d) => d + (next ? 1 : -1));
    },
    onSuccess: async (res) => {
      setOptimisticSupported(null);
      setOptimisticDelta(0);
      toast.success(res.supported ? "You supported this complaint" : "Support removed");
      await queryClient.invalidateQueries({ queryKey: ["community-feed"] });
    },
    onError: (e: Error) => {
      setOptimisticSupported(null);
      setOptimisticDelta(0);
      toast.error(e.message);
    },
  });

  async function shareLink() {
    const url = buildComplaintShareUrl(c.id);
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Complaint link copied to clipboard");
    } catch {
      toast.info(url);
    }
  }

  return (
    <>
      <article className="surface overflow-hidden rounded-2xl transition-shadow hover:shadow-lift">
        {/* HEADER */}
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold uppercase text-primary">
              {reporterDisplay.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{reporterDisplay}</p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {c.department ? <span>{c.department.name}</span> : null}
                {c.department ? <span aria-hidden="true">·</span> : null}
                <time dateTime={c.created_at} title={format(new Date(c.created_at), "d MMM yyyy, h:mm a")}>
                  {format(new Date(c.created_at), "d MMM yyyy, h:mm a")}
                </time>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-foreground/80">{c.code}</span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {isOverdue(c) ? <OverdueBadge /> : null}
            <StatusBadge status={c.status} />
          </div>
        </header>

        {/* BODY */}
        <div className="space-y-2.5 px-4 pb-3.5 sm:px-5">
          <p className="text-sm leading-relaxed text-foreground">{c.description}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft/70 px-2.5 py-1 font-medium text-primary">
              <MapPin className="size-3.5 shrink-0" />
              {categoryLabel(c.location_category, c.location_name)} · {formatLocation(c)}
            </span>
            <WasteCategory value={c.waste_category} />
          </div>
        </div>

        {/* SIDE-BY-SIDE BEFORE & AFTER IMAGE SECTION */}
        <div className="grid grid-cols-1 gap-1 bg-muted/40 p-1 sm:grid-cols-2">
          {/* LEFT: REPORTED IMAGE */}
          <div className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
            {beforeUrl ? (
              <button
                type="button"
                onClick={() => setLightbox({ url: beforeUrl, label: `REPORTED ISSUE · ${c.code}` })}
                className="block size-full cursor-zoom-in focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
                aria-label="View reported image full screen"
              >
                <Photo
                  url={beforeUrl}
                  alt={`Reported issue at ${c.location_name}`}
                  className="size-full transition-transform duration-300 group-hover:scale-[1.02]"
                />
              </button>
            ) : (
              <Photo url={null} alt="No reported photo" className="size-full" />
            )}
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-ink/80 px-2.5 py-1 text-[10px] font-bold tracking-wider text-ink-foreground backdrop-blur-sm">
              REPORTED ISSUE
            </span>
          </div>

          {/* RIGHT: AFTER CLEANING / AWAITING VERIFICATION / YET TO BE RESOLVED */}
          <div className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
            {bucket === "resolved" ? (
              <>
                {c.afterImageUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({ url: c.afterImageUrl!, label: `AFTER CLEANING · ${c.code}` })
                    }
                    className="block size-full cursor-zoom-in focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
                    aria-label="View resolution image full screen"
                  >
                    <Photo
                      url={c.afterImageUrl}
                      alt={`After cleaning at ${c.location_name}`}
                      className="size-full transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  </button>
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-2 bg-primary-soft/60 px-4 text-center">
                    <span className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <CheckCircle2 className="size-5" />
                    </span>
                    <p className="text-xs font-bold tracking-wide text-primary">RESOLVED &amp; VERIFIED</p>
                    <p className="text-[11px] text-muted-foreground">
                      Resolution photo is currently visible to complaint participants and admins.
                    </p>
                  </div>
                )}
                <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-primary px-2.5 py-1 text-[10px] font-bold tracking-wider text-primary-foreground shadow-sm">
                  AFTER CLEANING
                </span>
                <span className="pointer-events-none absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[10px] font-bold tracking-wider text-primary-foreground shadow-sm">
                  <CheckCircle2 className="size-3" />
                  RESOLVED
                </span>
              </>
            ) : bucket === "awaiting_verification" ? (
              <>
                {c.afterImageUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({
                        url: c.afterImageUrl!,
                        label: `AWAITING VERIFICATION · ${c.code}`,
                      })
                    }
                    className="block size-full cursor-zoom-in focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
                    aria-label="View unverified resolution image full screen"
                  >
                    <Photo
                      url={c.afterImageUrl}
                      alt={`Cleaning submitted at ${c.location_name}`}
                      className="size-full transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  </button>
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-2 bg-warning/10 px-4 text-center">
                    <span className="flex size-11 items-center justify-center rounded-full bg-warning/25 text-warning-foreground">
                      <Hourglass className="size-5" />
                    </span>
                    <p className="text-xs font-bold tracking-wide text-warning-foreground">
                      AWAITING VERIFICATION
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Cleaning photo submitted and pending administrator approval.
                    </p>
                  </div>
                )}
                <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-warning px-2.5 py-1 text-[10px] font-bold tracking-wider text-warning-foreground shadow-sm">
                  AWAITING VERIFICATION
                </span>
              </>
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-2.5 border-2 border-dashed border-primary/25 bg-gradient-to-br from-primary-soft/50 via-card to-muted/60 px-4 text-center">
                <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <Clock className="size-5" />
                </span>
                <p className="text-xs font-bold tracking-[0.12em] text-foreground">
                  YET TO BE RESOLVED
                </p>
                <StatusBadge status={c.status} />
                <p className="text-[11px] font-medium text-muted-foreground">
                  Open for {elapsed}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* INTERACTION BAR */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={supportMutation.isPending}
              onClick={() => supportMutation.mutate()}
              className={cn(
                "gap-1.5 font-semibold",
                isSupported
                  ? "bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 hover:text-rose-700"
                  : "text-muted-foreground hover:text-rose-600",
              )}
              title={
                supportsAvailable
                  ? "Support this complaint"
                  : "Apply community_feed_db_migration.md to enable live supports"
              }
            >
              <Heart className={cn("size-4", isSupported && "fill-current")} />
              <span>SUPPORT{supportsAvailable ? ` (${supportCount})` : ""}</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowComments((v) => !v)}
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <MessageCircle className="size-4" />
              <span>Comments{commentsAvailable ? ` (${c.commentCount})` : ""}</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={shareLink}
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <Share2 className="size-4" />
              <span className="hidden sm:inline">Share</span>
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            {bucket !== "resolved" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSameIssueOpen(true)}
                className="border-primary/30 text-xs font-semibold text-primary hover:bg-primary-soft/60"
              >
                Report same issue?
              </Button>
            ) : null}
            <Button asChild variant="ghost" size="sm" className="gap-1 text-xs font-semibold">
              <Link to="/complaints/$complaintId" params={{ complaintId: c.id }}>
                Details
                <ExternalLink className="size-3.5" />
              </Link>
            </Button>
          </div>
        </div>

        {/* FOOTER */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground sm:px-5">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <strong className="text-foreground">{supportsAvailable ? supportCount : "—"}</strong>{" "}
              {supportCount === 1 ? "support" : "supports"}
            </span>
            <span>
              <strong className="text-foreground">{commentsAvailable ? c.commentCount : "—"}</strong>{" "}
              {c.commentCount === 1 ? "comment" : "comments"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {c.assignee?.full_name ? (
              <span className="inline-flex items-center gap-1">
                <User className="size-3" />
                {c.assignee.full_name}
              </span>
            ) : null}
          </div>
        </footer>

        {/* INLINE COMMENT SECTION */}
        {showComments ? (
          <ComplaintCommentsSection
            complaintId={c.id}
            commentsAvailable={commentsAvailable}
          />
        ) : null}
      </article>

      {/* FULL-SCREEN IMAGE LIGHTBOX */}
      <Dialog open={Boolean(lightbox)} onOpenChange={(open) => !open && setLightbox(null)}>
        <DialogContent className="max-w-4xl border-0 bg-ink/95 p-2 text-ink-foreground sm:p-4">
          <DialogHeader className="px-2 pb-1">
            <DialogTitle className="text-sm font-bold tracking-wider text-ink-foreground">
              {lightbox?.label}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Full screen complaint photograph
            </DialogDescription>
          </DialogHeader>
          {lightbox ? (
            <img
              src={lightbox.url}
              alt={lightbox.label}
              className="max-h-[78vh] w-full rounded-lg object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* REPORT SAME ISSUE MODAL */}
      <Dialog open={sameIssueOpen} onOpenChange={setSameIssueOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Already reported here</DialogTitle>
            <DialogDescription>
              This issue is already being tracked under <strong className="font-mono text-foreground">{c.code}</strong> at{" "}
              <strong>{formatLocation(c)}</strong>. Instead of submitting a duplicate complaint, you can support this one so campus staff know more students noticed it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSameIssueOpen(false)}
              asChild
            >
              <Link to="/report">Submit a different issue</Link>
            </Button>
            <Button
              type="button"
              disabled={supportMutation.isPending}
              onClick={() => {
                if (!isSupported) supportMutation.mutate();
                setSameIssueOpen(false);
              }}
            >
              <Heart className={cn("size-4", isSupported && "fill-current")} />
              {isSupported ? "Already supported" : "Support existing complaint"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ComplaintRow({ complaint: c }: { complaint: Complaint }) {
  return (
    <Link
      to="/complaints/$complaintId"
      params={{ complaintId: c.id }}
      className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg p-2.5 transition-colors hover:bg-muted/70 focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring sm:grid-cols-[auto_minmax(0,1fr)_auto]"
    >
      <Photo url={reportPhoto(c)} alt="" className="size-14 shrink-0 rounded-lg" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{formatLocation(c)}</p>
        <p className="truncate text-xs text-muted-foreground">
          <span className="font-mono">{c.code}</span> ·{" "}
          {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}
        </p>
      </div>
      <div className="col-span-2 flex flex-wrap gap-1.5 sm:col-span-1 sm:justify-end">
        {isOverdue(c) ? <OverdueBadge /> : null}
        <StatusBadge status={c.status} />
      </div>
    </Link>
  );
}
