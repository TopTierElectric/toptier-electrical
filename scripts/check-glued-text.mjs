#!/usr/bin/env node
// Fails when visible words have run together around an inline tag in the
// built HTML, for example "seepanel upgrades" or "Hudsonville,Zeeland".
//
// Why this exists: Astro compresses HTML by dropping whitespace that
// contains a line break, including the whitespace between a word and an
// inline tag on the next line. In a .astro template this:
//
//     Jobs we've done in Grand Rapids include a
//     <a href="/x">generator interlock installation</a>.
//
// renders as "include agenerator interlock installation". Prettier and
// ESLint are both happy with that source, and a text check that replaces
// tags with spaces cannot see it, so it reached production more than once.
// The fix in the source is an explicit {' '} at the line break, or keeping
// the word and the tag on one line.
//
// Run after `npm run build`.

import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.argv[2] || 'dist');
if (!fs.existsSync(distDir)) {
  console.error(`${distDir} not found. Run \`npm run build\` first.`);
  process.exit(1);
}

const htmlFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith('.html')) htmlFiles.push(full);
  }
})(distDir);

// Inline tags whose neighbours are ordinary running text.
const INLINE = '(?:a|strong|em|b|i)';
// A word character, or punctuation that is always followed by a space in
// running text, directly before an opening inline tag.
const BEFORE_OPEN = new RegExp(`[A-Za-z0-9,;:]<${INLINE}(?:\\s[^>]*)?>`, 'g');
// A word character or an opening bracket directly after a closing inline tag.
const AFTER_CLOSE = new RegExp(`</${INLINE}>[A-Za-z0-9(]`, 'g');

const stripNonText = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

const plain = (fragment) =>
  fragment
    .replace(/<[^>]+>/g, '¦')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');

const problems = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  if (!bodyMatch) continue;
  const body = stripNonText(bodyMatch[1]);
  for (const pattern of [BEFORE_OPEN, AFTER_CLOSE]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(body))) {
      const start = Math.max(0, match.index - 50);
      const end = Math.min(body.length, match.index + match[0].length + 50);
      problems.push(`${path.relative(distDir, file)}: …${plain(body.slice(start, end)).trim()}…`);
    }
  }
}

if (problems.length) {
  console.error(
    `Glued-text check failed: ${problems.length} place(s) where words run together around an inline tag ` +
      `(¦ marks where a tag starts or ends).\n` +
      `Fix in the .astro or .mdx source with {' '} at the line break, or keep the word and the tag on one line.\n`
  );
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}

console.log(`Glued-text check passed for ${htmlFiles.length} built pages.`);
