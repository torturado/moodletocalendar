import type { MoodleAssignmentRaw, NormalizedAssignment } from "../types.js";

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toIsoOrNow(unixSeconds?: number): string {
  if (!unixSeconds || unixSeconds <= 0) {
    return new Date().toISOString();
  }
  return new Date(unixSeconds * 1000).toISOString();
}

export function normalizeAssignment(baseUrl: string, raw: MoodleAssignmentRaw): NormalizedAssignment {
  const courseName = raw.courseName?.trim() || `Curso ${raw.course}`;
  const title = raw.name.trim();
  const description = stripHtml(raw.intro ?? "");
  const dueAt = raw.duedate && raw.duedate > 0 ? new Date(raw.duedate * 1000).toISOString() : null;
  const updatedAt = toIsoOrNow(raw.timemodified || raw.duedate);
  const safeBase = baseUrl.replace(/\/$/, "");
  const url = raw.cmid ? `${safeBase}/mod/assign/view.php?id=${raw.cmid}` : safeBase;
  const active = raw.visible === undefined ? true : raw.visible !== 0 && raw.visible !== false;

  return {
    sourceId: `moodle-assignment-${raw.id}`,
    moodleAssignmentId: raw.id,
    courseId: raw.course,
    courseName,
    title,
    description,
    dueAt,
    updatedAt,
    url,
    active
  };
}

export function normalizeAssignments(baseUrl: string, rows: MoodleAssignmentRaw[]): NormalizedAssignment[] {
  return rows.map((row) => normalizeAssignment(baseUrl, row));
}

