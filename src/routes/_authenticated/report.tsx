import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BedDouble,
  Building2,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Crosshair,
  Heart,
  Loader2,
  MapPin,
  Theater,
  Trophy,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, PageLoading, Photo, RouteError, StatusBadge } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/hooks/use-me";
import { supabase } from "@/integrations/supabase/client";
import { communityFeedQuery, toggleComplaintSupport } from "@/lib/community";
import {
  buildComplaintLocationPayload,
  DEPARTMENT_LOCATION_TYPES,
  DEPARTMENT_OPTIONS,
  formatLocation,
  HOSTEL_OPTIONS,
  LOCATION_CATEGORIES,
  PLAYGROUND_OPTIONS,
  type ReportLocationCategory,
} from "@/lib/domain";
import { findPotentialDuplicates } from "@/lib/feed";
import { PHOTO_BUCKET } from "@/lib/queries";
import { cn } from "@/lib/utils";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

const CATEGORY_ICON: Record<ReportLocationCategory, LucideIcon> = {
  department: Building2,
  hostel: BedDouble,
  playground: Trophy,
  canteen: UtensilsCrossed,
  auditorium: Theater,
  parking: Car,
};

export const Route = createFileRoute("/_authenticated/report")({
  head: () => ({ meta: [{ title: "Report an issue — Clean Connect" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: PageLoading,
  errorComponent: RouteError,
  notFoundComponent: () => <p>Not found.</p>,
  component: ReportPage,
});

function Step({
  n,
  title,
  done,
  optional,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="surface p-5 sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors",
            done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {done ? <Check className="size-4" /> : n}
        </span>
        <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
          <span>
            <span className="text-muted-foreground">Step {n}.</span> {title}
          </span>
          {optional ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              Optional
            </span>
          ) : null}
        </h2>
      </div>
      {children}
    </section>
  );
}

interface Gps {
  latitude: number;
  longitude: number;
  accuracy: number;
}

function ReportPage() {
  const { user } = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();

  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [category, setCategory] = useState<ReportLocationCategory | "">("");
  const [department, setDepartment] = useState("");
  const [locationType, setLocationType] = useState("");
  const [hostel, setHostel] = useState("");
  const [playgroundLocation, setPlaygroundLocation] = useState("");
  const [room, setRoom] = useState("");
  const [gps, setGps] = useState<Gps | null>(null);
  const [gpsState, setGpsState] = useState<"idle" | "locating" | "failed">("idle");
  const [description, setDescription] = useState("");
  const [submitted, setSubmitted] = useState<{ id: string; code: string } | null>(null);
  const [dismissDuplicatesForKey, setDismissDuplicatesForKey] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const config = LOCATION_CATEGORIES.find((c) => c.value === category);
  const locationPayload = buildComplaintLocationPayload({
    category,
    department,
    locationType,
    hostel,
    playgroundLocation,
    room,
  });

  const locationKey = locationPayload
    ? `${locationPayload.location_category}|${locationPayload.location_name}|${locationPayload.area_detail ?? ""}|${locationPayload.room ?? ""}`
    : "";

  const existingFeed = useQuery({
    ...communityFeedQuery(user.id, 100),
    enabled: Boolean(locationPayload),
    staleTime: 60_000,
  });

  const potentialDuplicates = useMemo(() => {
    if (!locationPayload || !existingFeed.data?.items) return [];
    return findPotentialDuplicates(existingFeed.data.items, locationPayload);
  }, [locationPayload, existingFeed.data?.items]);

  const showDuplicateNotice =
    Boolean(locationPayload) &&
    potentialDuplicates.length > 0 &&
    dismissDuplicatesForKey !== locationKey;

  const supportExisting = useMutation({
    mutationFn: ({ complaintId, currentlySupported }: { complaintId: string; currentlySupported: boolean }) =>
      toggleComplaintSupport({ complaintId, userId: user.id, currentlySupported }),
    onSuccess: async (res) => {
      toast.success(res.supported ? "Supported existing complaint" : "Support removed");
      await queryClient.invalidateQueries({ queryKey: ["community-feed"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function selectCategory(next: ReportLocationCategory) {
    setCategory(next);
    setDepartment("");
    setLocationType("");
    setHostel("");
    setPlaygroundLocation("");
    setRoom("");
  }

  function pickFile(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith("image/")) return void toast.error("Please choose a photo.");
    if (f.size > MAX_PHOTO_BYTES) return void toast.error("That photo is larger than 10 MB.");
    setFile(f);
  }

  function locate() {
    if (!("geolocation" in navigator)) {
      setGpsState("failed");
      return;
    }
    setGpsState("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setGpsState("idle");
      },
      () => setGpsState("failed"),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  const submit = useMutation({
    mutationFn: async () => {
      if (!file || !locationPayload) throw new Error("Add a photo and complete the location details first.");
      const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const upload = await supabase.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type });
      if (upload.error) throw new Error(`The photo could not be uploaded: ${upload.error.message}`);

      const { data, error } = await supabase
        .from("complaints")
        .insert({
          description: description.trim(),
          location_category: locationPayload.location_category,
          location_name: locationPayload.location_name,
          floor: locationPayload.floor,
          room: locationPayload.room,
          area_detail: locationPayload.area_detail,
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          gps_accuracy_m: gps ? Math.round(gps.accuracy) : null,
        })
        .select("id, code")
        .single();
      if (error) throw new Error(error.message);

      const image = await supabase.from("complaint_images").insert({ complaint_id: data.id, kind: "report", path });
      if (image.error) throw new Error(`The report was saved, but its photo was not attached: ${image.error.message}`);
      return data;
    },
    onSuccess: async (data) => {
      setSubmitted(data);
      await queryClient.invalidateQueries();
      await router.invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const ready = Boolean(file && locationPayload && description.trim().length >= 5);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (ready && !submit.isPending) submit.mutate();
  }

  if (submitted) {
    return (
      <div className="surface rise mx-auto max-w-lg p-8 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <CheckCircle2 className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-bold">Report submitted</h1>
        <p className="mt-2 text-sm text-muted-foreground">Your complaint ID is</p>
        <p className="mt-1 font-mono text-2xl font-semibold text-primary">{submitted.code}</p>
        <p className="mt-3 text-sm text-muted-foreground">You earned 10 activity points. Thank you for keeping the campus clean.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link to="/complaints/$complaintId" params={{ complaintId: submitted.id }}>
              Track this complaint
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Report an issue" description="Six quick steps. A clear photo and an exact location get it cleaned faster." />

      <Step n={1} title="Upload a photograph of the waste" done={Boolean(file)}>
        <input
          ref={fileInput}
          id="photo"
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Photograph of the waste"
          onChange={(e) => pickFile(e.target.files?.[0])}
        />
        {preview ? (
          <div className="relative overflow-hidden rounded-xl border">
            <img src={preview} alt="Selected photograph" className="max-h-80 w-full object-cover" />
            <Button
              type="button"
              size="icon"
              variant="secondary"
              className="absolute right-3 top-3 shadow-sm"
              aria-label="Remove photo"
              onClick={() => {
                setFile(null);
                if (fileInput.current) fileInput.current.value = "";
              }}
            >
              <X />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-input px-6 py-10 text-center transition-colors hover:border-primary hover:bg-primary-soft/50 focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Camera className="size-5" />
            </span>
            <span className="text-sm font-semibold">Take or choose a photo</span>
            <span className="text-xs text-muted-foreground">JPG or PNG, up to 10 MB</span>
          </button>
        )}
      </Step>

      <Step n={2} title="Select the location category" done={Boolean(category)}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Location category">
          {LOCATION_CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICON[c.value];
            const selected = category === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => selectCategory(c.value)}
                className={cn(
                  "group relative flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-all focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring",
                  selected
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "bg-card hover:-translate-y-0.5 hover:border-primary hover:bg-primary-soft/50 hover:shadow-sm",
                )}
              >
                <span
                  className={cn(
                    "flex size-10 items-center justify-center rounded-lg transition-colors",
                    selected ? "bg-primary-foreground/15 text-primary-foreground" : "bg-primary-soft text-primary",
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{c.label}</p>
                  <p
                    className={cn(
                      "mt-0.5 text-xs",
                      selected ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {c.description}
                  </p>
                </div>
                {selected ? (
                  <span className="absolute right-3 top-3 flex size-5 items-center justify-center rounded-full bg-primary-foreground text-primary">
                    <Check className="size-3.5" />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Step>

      <Step n={3} title="Location details" done={Boolean(locationPayload)}>
        {!config ? (
          <p className="text-sm text-muted-foreground">Choose a category above to see the relevant fields.</p>
        ) : config.value === "department" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="department">Select Department</Label>
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger id="department">
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  {DEPARTMENT_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Select Location Type</Label>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Department location type">
                {DEPARTMENT_LOCATION_TYPES.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    role="radio"
                    aria-checked={locationType === opt}
                    onClick={() => setLocationType(opt)}
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring",
                      locationType === opt
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-card hover:border-primary hover:bg-primary-soft/50",
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="room">Enter Room Number</Label>
              <Input
                id="room"
                value={room}
                maxLength={60}
                placeholder="e.g. 204"
                onChange={(e) => setRoom(e.target.value)}
              />
            </div>
          </div>
        ) : config.value === "hostel" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="hostel">Select Hostel</Label>
              <Select value={hostel} onValueChange={setHostel}>
                <SelectTrigger id="hostel">
                  <SelectValue placeholder="Select hostel" />
                </SelectTrigger>
                <SelectContent>
                  {HOSTEL_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="room">Enter Room Number</Label>
              <Input
                id="room"
                value={room}
                maxLength={60}
                placeholder="e.g. 108"
                onChange={(e) => setRoom(e.target.value)}
              />
            </div>
          </div>
        ) : config.value === "playground" ? (
          <div className="space-y-1.5">
            <Label htmlFor="playground-location">Select Playground Location</Label>
            <div
              id="playground-location"
              className="grid grid-cols-2 gap-2"
              role="radiogroup"
              aria-label="Playground location"
            >
              {PLAYGROUND_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={playgroundLocation === opt}
                  onClick={() => setPlaygroundLocation(opt)}
                  className={cn(
                    "rounded-lg border px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring",
                    playgroundLocation === opt
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-card hover:border-primary hover:bg-primary-soft/50",
                  )}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary-soft/40 p-4 text-sm">
            {(() => {
              const Icon = CATEGORY_ICON[config.value];
              return (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Icon className="size-4.5" />
                </span>
              );
            })()}
            <div>
              <p className="font-semibold">Location: {config.fixedLocation}</p>
              <p className="text-xs text-muted-foreground">No additional location details are needed.</p>
            </div>
          </div>
        )}
      </Step>

      {showDuplicateNotice ? (
        <section className="surface rounded-2xl border-primary/35 bg-primary-soft/25 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
              <AlertCircle className="size-5" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-base font-semibold">
                An issue has already been reported in this location.
              </h2>
              <p className="text-sm text-muted-foreground">
                If it is the same problem, support the existing complaint instead of creating a duplicate. If yours is a different issue, you can still continue below.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {potentialDuplicates.map((dup) => {
              const dupPhoto = dup.images.find((i) => i.kind === "report")?.url ?? null;
              return (
                <div
                  key={dup.id}
                  className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center"
                >
                  <Photo
                    url={dupPhoto}
                    alt={`Existing report at ${dup.location_name}`}
                    className="h-24 w-full shrink-0 rounded-lg sm:w-28"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-primary">{dup.code}</span>
                      <StatusBadge status={dup.status} />
                    </div>
                    <p className="truncate text-sm font-semibold">{formatLocation(dup)}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{dup.description}</p>
                    {existingFeed.data?.supportsAvailable ? (
                      <p className="text-xs font-medium text-muted-foreground">
                        {dup.supportCount} {dup.supportCount === 1 ? "support" : "supports"}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5">
                    {existingFeed.data?.supportsAvailable ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={supportExisting.isPending}
                        onClick={() =>
                          supportExisting.mutate({
                            complaintId: dup.id,
                            currentlySupported: dup.supportedByMe,
                          })
                        }
                      >
                        <Heart className={cn("size-3.5", dup.supportedByMe && "fill-current")} />
                        {dup.supportedByMe ? "Supported" : "Support existing complaint"}
                      </Button>
                    ) : (
                      <Button asChild size="sm">
                        <Link to="/complaints/$complaintId" params={{ complaintId: dup.id }}>
                          View existing complaint
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDismissDuplicatesForKey(locationKey)}
            >
              Submit new complaint
            </Button>
          </div>
        </section>
      ) : null}

      <Step n={4} title="Capture your GPS location" done={Boolean(gps)} optional>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-sm">
            {gps ? (
              <p className="flex items-center gap-2 font-medium">
                <MapPin className="size-4 shrink-0 text-primary" />
                <span className="font-mono">
                  {gps.latitude.toFixed(5)}, {gps.longitude.toFixed(5)}
                </span>
                <span className="text-muted-foreground">± {Math.round(gps.accuracy)} m</span>
              </p>
            ) : gpsState === "failed" ? (
              <p className="text-muted-foreground">
                Your location could not be read. You can submit without GPS, or allow location access and try again.
              </p>
            ) : (
              <p className="text-muted-foreground">
                Not required — you can submit the complaint without GPS. Capturing it helps staff find the exact spot.
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {gps ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setGps(null)}>
                Remove
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={locate} disabled={gpsState === "locating"}>
              {gpsState === "locating" ? <Loader2 className="animate-spin" /> : <Crosshair />}
              {gps ? "Capture again" : "Capture location"}
            </Button>
          </div>
        </div>
      </Step>

      <Step n={5} title="Describe the issue" done={description.trim().length >= 5}>
        <Label htmlFor="description" className="sr-only">
          Description
        </Label>
        <Textarea
          id="description"
          rows={4}
          maxLength={1000}
          value={description}
          placeholder="What kind of waste is it, and how much?"
          onChange={(e) => setDescription(e.target.value)}
        />
        <p className="mt-1.5 text-right text-xs text-muted-foreground">{description.length}/1000</p>
      </Step>

      <Step n={6} title="Submit the complaint" done={false}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {ready
              ? "Everything needed is filled in. GPS is optional."
              : "A photo, a location and a short description are required. GPS is optional."}
          </p>
          <Button type="submit" size="lg" disabled={!ready || submit.isPending} className="shrink-0">
            {submit.isPending ? <Loader2 className="animate-spin" /> : null}
            {submit.isPending ? "Submitting…" : "Submit complaint"}
          </Button>
        </div>
      </Step>
    </form>
  );
}
