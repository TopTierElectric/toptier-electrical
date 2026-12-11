import fs from 'node:fs';

const ciPath = new URL('../.github/workflows/ci.yml', import.meta.url);
const ci = fs.readFileSync(ciPath, 'utf8');
const required = [
  'npm run build',
  'npm run check:performance-budgets',
  'npm run verify',
  'npm run check:workflows',
  'npm run check:navigation-sim',
  'npm run localseo:ci',
  'npm run check:seo-render',
  'npm run check:integrations',
  'npm run check:route-governance',
  'npm run check:redirects-cloudflare',
  'npm run check:redirect-resolution',
  'npm run test:contact-function',
  'npm run test:middleware',
  'npm run check:review-schema-policy',
  'npm run check:schema-graph',
  'npm run check:image-markup',
  'npm run check:phone-normalization',
  'npm run check:identity-drift',
  'npm run check:sitemap-robots',
  'npm run test',
  'npm run test:e2e:smoke',
  'node scripts/check-audit.mjs',
];

// The commands the workflow actually runs: the value of each `run:` key,
// including multi-line blocks, with commented-out lines ignored. A gate
// that is only mentioned in a comment or inside an `echo` does not count.
const commands = [];
const lines = ci.split(/\r?\n/);
for (let i = 0; i < lines.length; i++) {
  const match = lines[i].match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
  if (!match) continue;
  const value = match[2].trim();
  if (value && !/^[|>][+-]?$/.test(value)) {
    commands.push(value);
    continue;
  }
  const indent = match[1].length;
  for (let j = i + 1; j < lines.length; j++) {
    if (!lines[j].trim()) continue;
    if (lines[j].match(/^\s*/)[0].length <= indent) break;
    const line = lines[j].trim();
    if (!line.startsWith('#')) commands.push(line);
  }
}

const missing = required.filter((cmd) => !commands.includes(cmd));
if (missing.length) {
  console.error('CI workflow missing required PR gates:\n- ' + missing.join('\n- '));
  process.exit(1);
}

console.log('Workflow gate check passed.');
