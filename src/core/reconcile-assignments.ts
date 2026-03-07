import { sha256 } from "../utils/hash.js";
import type { NormalizedAssignment } from "../types.js";

export function computeAssignmentHash(assignment: NormalizedAssignment): string {
  return sha256(
    JSON.stringify({
      sourceId: assignment.sourceId,
      title: assignment.title,
      description: assignment.description,
      courseName: assignment.courseName,
      dueAt: assignment.dueAt,
      active: assignment.active,
      url: assignment.url,
      updatedAt: assignment.updatedAt
    })
  );
}
