// Pure helpers for the Community Feed: filtering, sorting, status labels,
// duplicate-complaint detection, and basic spam throttling. No network calls here.
import { categoryLabel, type ComplaintStatus, type LocationCategory } from "@/lib/domain";

export type FeedFilter =
  | "all"
  | "yet_to_be_resolved"
  | "in_progress"
  | "awaiting_verification"
  | "resolved"
  | "most_supported"
  | "recently_reported";

export type FeedSort = "newest" | "oldest" | "most_supported";

export interface FeedItemLike {
  id: string;
  code: string;
  description: string;
  location_category: LocationCategory;
  location_name: string;
  floor: string | null;
  room: string | null;
  area_detail: string | null;
  status: ComplaintStatus;
  waste_category: string | null;
  created_at: string;
  resolved_at: string | null;
  department: { name: string } | null;
  supportCount?: number;
}

export const FEED_FILTERS: readonly { value: FeedFilter; label: string }[] = [
  { value: "all", label: "All Complaints" },
  { value: "yet_to_be_resolved", label: "Yet to Be Resolved" },
  { value: "in_progress", label: "In Progress" },
  { value: "awaiting_verification", label: "Awaiting Verification" },
  { value: "resolved", label: "Resolved" },
  { value: "most_supported", label: "Most Supported" },
  { value: "recently_reported", label: "Recently Reported" },
];

export const FEED_SORTS: readonly { value: FeedSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "most_supported", label: "Most supported" },
];

/** Maps complaint status to the community feed display bucket. */
export function feedStatusBucket(
  status: ComplaintStatus,
): "yet_to_be_resolved" | "in_progress" | "awaiting_verification" | "resolved" {
  switch (status) {
    case "submitted":
    case "assigned":
      return "yet_to_be_resolved";
    case "in_progress":
      return "in_progress";
    case "resolved":
      return "awaiting_verification";
    case "verified":
      return "resolved";
  }
}

export function feedStatusLabel(status: ComplaintStatus): string {
  switch (feedStatusBucket(status)) {
    case "yet_to_be_resolved":
      return "YET TO BE RESOLVED";
    case "in_progress":
      return "IN PROGRESS";
    case "awaiting_verification":
      return "AWAITING VERIFICATION";
    case "resolved":
      return "RESOLVED";
  }
}

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function filterAndSortFeed<T extends FeedItemLike>(
  items: readonly T[],
  options: {
    filter: FeedFilter;
    search: string;
    sort: FeedSort;
    now?: Date;
  },
): T[] {
  const nowMs = (options.now ?? new Date()).getTime();
  const q = options.search.trim().toLowerCase();

  let result = items.filter((item) => {
    const bucket = feedStatusBucket(item.status);
    switch (options.filter) {
      case "yet_to_be_resolved":
        if (bucket !== "yet_to_be_resolved") return false;
        break;
      case "in_progress":
        if (bucket !== "in_progress") return false;
        break;
      case "awaiting_verification":
        if (bucket !== "awaiting_verification") return false;
        break;
      case "resolved":
        if (bucket !== "resolved") return false;
        break;
      case "recently_reported":
        if (nowMs - new Date(item.created_at).getTime() > RECENT_WINDOW_MS) return false;
        break;
      case "all":
      case "most_supported":
      default:
        break;
    }

    if (!q) return true;
    const haystack = [
      item.code,
      item.department?.name ?? "",
      categoryLabel(item.location_category, item.location_name),
      item.location_name,
      item.area_detail ?? "",
      item.room ?? "",
      item.waste_category ?? "",
      item.description,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  const effectiveSort: FeedSort =
    options.filter === "most_supported" ? "most_supported" : options.sort;

  result = [...result].sort((a, b) => {
    if (effectiveSort === "most_supported") {
      const diff = (b.supportCount ?? 0) - (a.supportCount ?? 0);
      if (diff !== 0) return diff;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    }
    if (effectiveSort === "oldest") {
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  return result;
}

/**
 * Identifies unresolved existing complaints at the same location so students can support
 * an existing report instead of accidentally creating a duplicate. Never blocks submission.
 */
export function findPotentialDuplicates<T extends FeedItemLike>(
  items: readonly T[],
  candidate: {
    location_category: LocationCategory;
    location_name: string;
    room: string | null;
    area_detail: string | null;
  },
): T[] {
  const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const cName = norm(candidate.location_name);
  const cRoom = norm(candidate.room);
  const cArea = norm(candidate.area_detail);

  return items
    .filter((item) => {
      if (item.status === "verified") return false;
      if (item.location_category !== candidate.location_category) return false;
      if (norm(item.location_name) !== cName) return false;
      // Narrow match when a room or location type is provided
      if (cRoom && norm(item.room) && norm(item.room) !== cRoom) return false;
      if (cArea && norm(item.area_detail) && norm(item.area_detail) !== cArea) return false;
      return true;
    })
    .slice(0, 3);
}

/** Basic client-side spam guard: prevents sending more than 1 comment per 3s or 5 per minute. */
export function canPostCommentNow(recentTimestampsMs: readonly number[], nowMs: number = Date.now()): {
  allowed: boolean;
  reason?: string;
} {
  const withinCooldown = recentTimestampsMs.some((t) => nowMs - t < 3000);
  if (withinCooldown) {
    return { allowed: false, reason: "Please wait a moment before posting another comment." };
  }
  const withinMinute = recentTimestampsMs.filter((t) => nowMs - t < 60_000);
  if (withinMinute.length >= 5) {
    return { allowed: false, reason: "Comment rate limit reached. Try again in a minute." };
  }
  return { allowed: true };
}
