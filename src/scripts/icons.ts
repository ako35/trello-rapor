/**
 * Telefona kurulan uygulamanın (PWA) simgelerini üretir: renk geçişli kare üzerinde üç beyaz sütun,
 * paneldeki logoyla (app/_components/brand.tsx) aynı işaret. Bağımlılık yok: her piksel kenar
 * yumuşatmalı çizilip PNG olarak yazılır. Simge değişirse: npm run icons
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

type Rgb = [number, number, number];

/** --color-accent → --color-accent-2 (app/globals.css), sol üstten sağ alta */
const FROM: Rgb = [0x1f, 0x4e, 0xd8];
const TO: Rgb = [0x6d, 0x28, 0xd9];

/** brand.tsx'teki 28×28 işaretin sütunları: x, y, genişlik, yükseklik, beyazın opaklığı */
const BARS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [2.4, 3.6, 5.6, 14, 1],
  [11.2, 3.6, 5.6, 9, 0.85],
  [20, 3.6, 5.6, 19, 0.7],
];
/** Sütunların kapladığı alan ve köşe yarıçapı (aynı 28'lik birimde) */
const MARK = { x: 2.4, y: 3.6, w: 23.2, h: 19, r: 1.6 };

export interface IconSpec {
  /** Proje köküne göre yol */
  file: string;
  size: number;
  /** Arka plan köşe yarıçapı, kenara oranla; 0 = tam kare (iOS ve Android maskesi kendisi yuvarlar) */
  corner: number;
  /** İşaretin genişliği, kenara oranla */
  mark: number;
}

export const ICONS: readonly IconSpec[] = [
  { file: 'public/icons/icon-192.png', size: 192, corner: 0.22, mark: 0.5 },
  { file: 'public/icons/icon-512.png', size: 512, corner: 0.22, mark: 0.5 },
  // Maskelenebilir: Android simgeyi daireye/damlaya kırpar; işaret ortadaki güvenli alanda (%80) kalır
  { file: 'public/icons/maskable-512.png', size: 512, corner: 0, mark: 0.44 },
  // iOS ana ekran simgesi: saydamlık siyaha döner, bu yüzden tam kare
  { file: 'app/apple-icon.png', size: 180, corner: 0, mark: 0.5 },
  // Tarayıcı sekmesi simgesi: küçük boyutta seçilsin diye işaret daha büyük
  { file: 'app/icon.png', size: 64, corner: 0.22, mark: 0.64 },
];

/** Kenar yumuşatma: her piksel 4×4 örnekle */
const SS = 4;

function inRoundRect(px: number, py: number, x: number, y: number, w: number, h: number, r: number): boolean {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

/** RGBA pikselleri (satır satır) */
export function renderIcon({ size, corner, mark }: IconSpec): Buffer {
  const scale = (size * mark) / MARK.w;
  const ox = (size - MARK.w * scale) / 2 - MARK.x * scale;
  const oy = (size - MARK.h * scale) / 2 - MARK.y * scale;
  const radius = size * corner;
  const bars = BARS.map(([x, y, w, h, a]) => ({ x: ox + x * scale, y: oy + y * scale, w: w * scale, h: h * scale, a }));
  const r = MARK.r * scale;
  const out = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let covered = 0;
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          const px = x + (i + 0.5) / SS;
          const py = y + (j + 0.5) / SS;
          if (!inRoundRect(px, py, 0, 0, size, size, radius)) continue;
          const t = (px + py) / (2 * size);
          let c: Rgb = [FROM[0] + (TO[0] - FROM[0]) * t, FROM[1] + (TO[1] - FROM[1]) * t, FROM[2] + (TO[2] - FROM[2]) * t];
          const bar = bars.find((b) => inRoundRect(px, py, b.x, b.y, b.w, b.h, r));
          if (bar) c = [c[0] + (255 - c[0]) * bar.a, c[1] + (255 - c[1]) * bar.a, c[2] + (255 - c[2]) * bar.a];
          sr += c[0];
          sg += c[1];
          sb += c[2];
          covered++;
        }
      }
      if (!covered) continue;
      const o = (y * size + x) * 4;
      out[o] = Math.round(sr / covered);
      out[o + 1] = Math.round(sg / covered);
      out[o + 2] = Math.round(sb / covered);
      out[o + 3] = Math.round((255 * covered) / (SS * SS));
    }
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** 8 bit RGBA PNG */
export function encodePng(size: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit derinliği
  ihdr[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // src/scripts → proje kökü (derlenmiş dist/scripts için de aynı)
  const root = new URL('../../', import.meta.url);
  for (const spec of ICONS) {
    const path = fileURLToPath(new URL(spec.file, root));
    mkdirSync(dirname(path), { recursive: true });
    const png = encodePng(spec.size, renderIcon(spec));
    writeFileSync(path, png);
    console.log(`${spec.file}  ${spec.size}×${spec.size}  ${(png.length / 1024).toFixed(1)} KB`);
  }
}
