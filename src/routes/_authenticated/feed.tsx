import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Newspaper, PlusCircle, Search, X } from "lucide-react";
import { EmptyState, PageHeader, PageLoading, RouteError } from "@/components/app/bits";
import { ComplaintCard } from "@/components/app/complaint-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMe } from "@/hooks/use-me";
import { communityFeedQuery } from "@/lib/community";
import {
  FEED_FILTERS,
  FEED_SORTS,
  feedStatusBucket,
  filterAndSortFeed,
  type FeedFilter,
  type FeedSort,
} from "@/lib/feed";
import { cn } from "@/lib/utils";

const PAGE = 20;

export const Route = createFileRoute("/_authenticated/feed")({
  head: () => ({
    meta: [{ title: "Campus Cleanliness Community — Clean Connect" }, { name: "robots", content: "noindex" }],
  }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(communityFeedQuery(context.user.id, PAGE)),
  pendingComponent: PageLoading,
  errorComponent: RouteError,
  notFoundComponent: () => <p>Not found.</p>,
  component: FeedPage,
});

function FeedPage() {
  const { user, role } = useMe();
  const [limit, setLimit] = useState(PAGE);
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<FeedSort>("newest");

  const { data, isFetching } = useQuery({
    ...communityFeedQuery(user.id, limit),
    placeholderData: keepPreviousData,
  });

  const rawItems = data?.items ?? [];
  const supportsAvailable = data?.supportsAvailable ?? true;
  const commentsAvailable = data?.commentsAvailable ?? true;
  const storageMode = data?.storageMode ?? "supabase";

  const counts = useMemo(() => {
    let yet = 0;
    let progress = 0;
    let awaiting = 0;
    let resolved = 0;
    for (const item of rawItems) {
      const b = feedStatusBucket(item.status);
      if (b === "yet_to_be_resolved") yet += 1;
      else if (b === "in_progress") progress += 1;
      else if (b === "awaiting_verification") awaiting += 1;
      else resolved += 1;
    }
    return { total: rawItems.length, yet, progress, awaiting, resolved };
  }, [rawItems]);

  const filtered = useMemo(
    () => filterAndSortFeed(rawItems, { filter, search, sort }),
    [rawItems, filter, search, sort],
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Campus Cleanliness Community"
        description="Track reported issues side by side with verified cleanups, support duplicates, and join the discussion."
      >
        {role === "student" ? (
          <Button asChild size="sm">
            <Link to="/report">
              <PlusCircle />
              Report an issue
            </Link>
          </Button>
        ) : null}
      </PageHeader>

      {/* Live summary strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[
          { label: "Total", value: counts.total, tone: "text-foreground" },
          { label: "Yet to resolve", value: counts.yet, tone: "text-muted-foreground" },
          { label: "In progress", value: counts.progress, tone: "text-warning-foreground" },
          { label: "Awaiting review", value: counts.awaiting, tone: "text-amber-600" },
          { label: "Resolved", value: counts.resolved, tone: "text-primary" },
        ].map((stat) => (
          <div key={stat.label} className="surface rounded-xl px-3.5 py-2.5 text-center">
            <p className={cn("font-display text-xl font-bold tabular-nums", stat.tone)}>
              {stat.value}
            </p>
            <p className="text-[11px] font-medium text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* Search + Sort bar */}
      <div className="surface space-y-3 rounded-2xl p-4">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by complaint ID, department, location, or waste category…"
              className="pl-9 pr-8"
              aria-label="Search community feed"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <Select value={sort} onValueChange={(v) => setSort(v as FeedSort)}>
            <SelectTrigger className="w-full sm:w-44" aria-label="Sort complaints">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              {FEED_SORTS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* 7 Filter Pills */}
        <nav className="flex flex-wrap gap-1.5" aria-label="Filter community complaints">
          {FEED_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring",
                filter === f.value
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary-soft/50 hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Feed stream */}
      {rawItems.length === 0 ? (
        <EmptyState
          icon={Newspaper}
          title="No reports yet"
          text="Reported issues will show up here for everyone on campus to follow."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching complaints"
          text="Try clearing your search or choosing a different status filter."
        >
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setFilter("all");
              setSearch("");
              setSort("newest");
            }}
          >
            Reset filters
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-5">
          {filtered.map((c) => (
            <ComplaintCard
              key={c.id}
              complaint={c}
              supportsAvailable={supportsAvailable}
              commentsAvailable={commentsAvailable}
            />
          ))}
          {rawItems.length >= limit ? (
            <div className="flex justify-center pt-2">
              <Button variant="outline" disabled={isFetching} onClick={() => setLimit((l) => l + PAGE)}>
                {isFetching ? "Loading…" : "Show more complaints"}
              </Button>
            </div>
          ) : null}
          {storageMode === "local_sqlite" ? (
            <p className="pt-1 text-center text-[11px] text-muted-foreground">
              Supports and comments are stored in the local community SQLite database until the Supabase tables are added in Lovable.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
