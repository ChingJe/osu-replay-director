import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { hornsHashes } from './horns-hashes.ts';

const file = path.join(import.meta.dirname, 'horns-pictures.json');
writeFileSync(file, `${JSON.stringify(hornsHashes(), null, 2)}\n`);
