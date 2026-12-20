import { useRef, useState } from "react";
import { createFileRoute, Link, notFound, useRouter } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  User,
} from "lucide-react";
import { toast } from "sonner";
import {
  OverdueBadge,
  PageLoading,
  Photo,
  StatusBadge,
  WasteCategory,
  RouteError,
} from "@/components/app/bits";
import { AiWasteAnalysisPanel } from "@/components/app/ai-waste-analysis";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/hooks/use-me";
import { supabase } from "@/integrations/supabase/client";
import { categoryLabel, formatLocation, isClosed, isOverdue, STATUS_META } from "@/lib/domain";
import { complaintQuery, employeesQuery, PHOTO_BUCKET, type Complaint } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/complaints/$complaintId")({
  head: () => ({
    meta: [{ title: "Complaint — Clean Connect" }, { name: "robots", content: "noindex" }],
  }),
  loader: async ({ context, params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.complaintId)) throw notFound();
    const data = await context.queryClient.ensureQueryData(complaintQuery(params.complaintId));
    if (!data) throw notFound();
  },
  pendingComponent: PageLoading,
  errorComponent: RouteError,
  notFoundComponent: () => (
    <div className="surface p-10 text-center">
      <h1 className="text-xl font-semibold">Complaint not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        It may have been removed, or the link is incorrect.
      </p>
      <Button asChild className="mt-5">
        <Link to="/feed">Back to the campus feed</Link>
      </Button>
    </div>
  ),
  component: ComplaintPage,
});

function useAction(complaintId: string, success: string) {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async (run: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await run();
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success(success);
      await queryClient.invalidateQueries();
      await router.invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
    scope: { id: complaintId },
  });
}

