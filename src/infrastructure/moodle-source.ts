import type { AssignmentSource, Clock, RunContext } from "../core/ports.js";
import { ExternalServiceError } from "../core/external-error.js";
import { withRetry } from "../core/retry.js";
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
  errorcode?: string;
}

interface MoodleAssignmentSourceOptions {
  baseUrl: string;
  username: string;
  password: string;
  service: string;
  timeoutMs: number;
  retryMaxAttempts: number;
  retryBaseMs: number;
  clock: Clock;
}

export class MoodleAssignmentSource implements AssignmentSource {
  private token: string | null = null;
  private readonly baseUrl: string;
  private readonly username: string;
  private readonly password: string;
  private readonly service: string;
  private readonly timeoutMs: number;
  private readonly retryMaxAttempts: number;
  private readonly retryBaseMs: number;
  private readonly clock: Clock;

  constructor(options: MoodleAssignmentSourceOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.username = options.username;
    this.password = options.password;
    this.service = options.service;
    this.timeoutMs = options.timeoutMs;
    this.retryMaxAttempts = options.retryMaxAttempts;
    this.retryBaseMs = options.retryBaseMs;
    this.clock = options.clock;
  }

  async fetchAssignments(context?: RunContext): Promise<MoodleAssignmentRaw[]> {
    return withRetry(
      async () => {
        const token = await this.authenticate(false, context);
        return this.fetchAssignmentsWithToken(token, context, true);
      },
      {
        maxAttempts: this.retryMaxAttempts,
        baseDelayMs: this.retryBaseMs,
        clock: this.clock,
        context,
        operation: "moodle.fetchAssignments",
        shouldRetry: isRetryableMoodleError
      }
    );
  }

  async verifyAccess(context?: RunContext): Promise<void> {
    await this.fetchAssignments(context);
  }

  private async authenticate(forceRefresh: boolean, context?: RunContext): Promise<string> {
    if (!forceRefresh && this.token) {
      return this.token;
    }

    const tokenUrl = new URL(`${this.baseUrl}/login/token.php`);
    tokenUrl.searchParams.set("service", this.service);
    tokenUrl.searchParams.set("username", this.username);
    tokenUrl.searchParams.set("password", this.password);

    const payload = await withRetry(
      async () => {
        const response = await fetchWithTimeout(tokenUrl, { method: "GET" }, this.timeoutMs);
        if (!response.ok) {
          throw new ExternalServiceError(`Moodle auth failed (${response.status})`, {
            code: "moodle_auth_failed",
            status: response.status,
            retryable: response.status >= 500
          });
        }

        return (await response.json()) as MoodleTokenResponse;
      },
      {
        maxAttempts: this.retryMaxAttempts,
        baseDelayMs: this.retryBaseMs,
        clock: this.clock,
        context,
        operation: "moodle.authenticate",
        shouldRetry: isRetryableMoodleError
      }
    );

    if (!payload.token) {
      throw new ExternalServiceError(`Moodle auth returned no token: ${payload.error ?? "unknown error"}`, {
        code: payload.errorcode ?? "moodle_auth_missing_token",
        retryable: false
      });
    }

    this.token = payload.token;
    return payload.token;
  }

  private async fetchAssignmentsWithToken(
    token: string,
    context: RunContext | undefined,
    allowReauthenticate: boolean
  ): Promise<MoodleAssignmentRaw[]> {
    const endpoint = `${this.baseUrl}/webservice/rest/server.php`;
    const body = new URLSearchParams({
      wstoken: token,
      wsfunction: "mod_assign_get_assignments",
      moodlewsrestformat: "json"
    });

    const response = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        }
      },
      this.timeoutMs
    );

    if (!response.ok) {
      throw new ExternalServiceError(`Moodle assignments request failed (${response.status})`, {
        code: "moodle_assignments_failed",
        status: response.status,
        retryable: response.status >= 500
      });
    }

    const payload = (await response.json()) as MoodleAssignmentsResponse;
    if (payload.exception) {
      const errorCode = payload.errorcode ?? payload.exception;
      if (allowReauthenticate && /(invalidtoken|invalid_token|accessexception)/i.test(errorCode)) {
        this.token = null;
        const nextToken = await this.authenticate(true, context);
        return this.fetchAssignmentsWithToken(nextToken, context, false);
      }

      throw new ExternalServiceError(`Moodle API error: ${payload.message ?? payload.exception}`, {
        code: errorCode,
        retryable: false
      });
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

function isRetryableMoodleError(error: unknown): boolean {
  return error instanceof ExternalServiceError ? error.retryable : error instanceof Error;
}

async function fetchWithTimeout(
  input: URL | string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(init.headers ?? {})
      }
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ExternalServiceError(`Moodle request timed out after ${timeoutMs}ms`, {
        code: "moodle_timeout",
        retryable: true
      });
    }
    throw new ExternalServiceError(
      error instanceof Error ? error.message : "Moodle request failed",
      {
        code: "moodle_network_error",
        retryable: true
      }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
