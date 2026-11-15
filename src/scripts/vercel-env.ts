import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import readline from 'node:readline';
import { EMAIL } from '../config.ts';

/**
 * Vercel ortam değişkenlerini kurar (Production):
 *   npm run setup:vercel            -> değerleri sorar, Vercel'e gizli olarak kaydeder, siteyi yeniden yayınlar
 *   npm run setup:vercel -- --dry-run -> hiçbir şey kaydetmeden akışı gösterir
 *   npm run setup:vercel -- --only ADMIN_PASSWORD --yes
 *                                   -> yalnızca adı geçen değerleri sorar, sonda sormadan yeniden yayınlar
 *
 * Gizli değerler ekranda "*" olarak görünür ve Vercel komut satırı aracına standart girdi üzerinden
 * aktarılır (komut satırında ya da günlüklerde görünmez). CRON_SECRET kendiliğinden üretilir.
 */
const DRY = process.argv.includes('--dry-run');
const AUTO_YES = process.argv.includes('--yes');
const ONLY = (() => {
  const i = process.argv.indexOf('--only');
  if (i < 0) return null;
  return new Set((process.argv[i + 1] ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
})();
const VERCEL = ['--yes', 'vercel@65.12.1'];
const SITE = 'https://trello-rapor.vercel.app';

interface Spec {
  name: string;
  hint: string;
  secret: boolean;
  /** Gizli girdide yazım hatasına karşı değeri iki kez sor */
  confirm?: boolean;
  check: (v: string) => string | null;
}

const SPECS: Spec[] = [
  {
    name: 'ADMIN_PASSWORD',
    hint: 'Panel giriş şifresi. Kendiniz belirleyin; en az 12, tercihen 16+ karakter. Bir şifre yöneticisine kaydedin.',
    secret: true,
    confirm: true,
    check: (v) => (v.length >= 12 ? null : 'En az 12 karakter olmalı.'),
  },
  {
    name: 'DATABASE_URL',
    hint: 'Neon bağlantı dizesi (Neon konsolu → Connect → pooled). postgresql:// ile başlar.',
    secret: true,
    check: (v) => (/^postgres(ql)?:\/\//.test(v) ? null : 'postgresql:// ile başlamalı.'),
  },
  {
    name: 'TRELLO_API_KEY',
    hint: 'https://trello.com/power-ups/admin → Power-Up → API key.',
    secret: true,
    check: (v) => (/^[A-Za-z0-9]{20,}$/.test(v) ? null : 'Trello API anahtarı harf ve rakamlardan oluşur (genelde 32 karakter).'),
  },
  {
    name: 'TRELLO_TOKEN',
    hint: 'Aynı sayfada API key yanındaki "Token" bağlantısıyla üretilen değer.',
    secret: true,
    check: (v) => (/^[A-Za-z0-9]{32,}$/.test(v) ? null : 'Trello token harf ve rakamlardan oluşur (64+ karakter).'),
  },
  {
    name: 'RESEND_API_KEY',
    hint: 'https://resend.com/api-keys → "Sending access" yetkisi yeterli. re_ ile başlar.',
    secret: true,
    check: (v) => (v.startsWith('re_') ? null : 're_ ile başlamalı.'),
  },
  {
    name: 'REPORT_FROM',
    hint: "Gönderen adres, Resend'de doğrulanmış alan adından. Örn: Trello Raporu <rapor@sirketiniz.com>",
    secret: false,
    check: (v) => {
      const addr = /<([^>]+)>/.exec(v)?.[1] ?? v;
      return EMAIL.test(addr.trim()) ? null : 'Geçerli bir e-posta adresi olmalı.';
    },
  },
];

/**
 * Vercel komut satırı aracını çalıştırır; değer varsa standart girdiden verir (komut satırına hiç yazılmaz).
 * Argümanların hepsi bu dosyadaki sabit sözcüklerdir; kullanıcı girdisi komuta girmez.
 */
function vercel(args: string[], input?: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(['npx', ...VERCEL, ...args].join(' '), { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code: code ?? 1, out }));
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

// Tüm oturum için tek okuyucu. Gizli sorularda ekrana yazılanlar "*" ile değiştirilir.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY ?? false });
const raw = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
const writeOriginal = raw._writeToOutput.bind(rl);
let muted = false;
let prompt = '';
raw._writeToOutput = (s: string) => {
  if (!muted) return writeOriginal(s);
  if (s.startsWith(prompt)) raw.output.write(prompt + '*'.repeat(Math.max(0, s.length - prompt.length)));
  else if (s === '\r\n' || s === '\n') raw.output.write(s);
  else raw.output.write('*'.repeat(s.length));
};
const queue: string[] = [];
let waiter: ((line: string) => void) | null = null;
let closed = false;
rl.on('line', (line) => {
  if (waiter) {
    const w = waiter;
    waiter = null;
    w(line);
  } else queue.push(line);
});
rl.on('close', () => {
  closed = true;
  if (waiter) {
    const w = waiter;
    waiter = null;
    w('');
  }
});

/** Soru sorar; gizli modda yazılanlar "*" olarak görünür. Girdi kapanırsa boş döner. */
function ask(question: string, hidden: boolean): Promise<string> {
  return new Promise((resolve) => {
    prompt = question;
    muted = false;
    if (closed) {
      raw.output.write(question);
    } else {
      rl.setPrompt(question);
      rl.prompt();
    }
    muted = hidden;
    const finish = (answer: string): void => {
      muted = false;
      if (!process.stdin.isTTY) raw.output.write('\n');
      resolve(answer.trim());
    };
    if (queue.length) finish(queue.shift()!);
    else if (closed) finish('');
    else waiter = finish;
  });
}

/** Yalnızca harf ve rakam (HTTP başlığında sorunsuz), 40 karakter. */
function cronSecret(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 40 }, () => chars[randomInt(chars.length)]).join('');
}

async function save(name: string, value: string, secret: boolean): Promise<boolean> {
  if (DRY) {
    console.log(`  (deneme) ${name} kaydedilecekti`);
    return true;
  }
  const r = await vercel(['env', 'add', name, '--environment', 'production', '--force', secret ? '--sensitive' : '--no-sensitive', '--yes'], value);
  if (r.code !== 0) {
    console.log(`  ✗ ${name} kaydedilemedi: ${r.out.split('\n').filter(Boolean).slice(-2).join(' ')}`);
    return false;
  }
  console.log(`  ✓ ${name} kaydedildi`);
  return true;
}

async function main(): Promise<void> {
  if (!existsSync('.vercel/project.json')) {
    console.log('Bu klasör bir Vercel projesine bağlı değil. Önce: npx vercel link');
    process.exitCode = 1;
    return;
  }
  console.log(`\nTrello Rapor · Vercel ortam değişkenleri (Production)${DRY ? ' · DENEME, hiçbir şey kaydedilmez' : ''}`);
  console.log('Değerler ekranda * olarak görünür. Bir değeri atlamak ya da mevcut değeri korumak için boş bırakıp Enter\'a basın.\n');

  const listed = await vercel(['env', 'ls', 'production']);
  const exists = (name: string): boolean => new RegExp(`\\b${name}\\b`).test(listed.out);

  let changed = 0;
  for (const spec of SPECS) {
    if (ONLY && !ONLY.has(spec.name)) continue;
    console.log(`${spec.name}${exists(spec.name) ? ' (zaten tanımlı; boş bırakırsanız korunur)' : ''}`);
    console.log(`  ${spec.hint}`);
    for (;;) {
      const value = await ask('  Değer: ', spec.secret);
      if (!value) {
        console.log(exists(spec.name) ? '  – korundu' : '  – atlandı (sonra tekrar çalıştırarak ekleyebilirsiniz)');
        break;
      }
      const problem = spec.check(value);
      if (problem) {
        console.log(`  ! ${problem} Tekrar deneyin ya da boş bırakın.`);
        continue;
      }
      if (spec.confirm && (await ask('  Tekrar: ', spec.secret)) !== value) {
        console.log('  ! İki yazım aynı değil. Baştan girin.');
        continue;
      }
      if (await save(spec.name, value, spec.secret)) changed++;
      break;
    }
    console.log('');
  }

  if (exists('CRON_SECRET')) {
    console.log('CRON_SECRET zaten tanımlı, korunuyor.');
  } else if (await save('CRON_SECRET', cronSecret(), true)) {
    console.log('  (CRON_SECRET kendiliğinden üretildi; Vercel Cron onu kendisi kullanır, bir yere yazmanız gerekmez.)');
    changed++;
  }

  if (!changed) {
    console.log('\nHiçbir değer değişmedi.');
    return;
  }
  const again = AUTO_YES ? 'e' : (await ask('\nYeni değerlerin geçerli olması için site yeniden yayınlansın mı? (E/h) ', false)).toLocaleLowerCase('tr-TR');
  if (again === 'h' || again === 'hayır' || again === 'hayir') {
    console.log('Yeniden yayınlanmadı. Vercel → Deployments → Redeploy ile ya da bu komutu tekrar çalıştırarak yapabilirsiniz.');
    return;
  }
  if (DRY) {
    console.log('(deneme) Site yeniden yayınlanacaktı.');
    return;
  }
  console.log('Yayınlanıyor (1–2 dakika sürebilir)…');
  const deploy = await vercel(['deploy', '--prod', '--yes']);
  if (deploy.code !== 0) {
    console.log(`✗ Yayınlanamadı:\n${deploy.out.split('\n').slice(-8).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`✓ Yayında: ${SITE}`);
  try {
    const health = (await (await fetch(`${SITE}/api/health`)).json()) as { configured: Record<string, boolean> };
    console.log('\nCanlı ayar durumu:');
    for (const [k, v] of Object.entries(health.configured)) console.log(`  ${v ? '✓' : '✗'} ${k}`);
  } catch {
    console.log(`Durumu görmek için: ${SITE}/api/health`);
  }
  console.log(`\nSonraki adım: ${SITE} adresinde panele girip "Önizleme ve gönderim" sayfasında raporu gerçek veriyle açın.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(() => rl.close());
