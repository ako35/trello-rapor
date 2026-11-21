'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * Hizmet çalışanını (public/sw.js) kaydeder: uygulama telefona kurulabilir, bağlantı yokken bilgi sayfası
 * görünür. Geliştirmede kaydedilmez (sayfa yenilemelerine karışmasın).
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Kayıt olmazsa panel yine çalışır; yalnızca çevrimdışı sayfa ve kurulum desteği eksik kalır
    });
  }, []);
  return null;
}

/** Arka planda bu kadar kalan sayfa, uygulamaya dönülünce tazelenir */
const STALE_MS = 5 * 60_000;

/**
 * Telefona kurulan uygulama arka plandan dönünce sayfayı kendiliğinden yeniden yüklemez (yenile düğmesi de
 * yoktur). Uzun süre arka planda kaldıysa sunucudaki içerik yeniden istenir; genel bakış gerekiyorsa
 * raporu da yeniler. Yazılmakta olan form alanları korunur.
 */
export function ResumeRefresh() {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = (): void => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (hiddenAt && Date.now() - hiddenAt >= STALE_MS) {
        hiddenAt = 0;
        router.refresh();
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [router]);
  return null;
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'trello-rapor:install-dismissed';

function dismissedBefore(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberDismiss(): void {
  try {
    localStorage.setItem(DISMISS_KEY, '1');
  } catch {
    // Gizli sekme vb.: bir sonraki açılışta yine görünür
  }
}

/**
 * Telefonda tarayıcıdan açıldığında "ana ekrana ekle" önerisi. Android'de tek dokunuşla kurar; iOS'ta
 * tarayıcı buna izin vermediği için Paylaş menüsünü tarif eder. Uygulama içinden açıldığında ya da
 * kapatıldıktan sonra görünmez.
 */
export function InstallBanner() {
  const [mode, setMode] = useState<'hidden' | 'ios' | 'prompt'>('hidden');
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    if (standalone || dismissedBefore()) return;

    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
    if (ios) {
      setMode('ios');
      return;
    }

    const onPrompt = (e: Event): void => {
      // Yalnızca dokunmatik ekranda kendi önerimizi gösteririz; masaüstünde tarayıcının kendi düğmesi kalır
      if (!matchMedia('(pointer: coarse)').matches) return;
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
      setMode('prompt');
    };
    const onInstalled = (): void => setMode('hidden');
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (mode === 'hidden') return null;

  const close = (): void => {
    rememberDismiss();
    setMode('hidden');
  };
  const install = async (): Promise<void> => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    setPromptEvent(null);
    if (outcome === 'accepted') setMode('hidden');
  };

  return (
    <aside aria-label="Uygulamayı yükle" className="mb-6 flex items-start gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-card">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-linear-to-br from-accent to-accent-2 shadow-pop">
        <svg viewBox="0 0 28 28" aria-hidden="true" className="h-6 w-6 text-white">
          <rect x="2.4" y="3.6" width="5.6" height="14" rx="1.6" fill="currentColor" />
          <rect x="11.2" y="3.6" width="5.6" height="9" rx="1.6" fill="currentColor" opacity=".85" />
          <rect x="20" y="3.6" width="5.6" height="19" rx="1.6" fill="currentColor" opacity=".7" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Telefona uygulama olarak ekleyin</p>
        {mode === 'ios' ? (
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
            Tarayıcının <b className="font-semibold text-ink">Paylaş</b> simgesine
            <svg viewBox="0 0 24 24" aria-hidden="true" className="mx-1 inline h-4 w-4 -translate-y-px align-middle text-accent" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
            </svg>
            dokunun, ardından <b className="font-semibold text-ink">Ana Ekrana Ekle</b>&apos;yi seçin.
          </p>
        ) : (
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted">Ana ekrandaki simgeden tam ekran açılır; adres çubuğu olmadan.</p>
        )}
        {mode === 'prompt' && promptEvent ? (
          <button type="button" onClick={install} className="mt-3 inline-flex h-9 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink transition hover:brightness-110">
            Yükle
          </button>
        ) : null}
      </div>
      <button type="button" onClick={close} aria-label="Öneriyi kapat" className="-mt-1 -mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-faint transition hover:bg-sunken hover:text-ink">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </aside>
  );
}
