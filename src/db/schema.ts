/**
 * Trello Rapor şeması (Neon Postgres). Idempotent: her açılışta çalıştırmak güvenlidir.
 * Kaynak burasıdır (çalışma zamanında dosya okunmaz; serverless paketlemesinden bağımsızdır).
 * Neon SQL Editor'e elle yapıştırmak için: npm run schema:print
 */
export const SCHEMA_SQL = `
-- Gönderilen her rapor. period_key aynı dönemin ikinci kez gönderilmesini engeller.
--   period_key : rapor gününün yerel tarihi + dönem uzunluğu, örn. 2026-11-09~7g
--   status     : running (hazırlanıyor) | sent (gönderildi) | failed (hata; aynı dönem yeniden denenebilir)
CREATE TABLE IF NOT EXISTS report_runs (
  id            BIGSERIAL      PRIMARY KEY,
  period_key    VARCHAR(40)    NOT NULL UNIQUE,
  period_start  TIMESTAMPTZ    NOT NULL,
  period_end    TIMESTAMPTZ    NOT NULL,
  period_days   INTEGER        NOT NULL,
  status        VARCHAR(12)    NOT NULL DEFAULT 'running',
  subject       TEXT,
  recipients    TEXT[]         NOT NULL DEFAULT '{}',
  message_id    TEXT,                                   -- Resend e-posta kimliği
  error         TEXT,
  html          TEXT,                                   -- gönderilen raporun kendisi (arşiv)
  created_at    TIMESTAMPTZ    NOT NULL DEFAULT now(),
  finished_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS report_runs_sent_idx ON report_runs (period_days, period_end DESC) WHERE status = 'sent';

-- Rapordaki her panonun istatistikleri. Bir sonraki rapor "geçen haftaya göre" farkı buradan hesaplar.
CREATE TABLE IF NOT EXISTS board_stats (
  run_id      BIGINT         NOT NULL REFERENCES report_runs (id) ON DELETE CASCADE,
  board_id    VARCHAR(64)    NOT NULL,                  -- Trello'nun kalıcı pano kimliği
  board_name  TEXT           NOT NULL,
  totals      JSONB          NOT NULL,                  -- özet sayılar (yayına alınan, ilerleyen, bekleyen...)
  stats       JSONB          NOT NULL,                  -- tüm ayrıntı (listeler, etiketler, kişiler, kartlar)
  PRIMARY KEY (run_id, board_id)
);

CREATE INDEX IF NOT EXISTS board_stats_board_idx ON board_stats (board_id);

-- Panelden değiştirilen ayarlar (anahtar: 'report'). Kaydedilmeyen alanlar için .env değerleri geçerlidir.
CREATE TABLE IF NOT EXISTS settings (
  key         VARCHAR(40)    PRIMARY KEY,
  value       JSONB          NOT NULL,
  updated_at  TIMESTAMPTZ    NOT NULL DEFAULT now()
);

-- Aynı raporun çakışan çağrılarını (Vercel Cron tekrarı, elle gönderim) engelleyen kısa süreli kilit.
CREATE TABLE IF NOT EXISTS job_locks (
  name          VARCHAR(60)    PRIMARY KEY,
  locked_until  TIMESTAMPTZ    NOT NULL
);

-- Panelin Genel bakış sayfasında gösterilen raporun son hâli (anahtar: 'genel').
-- Sayfa bunu hemen gösterir, arka planda yenisini hazırlar; yenisi hazır olunca bunun yerine geçer.
--   error        : son yenilemenin hatası (başarılı yenilemede temizlenir; önceki rapor korunur)
--   attempted_at : son yenileme denemesi (başarılı ya da başarısız)
CREATE TABLE IF NOT EXISTS panel_reports (
  key           VARCHAR(40)    PRIMARY KEY,
  html          TEXT,
  generated_at  TIMESTAMPTZ,
  error         TEXT,
  attempted_at  TIMESTAMPTZ    NOT NULL DEFAULT now()
);
`;
