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
-- ---------- Kendi pano sistemi (Trello'nun yerine geçecek; aşama 1: tablolar) ----------
-- Kimlikler Trello'nunkiyle aynı biçimde (24 hane, ilk 8 hane Unix saniyesi): analiz kartın oluşturulma anını kimlikten okur.
-- Trello'dan aktarılan veri kendi kimlikleriyle saklanır; yeni kayıtlar src/store/board-store.ts newId() ile üretilir.
CREATE TABLE IF NOT EXISTS boards (
  id          VARCHAR(64)    PRIMARY KEY,
  name        TEXT           NOT NULL,
  url         TEXT           NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ    NOT NULL DEFAULT now()
);
-- Trello'dan son aktarım/senkron anı (aşama 2)
ALTER TABLE boards ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS board_lists (
  id        VARCHAR(64)       PRIMARY KEY,
  board_id  VARCHAR(64)       NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name      TEXT              NOT NULL,
  closed    BOOLEAN           NOT NULL DEFAULT false,
  pos       DOUBLE PRECISION  NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS board_lists_board_idx ON board_lists (board_id);

CREATE TABLE IF NOT EXISTS members (
  id         VARCHAR(64)  PRIMARY KEY,
  full_name  TEXT         NOT NULL,
  username   TEXT         NOT NULL
);

CREATE TABLE IF NOT EXISTS board_members (
  board_id   VARCHAR(64)  NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  member_id  VARCHAR(64)  NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  PRIMARY KEY (board_id, member_id)
);

CREATE TABLE IF NOT EXISTS labels (
  id        VARCHAR(64)  PRIMARY KEY,
  board_id  VARCHAR(64)  NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name      TEXT         NOT NULL DEFAULT '',
  color     VARCHAR(24)
);
CREATE INDEX IF NOT EXISTS labels_board_idx ON labels (board_id);

CREATE TABLE IF NOT EXISTS board_cards (
  id             VARCHAR(64)       PRIMARY KEY,
  board_id       VARCHAR(64)       NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  list_id        VARCHAR(64)       NOT NULL,
  name           TEXT              NOT NULL,
  description    TEXT              NOT NULL DEFAULT '',
  pos            DOUBLE PRECISION  NOT NULL DEFAULT 0,
  due            TIMESTAMPTZ,
  due_complete   BOOLEAN           NOT NULL DEFAULT false,
  closed         BOOLEAN           NOT NULL DEFAULT false,
  is_template    BOOLEAN           NOT NULL DEFAULT false,
  cover          JSONB,
  short_url      TEXT              NOT NULL DEFAULT '',
  last_activity  TIMESTAMPTZ       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_cards_board_idx ON board_cards (board_id, list_id);

-- ord: kartta eklenme sırası (Trello'nun idMembers/idLabels sırası; "en son kimde" gibi yerlerde önemlidir)
CREATE TABLE IF NOT EXISTS card_members (
  card_id    VARCHAR(64)  NOT NULL REFERENCES board_cards (id) ON DELETE CASCADE,
  member_id  VARCHAR(64)  NOT NULL,
  ord        INTEGER      NOT NULL DEFAULT 0,
  PRIMARY KEY (card_id, member_id)
);

CREATE TABLE IF NOT EXISTS card_labels (
  card_id   VARCHAR(64)  NOT NULL REFERENCES board_cards (id) ON DELETE CASCADE,
  label_id  VARCHAR(64)  NOT NULL,
  ord       INTEGER      NOT NULL DEFAULT 0,
  PRIMARY KEY (card_id, label_id)
);

-- Pano hareketleri, Trello'nun biçiminde (rapor süreleri ve yazar sayımı bundan hesaplanır): kart oluşturma, liste
-- değiştirme, üye ekleme/çıkarma. data = TrelloAction.data. Kart silinse de hareketi kalır (kart kimliğine bağlı değil).
CREATE TABLE IF NOT EXISTS card_actions (
  id              VARCHAR(64)  PRIMARY KEY,
  board_id        VARCHAR(64)  NOT NULL,
  card_id         VARCHAR(64)  NOT NULL,
  type            VARCHAR(48)  NOT NULL,
  date            TIMESTAMPTZ  NOT NULL,
  member_creator  VARCHAR(64),
  data            JSONB        NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS card_actions_board_date_idx ON card_actions (board_id, date DESC);
CREATE INDEX IF NOT EXISTS card_actions_card_idx ON card_actions (card_id);

-- Kart detayı (aşama 4; Trello'nun yansıması, salt okunur): yorumlar, kontrol listeleri, ekler. Açıklama board_cards.description'da.
CREATE TABLE IF NOT EXISTS card_comments (
  id         VARCHAR(64)  PRIMARY KEY,
  board_id   VARCHAR(64)  NOT NULL,
  card_id    VARCHAR(64)  NOT NULL,
  member_id  VARCHAR(64),
  author     TEXT,                                    -- yazarın adı (panodan ayrılmış üyelerin de adı görünsün)
  text       TEXT         NOT NULL,
  date       TIMESTAMPTZ  NOT NULL
);
CREATE INDEX IF NOT EXISTS card_comments_card_idx ON card_comments (card_id, date);

CREATE TABLE IF NOT EXISTS card_checklists (
  id       VARCHAR(64)       PRIMARY KEY,
  card_id  VARCHAR(64)       NOT NULL REFERENCES board_cards (id) ON DELETE CASCADE,
  name     TEXT              NOT NULL,
  pos      DOUBLE PRECISION  NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS card_checklists_card_idx ON card_checklists (card_id);

CREATE TABLE IF NOT EXISTS checklist_items (
  id            VARCHAR(64)       PRIMARY KEY,
  checklist_id  VARCHAR(64)       NOT NULL REFERENCES card_checklists (id) ON DELETE CASCADE,
  name          TEXT              NOT NULL,
  done          BOOLEAN           NOT NULL DEFAULT false,
  pos           DOUBLE PRECISION  NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS checklist_items_list_idx ON checklist_items (checklist_id);

-- Ek dosyalar: Trello'daki bağlantı (dosya kopyalanmaz; yükleme geçiş gününe kadar kapalı)
CREATE TABLE IF NOT EXISTS card_attachments (
  id         VARCHAR(64)  PRIMARY KEY,
  card_id    VARCHAR(64)  NOT NULL REFERENCES board_cards (id) ON DELETE CASCADE,
  name       TEXT         NOT NULL DEFAULT '',
  url        TEXT         NOT NULL DEFAULT '',
  mime_type  TEXT,
  bytes      BIGINT,
  date       TIMESTAMPTZ,
  is_upload  BOOLEAN      NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS card_attachments_card_idx ON card_attachments (card_id);

-- Kişi hesapları (aşama 5): her hesap bir Trello üyesine bağlı; parolayı kişi davet bağlantısıyla kendisi belirler.
-- password_hash NULL = davet bekliyor. Yönetici şifresi (ADMIN_PASSWORD) ayrıca çalışmaya devam eder.
CREATE TABLE IF NOT EXISTS accounts (
  id             BIGSERIAL     PRIMARY KEY,
  member_id      VARCHAR(64)   NOT NULL UNIQUE,
  password_hash  TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  last_login_at  TIMESTAMPTZ
);

-- Tek kullanımlık davet bağlantıları: veritabanında yalnızca özeti (sha256) durur, bağlantının kendisi yönetici ekranında bir kez görünür.
CREATE TABLE IF NOT EXISTS account_invites (
  token_hash  VARCHAR(64)   PRIMARY KEY,
  account_id  BIGINT        NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ   NOT NULL,
  used_at     TIMESTAMPTZ
);

-- Bildirimler (aşama 5): Trello'daki değişikliklerden aktarımda üretilir (@anma, karta atanma, kartıma yorum, teslim tarihi).
-- (member_id, kind, ref) tekil: aynı olay iki kez bildirilmez.
CREATE TABLE IF NOT EXISTS notifications (
  id          BIGSERIAL     PRIMARY KEY,
  member_id   VARCHAR(64)   NOT NULL,
  kind        VARCHAR(16)   NOT NULL,
  board_id    VARCHAR(64)   NOT NULL,
  card_id     VARCHAR(64)   NOT NULL,
  text        TEXT          NOT NULL,
  ref         VARCHAR(160)  NOT NULL,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  read_at     TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_ref_idx ON notifications (member_id, kind, ref);
CREATE INDEX IF NOT EXISTS notifications_member_idx ON notifications (member_id, created_at DESC);
`;
