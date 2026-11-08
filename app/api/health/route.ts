/**
 * Kurulum kontrolü: GET /api/health. Yalnızca hangi ortam değişkenlerinin tanımlı olduğunu (değerlerini değil) döner.
 */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const has = (key: string): boolean => Boolean(process.env[key]?.trim());
  return Response.json({
    ok: true,
    time: new Date().toISOString(),
    configured: Object.fromEntries(
      ['DATABASE_URL', 'CRON_SECRET', 'ADMIN_PASSWORD', 'TRELLO_API_KEY', 'TRELLO_TOKEN', 'RESEND_API_KEY', 'REPORT_FROM'].map((k) => [k, has(k)]),
    ),
  });
}
