import type { MoodleAssignmentRaw } from "../types.js";

interface MoodleTokenResponse {
  token?: string;
  error?: string;
  errorcode?: string;
}

interface MoodleAssignmentsResponse {
  courses?: Array<{
    id: number;
    fullname?: string;
    shortname?: string;
    assignments?: Array<{
      id: number;
      cmid?: number;
      course?: number;
      name: string;
      intro?: string;
      duedate?: number;
      timemodified?: number;
      visible?: number | boolean;
    }>;
  }>;
  exception?: string;
  message?: string;
}

export class MoodleClient {
  private token: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly username: string,
    private readonly password: string,
    private readonly service: string
  ) {}

  private async authenticate(): Promise<string> {
    if (this.token) {
      return this.token;
    }

    const tokenUrl = new URL(`${this.baseUrl.replace(/\/$/, "")}/login/token.php`);
    tokenUrl.searchParams.set("service", this.service);
    tokenUrl.searchParams.set("username", this.username);
    tokenUrl.searchParams.set("password", this.password);

    const res = await fetch(tokenUrl, {
      method: "GET",
      headers: {
        Accept: "application/json"
      }
    });

    if (!res.ok) {
      throw new Error(`Moodle auth failed (${res.status})`);
    }

    const payload = (await res.json()) as MoodleTokenResponse;
    if (!payload.token) {
      throw new Error(`Moodle auth returned no token: ${payload.error ?? "unknown error"}`);
    }

    this.token = payload.token;
    return payload.token;
  }

  async fetchAssignments(): Promise<MoodleAssignmentRaw[]> {
    const token = await this.authenticate();
    const endpoint = `${this.baseUrl.replace(/\/$/, "")}/webservice/rest/server.php`;
    const body = new URLSearchParams({
      wstoken: token,
      wsfunction: "mod_assign_get_assignments",
      moodlewsrestformat: "json"
    });

    const res = await fetch(endpoint, {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      }
    });

    if (!res.ok) {
      throw new Error(`Moodle assignments request failed (${res.status})`);
    }

    const payload = (await res.json()) as MoodleAssignmentsResponse;
    if (payload.exception) {
      throw new Error(`Moodle API error: ${payload.message ?? payload.exception}`);
    }

    const rows: MoodleAssignmentRaw[] = [];
    for (const course of payload.courses ?? []) {
      for (const assignment of course.assignments ?? []) {
        rows.push({
          id: assignment.id,
          cmid: assignment.cmid,
          course: assignment.course ?? course.id,
          courseName: course.fullname ?? course.shortname,
          name: assignment.name,
          intro: assignment.intro,
          duedate: assignment.duedate,
          timemodified: assignment.timemodified,
          visible: assignment.visible
        });
      }
    }

    return rows;
  }
}

