import type { Clock, RunContext } from "./ports.js";
import { errorCodeOf } from "./external-error.js";

interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  clock: Clock;
  context?: RunContext;
  operation: string;
  shouldRetry: (error: unknown) => boolean;
  meta?: Record<string, unknown>;
}

export async function withRetry<T>(operationFn: () => Promise<T>, options: RetryOptions): Promise<T> {
  let attempt = 0;

  while (true) {
    attempt += 1;
    try {
      return await operationFn();
    } catch (error) {
      const shouldRetry = attempt < options.maxAttempts && options.shouldRetry(error);
      if (!shouldRetry) {
        throw error;
      }

      options.context?.logger.warn("retry.scheduled", {
        operation: options.operation,
        attempt,
        errorCode: errorCodeOf(error),
        ...(options.meta ?? {})
      });

      const delayMs = options.baseDelayMs * 2 ** (attempt - 1);
      await options.clock.sleep(delayMs);
    }
  }
}
