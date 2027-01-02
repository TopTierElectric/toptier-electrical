import fs from 'node:fs';
import yaml from 'js-yaml';

const ciPath = process.argv[2] || new URL('../.github/workflows/ci.yml', import.meta.url);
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
  'npm run check:glued-text',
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

// A gate counts only when it is the whole command of its own step, in a job
// that runs on pull requests, with nothing that would skip the step or let
// it fail quietly. A gate that is commented out, echoed, chained after
// another command, or marked `if:` / `continue-on-error:` does not count.
const workflow = yaml.load(fs.readFileSync(ciPath, 'utf8'));
// YAML 1.1 reads the bare key `on` as boolean true.
const triggers = workflow.on ?? workflow[true];
const runsOnPullRequests =
  triggers === 'pull_request' ||
  (Array.isArray(triggers) && triggers.includes('pull_request')) ||
  (triggers && typeof triggers === 'object' && !Array.isArray(triggers) && 'pull_request' in triggers);

const enforced = new Set();
const weakened = new Map();
for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
  const jobSkippable = 'if' in job || job['continue-on-error'];
  for (const step of job.steps ?? []) {
    if (typeof step.run !== 'string') continue;
    const command = step.run.trim();
    if (!required.includes(command)) continue;
    const reasons = [];
    if (!runsOnPullRequests) reasons.push('the workflow does not run on pull_request');
    if (jobSkippable) reasons.push(`job "${jobName}" has if: or continue-on-error:`);
    if ('if' in step) reasons.push('the step has if:');
    if (step['continue-on-error']) reasons.push('the step has continue-on-error:');
    if ('shell' in step) reasons.push('the step overrides shell:');
    if (reasons.length) weakened.set(command, reasons);
    else enforced.add(command);
  }
}

const problems = required
  .filter((command) => !enforced.has(command))
  .map((command) => (weakened.has(command) ? `${command}  (${weakened.get(command).join('; ')})` : command));
if (problems.length) {
  console.error(
    'CI workflow is missing required PR gates, or runs them in a way that cannot fail the build:\n- ' +
      problems.join('\n- ')
  );
  process.exit(1);
}

console.log('Workflow gate check passed.');
