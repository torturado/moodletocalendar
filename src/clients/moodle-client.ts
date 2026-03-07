import { SystemClock } from "../core/system-clock.js";
import { MoodleAssignmentSource } from "../infrastructure/moodle-source.js";

export class MoodleClient extends MoodleAssignmentSource {
  constructor(baseUrl: string, username: string, password: string, service: string) {
    super({
      baseUrl,
      username,
      password,
      service,
      timeoutMs: 15_000,
      retryMaxAttempts: 3,
      retryBaseMs: 500,
      clock: new SystemClock()
    });
  }
}

