#!/usr/bin/env node
'use strict';

// Copies only runtime web files into dist/ for Capacitor Android/iOS builds.
// Incremental by size+mtime so repeat runs don't re-copy ~19k unchanged JSON files.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const ROOT_FILES = [
    'index.html',
    'manifest.webmanifest',
    'privacy.html',
    'terms.html',
    'credits.html',
];

const ROOT_DIRS = ['engine', 'styles', 'assets', 'content', 'imports/verbs'];
const EXTRA_RUNTIME_FILES = [
    'imports/dictionary/hungarian-en.json',
    'imports/dictionary/spanish-en.json',
    'imports/dictionary/spanish-verb-homographs.json',
    'skills/families.json',
];
const SKIP_CONTENT_DIRS = new Set(['schemas', 'guides', 'characters', 'backfill_prompts']);
const SKIP_CONTENT_FILES = new Set(['frozen-units.json']);
const SKIP_CONTENT_EXTS = new Set(['.md', '.txt']);

let copied = 0;
let skipped = 0;
let removed = 0;

function copyIfChanged(src, dst) {
    const s = fs.statSync(src);
    if (fs.existsSync(dst)) {
        const d = fs.statSync(dst);
        if (d.size === s.size && Math.abs(d.mtimeMs - s.mtimeMs) < 2000) {
            skipped++;
            return;
        }
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    fs.utimesSync(dst, s.atime, s.mtime);
    copied++;
}

function syncDir(srcDir, dstDir, isContent) {
    fs.mkdirSync(dstDir, { recursive: true });
    const expected = new Set();

    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        if (isContent && entry.isDirectory() && SKIP_CONTENT_DIRS.has(entry.name)) continue;
        if (isContent && entry.isFile() && (SKIP_CONTENT_EXTS.has(path.extname(entry.name).toLowerCase()) || SKIP_CONTENT_FILES.has(entry.name))) continue;

        const src = path.join(srcDir, entry.name);
        const dst = path.join(dstDir, entry.name);
        expected.add(entry.name);

        if (entry.isDirectory()) {
            syncDir(src, dst, isContent);
        } else if (entry.isFile()) {
            copyIfChanged(src, dst);
        }
    }

    for (const entry of fs.readdirSync(dstDir, { withFileTypes: true })) {
        if (!expected.has(entry.name)) {
            fs.rmSync(path.join(dstDir, entry.name), { recursive: true, force: true });
            removed++;
        }
    }
}

fs.mkdirSync(DIST, { recursive: true });

for (const file of ROOT_FILES.concat(EXTRA_RUNTIME_FILES)) {
    const src = path.join(ROOT, file);
    if (fs.existsSync(src)) copyIfChanged(src, path.join(DIST, file));
}

for (const dir of ROOT_DIRS) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) syncDir(src, path.join(DIST, dir), dir === 'content');
}

console.log(`build-mobile: copied ${copied}, unchanged ${skipped}, removed ${removed} -> dist/`);
