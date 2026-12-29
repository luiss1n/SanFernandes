import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url));
const readText = async path => (await read(path)).toString('utf8');

// Dimensões de um PNG lidas do cabeçalho IHDR, sem depender de biblioteca.
function pngSize(buffer) {
  assert.deepEqual([...buffer.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'assinatura PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('manifest válido com identidade, cores e ícones gerados no build', async () => {
  const manifest = JSON.parse(await readText('../public/manifest.webmanifest'));
  assert.equal(manifest.name, 'DINIZ BARBEARIA');
  assert.equal(manifest.short_name, 'DINIZ');
  assert.equal(manifest.lang, 'pt-BR');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.theme_color, '#faf6ee');
  assert.equal(manifest.background_color, '#faf6ee');

  const byPurpose = purpose => manifest.icons.filter(icon => icon.purpose === purpose);
  assert.ok(byPurpose('any').some(icon => icon.sizes === '192x192'), 'ícone any 192');
  assert.ok(byPurpose('any').some(icon => icon.sizes === '512x512'), 'ícone any 512');
  assert.ok(byPurpose('maskable').some(icon => icon.sizes === '512x512'), 'ícone maskable 512');

  // Os PNGs são gerados no prebuild a partir da logo oficial.
  const generator = await readText('../scripts/generate-icons.mjs');
  for (const icon of manifest.icons) {
    assert.equal(icon.type, 'image/png');
    assert.ok(generator.includes(icon.src.split('/').pop().replace(/-\d+\.png$/, '')), `${icon.src} é gerado`);
    try {
      const [width, height] = icon.sizes.split('x').map(Number);
      assert.deepEqual(pngSize(await read(`../public${icon.src}`)), { width, height });
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
});

test('ícones nascem da logo oficial recortada, sem aproximação SVG', async () => {
  const generator = await readText('../scripts/generate-icons.mjs');
  assert.match(generator, /public\/logo-diniz\.png/);
  assert.match(generator, /apple-touch-icon\.png/);
  assert.match(generator, /favicon\.png/);
  assert.deepEqual(pngSize(await read('../public/logo-diniz.png')), { width: 1024, height: 1024 });
  try { assert.deepEqual(pngSize(await read('../public/apple-touch-icon.png')), { width: 180, height: 180 }); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  try { assert.deepEqual(pngSize(await read('../public/favicon.png')), { width: 64, height: 64 }); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const html = await readText('../index.html');
  assert.match(html, /<link rel="icon" type="image\/png" sizes="64x64" href="\/favicon\.png">/);
  assert.match(html, /class="brand-logo" src="\/logo-diniz\.png"/);
  assert.doesNotMatch(html, /brand-text|favicon\.svg/, 'logo já traz nome e tagline, sem duplicar');
  const app = await readText('../src/app.js');
  assert.match(app, /class="footer-logo" src="\/logo-diniz\.png"/);
  assert.match(app, /class="beta-logo" src="\/logo-diniz\.png"/);
  assert.doesNotMatch(app, /brand-seal|footer-name/, 'sem selo aproximado nem nome repetido');
});

test('index.html liga manifest, ícone Apple e metas de app', async () => {
  const html = await readText('../index.html');
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="default">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="DINIZ BARBEARIA">/);
});

test('service worker nunca cacheia API, auth ou navegação', async () => {
  const sw = await readText('../public/sw.js');
  // Fora da origem (Supabase/Google), não-GET, /api/ e retorno do OAuth
  // (?code=) ficam sem interceptação.
  assert.match(sw, /request\.method !== 'GET'/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw, /url\.searchParams\.has\('code'\)/);
  // Sem precache: nada de caches.add/addAll prendendo HTML/JS de versão velha.
  assert.doesNotMatch(sw, /cache\.add(All)?\(/);
  // Navegação é network-first com fallback offline embutido, sem cache.put dela.
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /Sem conexão/);
});

test('registro do service worker só em produção e sem quebrar o app', async () => {
  const app = await readText('../src/app.js');
  // Verificador de versão roda em produção independente do SW: se o
  // registro falhar, ninguém fica preso em versão velha.
  assert.match(app, /if \(import\.meta\.env\.PROD\) \{/);
  assert.match(app, /updateCheckUrl\(\)/);
  assert.match(app, /freshPageUrl\(location\.pathname, location\.hash\)/);
  assert.match(app, /shouldDeferReload/);
  assert.match(app, /'serviceWorker' in navigator/);
  assert.match(app, /navigator\.serviceWorker\.register\('\/sw\.js', \{ updateViaCache: 'none' \}\)/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /pageshow/);
  assert.match(app, /registration\.update\(\)/);
});
