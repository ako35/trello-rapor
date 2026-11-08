const stamp = (): string => new Date().toISOString();

const brief = (err: unknown): string =>
  err instanceof Error ? err.message.split('\n')[0] ?? err.message : String(err);

export interface Logger {
  info(msg: string): void;
  warn(msg: string, err?: unknown): void;
  error(msg: string, err?: unknown): void;
}

export const log: Logger = {
  info: (msg) => console.log(`${stamp()} INFO  ${msg}`),
  warn: (msg, err) => console.warn(`${stamp()} WARN  ${msg}${err ? ` — ${brief(err)}` : ''}`),
  error: (msg, err) => console.error(`${stamp()} ERROR ${msg}${err ? ` — ${brief(err)}` : ''}`),
};
