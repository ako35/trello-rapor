'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { WEEKDAY_NAMES } from '../../../src/schedule.ts';
import type { ReportSettings } from '../../../src/settings.ts';

/** settings.ts'teki TARGET_FIELD_PREFIX ile aynı (istemci paketine sunucu modülü taşınmasın diye kopya) */
const TARGET_FIELD_PREFIX = 'target:';
import { SubmitButton } from '../../_components/submit-button.tsx';
import { btn, Card, field, fieldBox, Notice } from '../../_components/ui.tsx';
import { saveSettingsAction, type SettingsState } from '../actions.ts';

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-bad">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function SettingsForm({
  settings,
  canSave,
  sendHour,
  timezone,
  from,
  members,
  membersError,
  targets,
  rules,
}: {
  settings: ReportSettings;
  canSave: boolean;
  sendHour: number;
  timezone: string;
  from: string | null;
  /** Panodaki kişiler (yazar hedefleri için) */
  members: { id: string; name: string }[];
  membersError: string | null;
  /** Kayıtlı haftalık hedefler, kişi kimliğine göre */
  targets: Record<string, number>;
  /** Puan kuralları (sunucudaki hesapla aynı sayılar) */
  rules: { maxTarget: number; scoreCap: number; returnPenalty: number };
}) {
  const [state, action] = useActionState<SettingsState, FormData>(saveSettingsAction, { version: 0 });
  const raw = state.raw;
  const errors = state.errors ?? {};
  // Hata dönünce form kullanıcının yazdıklarıyla yeniden kurulur (React 19 gönderimden sonra formu sıfırlar)
  const v = {
    enabled: raw ? raw.enabled === 'on' : settings.enabled,
    frequency: raw?.frequency ?? settings.frequency,
    weekday: raw?.weekday ?? String(settings.weekday),
    monthDay: raw?.monthDay ?? String(settings.monthDay),
    recipients: raw?.recipients ?? settings.recipients.join('\n'),
  };
  const [frequency, setFrequency] = useState(v.frequency);
  const hour = `${String(sendHour).padStart(2, '0')}:00`;
  const invalid = (k: keyof ReportSettings) => (errors[k] ? { 'aria-invalid': true, 'aria-describedby': `${k}-error` } : {});

  return (
    <form key={state.version} action={action} className="flex flex-col gap-4">
      {state.saved ? <Notice tone="good">Ayarlar kaydedildi.</Notice> : null}
      {state.error ? <Notice tone="bad">{state.error}</Notice> : null}
      {Object.keys(errors).length ? <Notice tone="bad">Bazı alanlar hatalı; aşağıda işaretlendi.</Notice> : null}

      <Card title="Gönderim takvimi" description={`Rapor seçilen günde ${hour}'da (${timezone}) gönderilir.`}>
        <div className="flex flex-col gap-5">
          <label className="flex items-start gap-3">
            <input type="checkbox" name="enabled" defaultChecked={v.enabled} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
            <span>
              <span className="block text-sm font-medium">Otomatik gönderim açık</span>
              <span className="block text-xs text-muted">Kapatırsanız takvim duraklar ve rapor otomatik gönderilmez.</span>
            </span>
          </label>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">Sıklık</legend>
            <div className="inline-flex rounded-lg border border-line bg-sunken p-1">
              {(
                [
                  ['weekly', 'Haftalık'],
                  ['monthly', 'Aylık'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className={`cursor-pointer rounded-md px-4 py-1.5 text-sm font-medium transition ${frequency === value ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>
                  <input type="radio" name="frequency" value={value} defaultChecked={frequency === value} onChange={() => setFrequency(value)} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
            {errors.frequency ? <p className="mt-1 text-xs text-bad">{errors.frequency}</p> : null}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className={frequency === 'weekly' ? '' : 'hidden'}>
              <Field id="weekday" label="Gönderim günü" hint="Rapor son 7 günü kapsar." error={errors.weekday}>
                <select id="weekday" name="weekday" defaultValue={v.weekday} className={field} {...invalid('weekday')}>
                  {WEEKDAY_NAMES.map((name, i) => (
                    <option key={name} value={i + 1}>
                      Her {name.toLocaleLowerCase('tr-TR')}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className={frequency === 'monthly' ? '' : 'hidden'}>
              <Field id="monthDay" label="Ayın günü" hint="Rapor geçen ayın aynı gününden bugüne kadarını kapsar." error={errors.monthDay}>
                <select id="monthDay" name="monthDay" defaultValue={v.monthDay} className={field} {...invalid('monthDay')}>
                  {Array.from({ length: 28 }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      Her ayın {i + 1}. günü
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </div>
        </div>
      </Card>

      <Card
        title="Yazar hedefleri"
        description={`Haftalık hedef: kişinin bir haftada bitirmesi beklenen makale sayısı; makalenin revizeye ya da onaya gitmesi bitmiş sayılır. Boş bırakılan kişi puanlanmaz. Puan: hedefin tamamı 100, fazlası en fazla ${rules.scoreCap}; teslimden sonra yazım listesine geri gönderilen her makale −${rules.returnPenalty}.`}
      >
        {membersError ? (
          <Notice tone="warn" title="Kişiler Trello'dan alınamadı">
            {membersError} Kayıtlı hedefler korunuyor.
          </Notice>
        ) : (
          <div className="flex flex-col">
            {errors.writerTargets ? <p className="mb-2 text-xs text-bad">{errors.writerTargets}</p> : null}
            <ul className="divide-y divide-line">
              {members.map((m) => {
                const id = `${TARGET_FIELD_PREFIX}${m.id}`;
                const value = raw?.[id] ?? (targets[m.id] ? String(targets[m.id]) : '');
                return (
                  <li key={m.id} className="flex items-center gap-3 py-2">
                    <label htmlFor={id} className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={m.name}>
                      {m.name}
                    </label>
                    <input
                      id={id}
                      name={id}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={rules.maxTarget}
                      step={1}
                      placeholder="–"
                      defaultValue={value}
                      aria-label={`${m.name} haftalık hedef`}
                      className={`${fieldBox} w-24 shrink-0 text-right tabular-nums`}
                    />
                    <span className="w-16 shrink-0 text-xs text-muted">/ hafta</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Card>

      <Card title="Alıcılar" description={from ? `Gönderen: ${from}` : 'Gönderen adres (REPORT_FROM) tanımlı değil.'}>
        <Field id="recipients" label="E-posta adresleri" hint="Her satıra bir adres yazın." error={errors.recipients}>
          <textarea id="recipients" name="recipients" rows={4} defaultValue={v.recipients} className={`${field} font-mono`} spellCheck={false} {...invalid('recipients')} />
        </Field>
      </Card>

      <div className="flex justify-end">
        {canSave ? (
          <SubmitButton className={btn.primary} pending="Kaydediliyor…">
            Ayarları kaydet
          </SubmitButton>
        ) : (
          <button type="button" disabled className={btn.primary}>
            Ayarları kaydet
          </button>
        )}
      </div>
    </form>
  );
}
