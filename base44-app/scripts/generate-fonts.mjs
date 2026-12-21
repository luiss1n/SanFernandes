// Gera os WOFF2 das fontes a partir dos TTF (public/fonts/*.ttf).
// Roda no prebuild: os binários gerados não vão para o Git, igual aos ícones.
import { readFile, writeFile } from 'node:fs/promises';
import { compress } from 'wawoff2';

for (const name of ['manrope', 'space-grotesk']) {
  const ttf = await readFile(`public/fonts/${name}.ttf`);
  const woff2 = await compress(ttf);
  await writeFile(`public/fonts/${name}.woff2`, woff2);
  console.log(`public/fonts/${name}.woff2: ${ttf.length} -> ${woff2.length} bytes`);
}
