import { describe, expect, it } from "vitest";
import {
  canPostCommentNow,
  feedStatusBucket,
  feedStatusLabel,
  filterAndSortFeed,
  findPotentialDuplicates,
  type FeedItemLike,
} from "@/lib/feed";

const now = new Date("2026-12-20T12:00:00Z");

const items: FeedItemLike[] = [
  {
    id: "1",
    code: "CC-2026-00001",
    description: "Plastic bottles near ECE lab",
    location_category: "department",
    location_name: "ECE",
    floor: null,
    room: "204",
    area_detail: "Lab",
    status: "submitted",
    waste_category: "Plastic",
    created_at: "2026-12-19T12:00:00Z",
    resolved_at: null,
    department: { name: "Housekeeping" },
    supportCount: 12,
  },
  {
    id: "2",
    code: "CC-2026-00002",
    description: "Overflowing bin in canteen",
    location_category: "canteen",
    location_name: "Canteen",
    floor: null,
    room: null,
    area_detail: null,
    status: "in_progress",
    waste_category: "Organic",
    created_at: "2026-12-20T08:00:00Z",
    resolved_at: null,
    department: { name: "Canteen Services" },
    supportCount: 4,
  },
  {
    id: "3",
    code: "CC-2026-00003",
    description: "Cleaned hostel room waste",
    location_category: "hostel",
    location_name: "Kalpavrushka",
    floor: null,
    room: "108",
    area_detail: null,
    status: "resolved",
    waste_category: "Paper",
    created_at: "2026-12-01T08:00:00Z",
    resolved_at: "2026-12-02T08:00:00Z",
    department: { name: "Hostel Maintenance" },
    supportCount: 7,
  },
  {
    id: "4",
    code: "CC-2026-00004",
    description: "Parking area swept and verified",
    location_category: "parking",
    location_name: "Parking",
    floor: null,
    room: null,
    area_detail: null,
    status: "verified",
    waste_category: "Mixed",
    created_at: "2026-11-28T08:00:00Z",
    resolved_at: "2026-11-29T08:00:00Z",
    department: { name: "Estate & Security" },
    supportCount: 2,
  },
];

describe("feedStatusBucket & feedStatusLabel", () => {
  it("maps unverified employee resolution to awaiting_verification, not resolved", () => {
    expect(feedStatusBucket("submitted")).toBe("yet_to_be_resolved");
    expect(feedStatusBucket("assigned")).toBe("yet_to_be_resolved");
    expect(feedStatusBucket("in_progress")).toBe("in_progress");
    expect(feedStatusBucket("resolved")).toBe("awaiting_verification");
    expect(feedStatusLabel("resolved")).toBe("AWAITING VERIFICATION");
    expect(feedStatusBucket("verified")).toBe("resolved");
    expect(feedStatusLabel("verified")).toBe("RESOLVED");
  });
});

describe("filterAndSortFeed", () => {
  it("filters by every required status bucket", () => {
    expect(filterAndSortFeed(items, { filter: "yet_to_be_resolved", search: "", sort: "newest", now }).map((i) => i.id)).toEqual(["1"]);
    expect(filterAndSortFeed(items, { filter: "in_progress", search: "", sort: "newest", now }).map((i) => i.id)).toEqual(["2"]);
    expect(filterAndSortFeed(items, { filter: "awaiting_verification", search: "", sort: "newest", now }).map((i) => i.id)).toEqual(["3"]);
    expect(filterAndSortFeed(items, { filter: "resolved", search: "", sort: "newest", now }).map((i) => i.id)).toEqual(["4"]);
    expect(filterAndSortFeed(items, { filter: "recently_reported", search: "", sort: "newest", now }).map((i) => i.id)).toEqual(["2", "1"]);
  });

  it("sorts by most supported, newest, and oldest", () => {
    expect(filterAndSortFeed(items, { filter: "most_supported", search: "", sort: "newest", now }).map((i) => i.id)).toEqual(["1", "3", "2", "4"]);
    expect(filterAndSortFeed(items, { filter: "all", search: "", sort: "oldest", now }).map((i) => i.id)).toEqual(["4", "3", "1", "2"]);
  });

  it("searches by complaint ID, department, location, and waste category", () => {
    expect(filterAndSortFeed(items, { filter: "all", search: "CC-2026-00002", sort: "newest", now }).map((i) => i.id)).toEqual(["2"]);
    expect(filterAndSortFeed(items, { filter: "all", search: "Hostel Maintenance", sort: "newest", now }).map((i) => i.id)).toEqual(["3"]);
    expect(filterAndSortFeed(items, { filter: "all", search: "ECE", sort: "newest", now }).map((i) => i.id)).toEqual(["1"]);
    expect(filterAndSortFeed(items, { filter: "all", search: "Plastic", sort: "newest", now }).map((i) => i.id)).toEqual(["1"]);
  });
});

describe("findPotentialDuplicates", () => {
  it("matches unresolved complaints at the same location and ignores verified ones", () => {
    const matches = findPotentialDuplicates(items, {
      location_category: "department",
      location_name: "ECE",
      room: "204",
      area_detail: "Lab",
    });
    expect(matches.map((m) => m.id)).toEqual(["1"]);

    const verifiedOnly = findPotentialDuplicates(items, {
      location_category: "parking",
      location_name: "Parking",
      room: null,
      area_detail: null,
    });
    expect(verifiedOnly).toEqual([]);
  });

  it("excludes non-matching room numbers within the same department", () => {
    const matches = findPotentialDuplicates(items, {
      location_category: "department",
      location_name: "ECE",
      room: "999",
      area_detail: "Lab",
    });
    expect(matches).toEqual([]);
  });
});

describe("canPostCommentNow", () => {
  it("enforces cooldown and per-minute rate limit", () => {
    expect(canPostCommentNow([], 100_000).allowed).toBe(true);
    expect(canPostCommentNow([98_500], 100_000).allowed).toBe(false);
    expect(canPostCommentNow([50_000, 60_000, 70_000, 80_000, 90_000], 100_000).allowed).toBe(false);
    expect(canPostCommentNow([10_000, 60_000], 100_000).allowed).toBe(true);
  });
});
