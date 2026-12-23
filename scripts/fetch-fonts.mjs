/**
 * Downloads the two Noto Sans weights the bill renderer needs.
 * They are committed to the repo so Vercel's Linux runtime - which ships
 * almost no fonts - renders the bill identically to a Windows machine.
 * Noto Sans is licensed under the SIL Open Font License 1.1.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FONT_DIR = fileURLToPath(new URL('../assets/fonts/', import.meta.url));

const FONTS = [
  { file: 'NotoSans-Regular.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/noto-sans@latest/latin-400-normal.ttf' },
  { file: 'NotoSans-Bold.ttf', url: 'https://cdn.jsdelivr.net/fontsource/fonts/noto-sans@latest/latin-700-normal.ttf' },
];

await fs.mkdir(FONT_DIR, { recursive: true });

for (const { file, url } of FONTS) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status} from ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000) throw new Error(`${file}: suspiciously small (${buf.length} bytes)`);
  await fs.writeFile(path.join(FONT_DIR, file), buf);
  console.log(`saved ${file} (${buf.length} bytes)`);
}