function ComplaintPage() {
  const { complaintId } = Route.useParams();
  const { data } = useSuspenseQuery(complaintQuery(complaintId));
  const { user, role } = useMe();
  if (!data) return null;
  const { complaint: c, history } = data;
  const report = c.images.filter((i) => i.kind === "report");
  const before = c.images.filter((i) => i.kind === "before");
  const after = c.images.filter((i) => i.kind === "after");
  const isAssignee = c.assigned_to === user.id;

  return (
    <div className="space-y-6">
      <Link
        to="/feed"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Campus feed
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-primary">{c.code}</p>
          <h1 className="text-2xl font-bold sm:text-3xl">{formatLocation(c)}</h1>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {isOverdue(c) ? <OverdueBadge /> : null}
          <StatusBadge status={c.status} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <section className="surface overflow-hidden">
            <Photo
              url={report[0]?.url}
              alt={`Reported waste at ${c.location_name}`}
              className="aspect-[4/3] w-full"
              eager
            />
            <div className="p-5">
              <h2 className="text-sm font-semibold text-muted-foreground">Description</h2>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{c.description}</p>
            </div>
          </section>

          {!c.limited && (role === "admin" || (role === "employee" && isAssignee)) && report.length > 0 ? (
            <AiWasteAnalysisPanel
              complaintId={c.id}
              complaintCode={c.code}
              originalImageUrl={report[0]?.url ?? null}
            />
          ) : null}

          {before.length > 0 || after.length > 0 ? (
            <section className="surface p-5">
              <h2 className="text-lg font-semibold">Before and after cleaning</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {[
                  { label: "Before", items: before },
                  { label: "After", items: after },
                ].map((g) => (
                  <div key={g.label}>
                    <p className="mb-2 text-sm font-semibold text-muted-foreground">{g.label}</p>
                    {g.items.length === 0 ? (
                      <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                        Not uploaded yet
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {g.items.map((i) => (
                          <Photo
                            key={i.id}
                            url={i.url}
                            alt={`${g.label} cleaning`}
                            className="aspect-[4/3] w-full rounded-lg"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {c.resolution_note ? (
                <p className="mt-4 rounded-lg bg-muted p-3 text-sm">
                  <span className="font-semibold">Employee note: </span>
                  {c.resolution_note}
                </p>
              ) : null}
            </section>
          ) : null}

          {c.limited ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
              The exact position, timeline and cleaning photos are visible to the reporter, the
              assigned employee and administrators.
            </p>
          ) : (
            <section className="surface p-5">
              <h2 className="text-lg font-semibold">Status timeline</h2>
              <ol className="mt-4 space-y-4 border-l-2 border-border pl-5">
                {history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -left-[27px] top-1 size-3 rounded-full bg-primary ring-4 ring-card" />
                    <p className="text-sm font-semibold">{STATUS_META[h.status].label}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(h.created_at), "d MMM yyyy, h:mm a")}
                    </p>
                    {h.note ? <p className="mt-1 text-sm text-muted-foreground">{h.note}</p> : null}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-6">
          {role === "admin" ? <AdminActions complaint={c} /> : null}
          {role === "employee" && isAssignee ? (
            <EmployeeActions complaint={c} userId={user.id} />
          ) : null}

          <section className="surface p-5">
            <h2 className="text-lg font-semibold">Details</h2>
            <p className="mt-1 text-sm text-muted-foreground">{STATUS_META[c.status].hint}</p>
            <dl className="mt-4 space-y-4 text-sm">
              <Detail icon={MapPin} label={categoryLabel(c.location_category, c.location_name)}>
                {formatLocation(c)}
                {c.limited ? null : c.latitude !== null && c.longitude !== null ? (
                  <a
                    href={`https://www.google.com/maps?q=${c.latitude},${c.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 flex items-center gap-1 font-mono text-xs font-medium text-primary hover:underline"
                  >
                    {c.latitude.toFixed(5)}, {c.longitude.toFixed(5)}
                    <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    No GPS position captured
                  </span>
                )}
              </Detail>
              <Detail icon={CalendarClock} label="Reported">
                {format(new Date(c.created_at), "d MMM yyyy, h:mm a")}
                <span className="block text-xs text-muted-foreground">
                  {isClosed(c.status)
                    ? c.resolved_at
                      ? `Resolved ${formatDistanceToNow(new Date(c.resolved_at), { addSuffix: true })}`
                      : null
                    : `Due ${formatDistanceToNow(new Date(c.due_at), { addSuffix: true })}`}
                </span>
              </Detail>
              <Detail icon={Building2} label="Assigned department">
                {c.department?.name ?? "Not assigned yet"}
              </Detail>
              {c.limited ? null : (
                <>
                  <Detail icon={User} label="Assigned employee">
                    {c.assignee?.full_name || (c.assigned_to ? "Assigned" : "Not assigned yet")}
                  </Detail>
                  <Detail icon={User} label="Reported by">
                    {c.reporter?.full_name || "A student"}
                  </Detail>
                </>
              )}
            </dl>
            <div className="mt-5 border-t pt-4">
              <p className="mb-2 text-sm font-semibold">Waste category</p>
              <WasteCategory value={c.waste_category} />
              {c.waste_category ? null : (
                <p className="mt-2 text-xs text-muted-foreground">
                  Automatic classification will appear here once the AI model is connected.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Detail({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof MapPin;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
      <Icon className="mt-0.5 size-4 text-primary" />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="font-medium">{children}</dd>
      </div>
    </div>
  );
}

function AdminActions({ complaint: c }: { complaint: Complaint }) {
  const { data: employees = [] } = useQuery(employeesQuery);
  const [employee, setEmployee] = useState(c.assigned_to ?? "");
  const [note, setNote] = useState("");
  const assign = useAction(c.id, "Complaint assigned");
  const verify = useAction(c.id, "Resolution verified");
  const sendBack = useAction(c.id, "Sent back to the employee");

  if (c.status === "verified") return null;

  if (c.status === "resolved") {
    return (
      <section className="surface border-primary/40 p-5">
        <h2 className="text-lg font-semibold">Verify this resolution</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Compare the before and after photos, then confirm or send it back.
        </p>
        <Label htmlFor="verify-note" className="mt-4 block">
          Note (optional)
        </Label>
        <Textarea
          id="verify-note"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1.5"
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            disabled={verify.isPending || sendBack.isPending}
            onClick={() =>
              verify.mutate(() =>
                supabase.rpc("verify_complaint", { _complaint: c.id, _approve: true, _note: note }),
              )
            }
          >
            Verify resolution
          </Button>
          <Button
            variant="outline"
            disabled={verify.isPending || sendBack.isPending}
            onClick={() =>
              sendBack.mutate(() =>
                supabase.rpc("verify_complaint", {
                  _complaint: c.id,
                  _approve: false,
                  _note: note,
                }),
              )
            }
          >
            Send back
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="surface border-primary/40 p-5">
      <h2 className="text-lg font-semibold">
        {c.assigned_to ? "Reassign" : "Assign to an employee"}
      </h2>
      {employees.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          There are no employees yet. Give someone the employee role under{" "}
          <Link to="/admin/people" className="font-semibold text-primary hover:underline">
            People &amp; roles
          </Link>
          .
        </p>
      ) : (
        <>
          <Label htmlFor="employee" className="mt-3 block">
            Employee
          </Label>
          <Select value={employee} onValueChange={setEmployee}>
            <SelectTrigger id="employee" className="mt-1.5">
              <SelectValue placeholder="Choose an employee" />
            </SelectTrigger>
            <SelectContent>
              {employees.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.full_name || "Unnamed"}
                  {e.department ? ` · ${e.department.name}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            className="mt-4"
            disabled={!employee || employee === c.assigned_to || assign.isPending}
            onClick={() =>
              assign.mutate(() =>
                supabase.rpc("assign_complaint", { _complaint: c.id, _employee: employee }),
              )
            }
          >
            {assign.isPending ? <Loader2 className="animate-spin" /> : null}
            Assign complaint
          </Button>
        </>
      )}
    </section>
  );
}

function EmployeeActions({ complaint: c, userId }: { complaint: Complaint; userId: string }) {
  const [note, setNote] = useState("");
  const beforeInput = useRef<HTMLInputElement>(null);
  const afterInput = useRef<HTMLInputElement>(null);
  const accept = useAction(c.id, "Complaint accepted");
  const resolve = useAction(c.id, "Marked as resolved");
  const upload = useAction(c.id, "Photo uploaded");
  const hasAfter = c.images.some((i) => i.kind === "after");

  function uploadPhoto(kind: "before" | "after", file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
      toast.error("Choose a photo of up to 10 MB.");
      return;
    }
    upload.mutate(async () => {
      const ext =
        (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `${userId}/${c.id}/${crypto.randomUUID()}.${ext}`;
      const stored = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, file, { contentType: file.type });
      if (stored.error) return { error: stored.error };
      return supabase.from("complaint_images").insert({ complaint_id: c.id, kind, path });
    });
  }

  if (c.status === "assigned") {
    return (
      <section className="surface border-primary/40 p-5">
        <h2 className="text-lg font-semibold">This complaint is assigned to you</h2>
        <p className="mt-1 text-sm text-muted-foreground">Accept it to start work.</p>
        <Button
          className="mt-4"
          disabled={accept.isPending}
          onClick={() =>
            accept.mutate(() => supabase.rpc("accept_complaint", { _complaint: c.id }))
          }
        >
          {accept.isPending ? <Loader2 className="animate-spin" /> : null}
          Accept complaint
        </Button>
      </section>
    );
  }

  if (c.status !== "in_progress") return null;

  return (
    <section className="surface border-primary/40 p-5">
      <h2 className="text-lg font-semibold">Update this complaint</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Upload a photo before and after cleaning, then mark it resolved.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <input
          ref={beforeInput}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Before cleaning photo"
          onChange={(e) => uploadPhoto("before", e.target.files?.[0])}
        />
        <input
          ref={afterInput}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="After cleaning photo"
          onChange={(e) => uploadPhoto("after", e.target.files?.[0])}
        />
        <Button
          variant="outline"
          disabled={upload.isPending}
          onClick={() => beforeInput.current?.click()}
        >
          <ImagePlus />
          Before photo
        </Button>
        <Button
          variant="outline"
          disabled={upload.isPending}
          onClick={() => afterInput.current?.click()}
        >
          <ImagePlus />
          After photo
        </Button>
      </div>
      <Label htmlFor="resolve-note" className="mt-4 block">
        Note (optional)
      </Label>
      <Textarea
        id="resolve-note"
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="mt-1.5"
      />
      <Button
        className="mt-4 w-full"
        disabled={!hasAfter || resolve.isPending}
        onClick={() =>
          resolve.mutate(() => supabase.rpc("resolve_complaint", { _complaint: c.id, _note: note }))
        }
      >
        {resolve.isPending ? <Loader2 className="animate-spin" /> : null}
        Mark as resolved
      </Button>
      {hasAfter ? null : (
        <p className="mt-2 text-xs text-muted-foreground">
          An after-cleaning photo is required first.
        </p>
      )}
    </section>
  );
}
