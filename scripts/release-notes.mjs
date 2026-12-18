#!/usr/bin/env node
// Prints the CHANGELOG.md section for a version: the "What's new" of its
// release and of the in-app update notice. Fails if there is none.
//   node scripts/release-notes.mjs 2.8.0
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const version = process.argv[2]?.replace(/^app-v/, '');
if (!version) {
    console.error('Usage: node scripts/release-notes.mjs <version>');
    process.exit(2);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const lines = text.split('\n');
const start = lines.findIndex((l) => l.trim() === `## ${version}`);
if (start === -1) {
    console.error(`CHANGELOG.md has no "## ${version}" section. Add what changed before releasing.`);
    process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
if (end === -1) end = lines.length;
const notes = lines.slice(start + 1, end).join('\n').trim();
if (!notes) {
    console.error(`The "## ${version}" section of CHANGELOG.md is empty.`);
    process.exit(1);
}
process.stdout.write(notes + '\n');
