/** İş belirtilen sürede bitmezse hata verir (iş arka planda sürer; kilit onu bitince serbest bırakır). */
export function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} ${Math.round(ms / 1000)} sn içinde bitmedi`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
