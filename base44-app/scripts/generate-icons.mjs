// Gera os PNGs do app instalável a partir da logo oficial (public/logo-diniz.png).
// Roda no prebuild: os binários não vão para o Git.
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const source = 'public/logo-diniz.png';
await mkdir('public/icons', { recursive: true });
for (const size of [192, 512]) {
  await sharp(source).resize(size, size).png().toFile(`public/icons/icon-${size}.png`);
}
await sharp(source).resize(180, 180).png().toFile('public/apple-touch-icon.png');
await sharp(source).resize(64, 64).png().toFile('public/favicon.png');
// Maskable: logo menor sobre o fundo papel, dentro da zona segura.
const inner = await sharp(source).resize(410, 410).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#faf6ee' } })
  .composite([{ input: inner, left: 51, top: 51 }])
  .png().toFile('public/icons/icon-maskable-512.png');
console.log('Ícones do app gerados.');
