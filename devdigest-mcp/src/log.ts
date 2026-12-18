/**
 * The only place that writes to the console. stdout carries the MCP protocol,
 * so every log line goes to stderr.
 */
export interface Logger {
  info(message: string): void;
  error(message: string, err?: unknown): void;
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.stack ?? err.message;
  return String(err);
}

export function createLogger(write: (line: string) => void = (line) => console.error(line)): Logger {
  return {
    info: (message) => write(`[devdigest-mcp] ${message}`),
    error: (message, err) =>
      write(`[devdigest-mcp] ${message}${err === undefined ? '' : `: ${describe(err)}`}`),
  };
}

export const log: Logger = createLogger();
