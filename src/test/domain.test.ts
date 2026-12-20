import { describe, expect, it } from "vitest";
import {
  buildComplaintLocationPayload,
  categoryLabel,
  DEPARTMENT_LOCATION_TYPES,
  DEPARTMENT_OPTIONS,
  formatLocation,
  HOSTEL_OPTIONS,
  isOverdue,
  LOCATION_CATEGORIES,
  PLAYGROUND_OPTIONS,
  primaryRole,
} from "@/lib/domain";

describe("primaryRole", () => {
  it("gives new accounts the student dashboard", () => {
    expect(primaryRole([])).toBe("student");
    expect(primaryRole(["student"])).toBe("student");
  });
  it("prefers administrator over employee over student", () => {
    expect(primaryRole(["student", "employee"])).toBe("employee");
    expect(primaryRole(["employee", "admin", "student"])).toBe("admin");
  });
});

describe("isOverdue", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("flags open complaints past their due time", () => {
    expect(isOverdue({ status: "assigned", due_at: "2026-12-15T11:00:00Z" }, now)).toBe(true);
    expect(isOverdue({ status: "submitted", due_at: "2026-12-15T13:00:00Z" }, now)).toBe(false);
  });
  it("never flags resolved or verified complaints", () => {
    expect(isOverdue({ status: "resolved", due_at: "2026-12-01T00:00:00Z" }, now)).toBe(false);
    expect(isOverdue({ status: "verified", due_at: "2026-12-01T00:00:00Z" }, now)).toBe(false);
  });
});

describe("report form location categories", () => {
  it("exposes exactly the six required categories in order", () => {
    expect(LOCATION_CATEGORIES.map((c) => c.label)).toEqual([
      "Department",
      "Hostel",
      "Playground",
      "Canteen",
      "Auditorium",
      "Parking",
    ]);
  });

  it("contains exact option lists for Department, Hostel, and Playground", () => {
    expect(DEPARTMENT_OPTIONS).toEqual([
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
    ]);
    expect(DEPARTMENT_LOCATION_TYPES).toEqual(["Classroom", "Lab", "Corridor"]);
    expect(HOSTEL_OPTIONS).toEqual(["Kalpavrushka", "Kamadhenu", "Amrutha", "Kalyani", "Hemavathi"]);
    expect(PLAYGROUND_OPTIONS).toEqual([
      "Football Ground",
      "Cricket Ground",
      "Basketball Ground",
      "Indoor Hall",
    ]);
  });

  it("exposes only relevant fields per category", () => {
    const fields = (v: string) => LOCATION_CATEGORIES.find((c) => c.value === v)?.fields;
    expect(fields("department")).toEqual(["department", "locationType", "room"]);
    expect(fields("hostel")).toEqual(["hostel", "room"]);
    expect(fields("playground")).toEqual(["playgroundLocation"]);
    expect(fields("canteen")).toEqual([]);
    expect(fields("auditorium")).toEqual([]);
    expect(fields("parking")).toEqual([]);
  });
});

describe("buildComplaintLocationPayload", () => {
  const blank = {
    category: "" as const,
    department: "",
    locationType: "",
    hostel: "",
    playgroundLocation: "",
    room: "",
  };

  it("builds Department payload and requires all three fields", () => {
    expect(
      buildComplaintLocationPayload({ ...blank, category: "department", department: "CSE", locationType: "Lab" }),
    ).toBeNull();
    expect(
      buildComplaintLocationPayload({
        ...blank,
        category: "department",
        department: "CSE",
        locationType: "Lab",
        room: " 204 ",
      }),
    ).toEqual({
      location_category: "department",
      location_name: "CSE",
      floor: null,
      room: "204",
      area_detail: "Lab",
    });
  });

  it("builds Hostel payload with no floor or extra fields", () => {
    expect(buildComplaintLocationPayload({ ...blank, category: "hostel", hostel: "Kalpavrushka" })).toBeNull();
    expect(
      buildComplaintLocationPayload({
        ...blank,
        category: "hostel",
        hostel: "Kalpavrushka",
        room: "108",
        department: "CSE",
        locationType: "Lab",
      }),
    ).toEqual({
      location_category: "hostel",
      location_name: "Kalpavrushka",
      floor: null,
      room: "108",
      area_detail: null,
    });
  });

  it("builds Playground payload with no extra fields", () => {
    expect(buildComplaintLocationPayload({ ...blank, category: "playground" })).toBeNull();
    expect(
      buildComplaintLocationPayload({
        ...blank,
        category: "playground",
        playgroundLocation: "Cricket Ground",
        room: "99",
      }),
    ).toEqual({
      location_category: "playground",
      location_name: "Cricket Ground",
      floor: null,
      room: null,
      area_detail: null,
    });
  });

  it("builds fixed payloads for Canteen, Auditorium, and Parking", () => {
    expect(buildComplaintLocationPayload({ ...blank, category: "canteen" })).toEqual({
      location_category: "canteen",
      location_name: "Canteen",
      floor: null,
      room: null,
      area_detail: null,
    });
    expect(buildComplaintLocationPayload({ ...blank, category: "auditorium" })).toEqual({
      location_category: "other",
      location_name: "Auditorium",
      floor: null,
      room: null,
      area_detail: null,
    });
    expect(buildComplaintLocationPayload({ ...blank, category: "parking" })).toEqual({
      location_category: "parking",
      location_name: "Parking",
      floor: null,
      room: null,
      area_detail: null,
    });
  });
});

describe("location formatting helpers", () => {
  it("displays Auditorium label for auditorium complaints stored under 'other'", () => {
    expect(categoryLabel("other", "Auditorium")).toBe("Auditorium");
    expect(categoryLabel("other", "Central Library")).toBe("Other Campus Areas");
    expect(categoryLabel("garden")).toBe("Garden");
  });

  it("formats department, hostel, and playground locations cleanly", () => {
    expect(formatLocation({ location_name: "CSE", floor: null, room: "204", area_detail: "Lab" })).toBe(
      "CSE · Lab · Room 204",
    );
    expect(formatLocation({ location_name: "Kalpavrushka", floor: null, room: "108", area_detail: null })).toBe(
      "Kalpavrushka · Room 108",
    );
    expect(formatLocation({ location_name: "Football Ground", floor: null, room: null, area_detail: null })).toBe(
      "Football Ground",
    );
  });
});
