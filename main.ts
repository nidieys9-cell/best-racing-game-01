// APEX GRAND TOUR — program entrypoint (Node 22, standard library only).
// Copies game/ and screenshots/ from this repository to the output
// directory and writes /output/dossier.json with buildDossier from
// vendor/makefun-game.ts. Deterministic: two runs write identical bytes.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const caps = {
  text_max_bytes: 1572864, // dossier text cap: 1.5 MiB
  screenshots: { max: 4, max_bytes: 262144 }, // each shot at most 256 KiB
  game_max_files: 993,
  game_max_bytes: 50331648, // game/ at most 48 MiB
  game_path_max_bytes: 1000,
};

mkdirSync(join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
cpSync(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
console.log(`apex-grand-tour: wrote ${outDir}/dossier.json`);
