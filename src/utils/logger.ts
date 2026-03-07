import type { Logger, LogLevel } from "../types.js";

const LOG_LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

function write(level: string, message: string, meta?: Record<string, unknown>): void {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta } : {})
  };
  console.log(JSON.stringify(payload));
}

function shouldWrite(level: LogLevel, minimumLevel: LogLevel): boolean {
  return LOG_LEVEL_ORDER[level] >= LOG_LEVEL_ORDER[minimumLevel];
}

export function createLogger(minimumLevel: LogLevel = "info", bindings?: Record<string, unknown>): Logger {
  return {
    child(extraBindings) {
      return createLogger(minimumLevel, { ...bindings, ...extraBindings });
    },
    info(message, meta) {
      if (shouldWrite("info", minimumLevel)) {
        write("info", message, {
          ...(bindings ?? {}),
          ...(meta ?? {})
        });
      }
    },
    warn(message, meta) {
      if (shouldWrite("warn", minimumLevel)) {
        write("warn", message, {
          ...(bindings ?? {}),
          ...(meta ?? {})
        });
      }
    },
    error(message, meta) {
      if (shouldWrite("error", minimumLevel)) {
        write("error", message, {
          ...(bindings ?? {}),
          ...(meta ?? {})
        });
      }
    }
  };
}

export const logger: Logger = createLogger();

