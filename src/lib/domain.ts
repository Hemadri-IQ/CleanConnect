// Pure rules shared by pages and tests. No data access here.
export type AppRole = "student" | "employee" | "admin";
export type ComplaintStatus = "submitted" | "assigned" | "in_progress" | "resolved" | "verified";
export type LocationCategory =
  | "department"
  | "hostel"
  | "playground"
  | "canteen"
  | "parking"
  | "garden"
  | "other";

const ROLE_RANK: Record<AppRole, number> = { student: 0, employee: 1, admin: 2 };

/** The role that decides which dashboard a person sees: admin, then employee, then student. */
export function primaryRole(roles: readonly AppRole[]): AppRole {
  return roles.reduce<AppRole>((best, r) => (ROLE_RANK[r] > ROLE_RANK[best] ? r : best), "student");
}

export const ROLE_LABEL: Record<AppRole, string> = {
  student: "Student",
  employee: "College employee",
  admin: "Administrator",
};

export function isClosed(status: ComplaintStatus): boolean {
  return status === "resolved" || status === "verified";
}

/** A complaint is overdue once its due time has passed and it is not yet resolved. */
export function isOverdue(
  complaint: { status: ComplaintStatus; due_at: string },
  now: Date = new Date(),
): boolean {
  return !isClosed(complaint.status) && new Date(complaint.due_at).getTime() < now.getTime();
}

export const STATUS_ORDER: readonly ComplaintStatus[] = [
  "submitted",
  "assigned",
  "in_progress",
  "resolved",
  "verified",
];

export const STATUS_META: Record<ComplaintStatus, { label: string; hint: string }> = {
  submitted: { label: "Submitted", hint: "Waiting to be assigned" },
  assigned: { label: "Assigned", hint: "Waiting for the employee to accept" },
  in_progress: { label: "In progress", hint: "Cleaning is under way" },
  resolved: { label: "Resolved", hint: "Waiting for administrator verification" },
  verified: { label: "Verified", hint: "Resolution confirmed" },
};

export type ReportLocationCategory =
  | "department"
  | "hostel"
  | "playground"
  | "canteen"
  | "auditorium"
  | "parking";

export const DEPARTMENT_OPTIONS = [
  "AIML",
  "CSE",
  "ISE",
  "Data Science",
  "CSBS",
  "ECE",
  "EEE",
  "Mechanical",
  "Civil",
  "Textile",
  "Chemical",
] as const;

export const DEPARTMENT_LOCATION_TYPES = ["Classroom", "Lab", "Corridor"] as const;

export const HOSTEL_OPTIONS = [
  "Kalpavrushka",
  "Kamadhenu",
  "Amrutha",
  "Kalyani",
  "Hemavathi",
] as const;

export const PLAYGROUND_OPTIONS = [
  "Football Ground",
  "Cricket Ground",
  "Basketball Ground",
  "Indoor Hall",
] as const;

export type DepartmentOption = (typeof DEPARTMENT_OPTIONS)[number];
export type DepartmentLocationType = (typeof DEPARTMENT_LOCATION_TYPES)[number];
export type HostelOption = (typeof HOSTEL_OPTIONS)[number];
export type PlaygroundOption = (typeof PLAYGROUND_OPTIONS)[number];

export type LocationField = "department" | "locationType" | "hostel" | "playgroundLocation" | "room";

export const LOCATION_CATEGORIES: readonly {
  value: ReportLocationCategory;
  dbCategory: LocationCategory;
  label: string;
  description: string;
  fields: readonly LocationField[];
  fixedLocation?: string;
}[] = [
  {
    value: "department",
    dbCategory: "department",
    label: "Department",
    description: "Classroom, lab, or corridor",
    fields: ["department", "locationType", "room"],
  },
  {
    value: "hostel",
    dbCategory: "hostel",
    label: "Hostel",
    description: "Hostel room",
    fields: ["hostel", "room"],
  },
  {
    value: "playground",
    dbCategory: "playground",
    label: "Playground",
    description: "Sports ground or indoor hall",
    fields: ["playgroundLocation"],
  },
  {
    value: "canteen",
    dbCategory: "canteen",
    label: "Canteen",
    description: "Campus canteen",
    fields: [],
    fixedLocation: "Canteen",
  },
  {
    value: "auditorium",
    dbCategory: "other",
    label: "Auditorium",
    description: "Campus auditorium",
    fields: [],
    fixedLocation: "Auditorium",
  },
  {
    value: "parking",
    dbCategory: "parking",
    label: "Parking",
    description: "Campus parking",
    fields: [],
    fixedLocation: "Parking",
  },
];

export interface ComplaintLocationInput {
  category: ReportLocationCategory | "";
  department: string;
  locationType: string;
  hostel: string;
  playgroundLocation: string;
  room: string;
}

export interface ComplaintLocationPayload {
  location_category: LocationCategory;
  location_name: string;
  floor: null;
  room: string | null;
  area_detail: string | null;
}

/** Validates and converts the report form location state into DB complaint columns. */
export function buildComplaintLocationPayload(
  input: ComplaintLocationInput,
): ComplaintLocationPayload | null {
  const room = input.room.trim();
  switch (input.category) {
    case "department":
      if (!input.department || !input.locationType || !room) return null;
      return {
        location_category: "department",
        location_name: input.department,
        floor: null,
        room,
        area_detail: input.locationType,
      };
    case "hostel":
      if (!input.hostel || !room) return null;
      return {
        location_category: "hostel",
        location_name: input.hostel,
        floor: null,
        room,
        area_detail: null,
      };
    case "playground":
      if (!input.playgroundLocation) return null;
      return {
        location_category: "playground",
        location_name: input.playgroundLocation,
        floor: null,
        room: null,
        area_detail: null,
      };
    case "canteen":
      return {
        location_category: "canteen",
        location_name: "Canteen",
        floor: null,
        room: null,
        area_detail: null,
      };
    case "auditorium":
      return {
        location_category: "other",
        location_name: "Auditorium",
        floor: null,
        room: null,
        area_detail: null,
      };
    case "parking":
      return {
        location_category: "parking",
        location_name: "Parking",
        floor: null,
        room: null,
        area_detail: null,
      };
    default:
      return null;
  }
}

const LEGACY_CATEGORY_LABELS: Record<LocationCategory, string> = {
  department: "Department",
  hostel: "Hostel",
  playground: "Playground",
  canteen: "Canteen",
  parking: "Parking",
  garden: "Garden",
  other: "Other Campus Areas",
};

export function categoryLabel(category: LocationCategory, locationName?: string | null): string {
  if (category === "other" && locationName?.trim().toLowerCase() === "auditorium") {
    return "Auditorium";
  }
  return LOCATION_CATEGORIES.find((c) => c.value === category)?.label ?? LEGACY_CATEGORY_LABELS[category] ?? category;
}

export function formatLocation(c: {
  location_name: string;
  floor: string | null;
  room: string | null;
  area_detail: string | null;
}): string {
  return [c.location_name, c.floor && `Floor ${c.floor}`, c.area_detail, c.room && `Room ${c.room}`]
    .filter(Boolean)
    .join(" · ");
}
