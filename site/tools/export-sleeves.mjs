#!/usr/bin/env node
/**
 * Exports all 15 monochrome sleeve drawings from ../../src/ui/covers.ts
 * into ../assets/sleeves/<key>.svg.
 *
 * Run from the repo root: node site/tools/export-sleeves.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const outDir = resolve(__dirname, '../assets/sleeves');

mkdirSync(outDir, { recursive: true });

// Dynamically import covers.ts using Node's native TypeScript type-stripping
// (or fallback by importing via a tiny inline data transform if needed).
const coversModuleUrl = new URL('../../src/ui/covers.ts', import.meta.url);
const covers = await import(coversModuleUrl);

const keyForName = {
  Strings: 'strings',
  Eclipse: 'eclipse',
  Cut: 'cut',
  Split: 'split',
  Ribbon: 'ribbon',
  Fan: 'fan',
  Dots: 'dots',
  Grid: 'grid',
  Grooves: 'grooves',
  Roll: 'roll',
  Contours: 'contours',
  Stack: 'stack',
  Arcs: 'arcs',
  Field: 'field',
  Cadence: 'mark',
};

const all = covers.wallColumns.flat();
for (const sleeve of all) {
  const key = keyForName[sleeve.name];
  if (!key) throw new Error(`Unknown sleeve name: ${sleeve.name}`);
  const prefix = 'data:image/svg+xml,';
  if (!sleeve.address.startsWith(prefix)) {
    throw new Error(`Unexpected address format for ${sleeve.name}`);
  }
  const svg = decodeURIComponent(sleeve.address.slice(prefix.length));
  writeFileSync(resolve(outDir, `${key}.svg`), svg + '\n', 'utf8');
  console.log(`exported ${key}.svg (${svg.length} bytes)`);
}

console.log(`Done: ${all.length} sleeves in ${outDir} (source: ${repoRoot}/src/ui/covers.ts)`);
