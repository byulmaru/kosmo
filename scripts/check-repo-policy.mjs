import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

// Built from parts so this file does not contain the token it forbids.
const forbiddenTokens = [['EXPO', 'UPDATES', 'FINGERPRINT', 'OVERRIDE'].join('_')];

function read(root, relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

export function checkProductionReleaseTrigger(root) {
  const file = '.github/workflows/production-release.yml';
  const trigger = parseYaml(read(root, file)).on;
  const events =
    typeof trigger === 'string'
      ? [trigger]
      : Array.isArray(trigger)
        ? trigger
        : Object.keys(trigger ?? {});
  if (events.length === 1 && events[0] === 'workflow_dispatch') {
    return [];
  }
  return [
    `${file}: production release starts only from workflow_dispatch; found ${JSON.stringify(events)}`,
  ];
}

export function checkForbiddenTokens(root) {
  const errors = [];
  for (const token of forbiddenTokens) {
    let output = '';
    try {
      output = execFileSync(
        'git',
        ['grep', '--untracked', '-I', '-n', '-F', '-e', token, '--', '.', ':!*.md', ':!openspec/'],
        { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
    } catch (error) {
      if (error.status === 1) {
        continue;
      }
      throw error;
    }
    for (const match of output.trim().split('\n')) {
      errors.push(`${match}\n  runtimeVersion is a manual generation; do not use ${token}`);
    }
  }
  return errors;
}

const sentryTokenName = /SENTRY_AUTH_TOKEN/i;
const sentryTokenDirsToSkip = new Set(['.git', '.claude', 'dist', 'node_modules']);

function isMapping(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasSentryTokenKey(env) {
  return isMapping(env) && Object.keys(env).some((key) => sentryTokenName.test(key));
}

function listDockerfiles(root) {
  const files = [];
  const visit = (relative) => {
    const entries = fs.readdirSync(path.join(root, relative), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        if (!sentryTokenDirsToSkip.has(entry.name)) {
          visit(child);
        }
      } else if (entry.isFile() && entry.name.startsWith('Dockerfile')) {
        files.push(child);
      }
    }
  };
  visit('');
  return files;
}

function dockerfileInstructions(source) {
  const instructions = [];
  let current = null;
  source.split('\n').forEach((raw, index) => {
    const line = raw.trimEnd();
    if (line.trim() === '' || line.trimStart().startsWith('#')) {
      return;
    }
    current ??= { line: index + 1, text: '' };
    const continued = line.endsWith('\\');
    const part = (continued ? line.slice(0, -1) : line).trim();
    current.text = current.text ? `${current.text} ${part}` : part;
    if (!continued) {
      instructions.push(current);
      current = null;
    }
  });
  if (current !== null) {
    instructions.push(current);
  }
  return instructions;
}

// A token in workflow or job env, or in a build arg, reaches steps beyond the uploader and can persist in image layers.
export function checkSentryTokenBoundary(root) {
  const errors = [];
  const workflowDir = '.github/workflows';
  const workflowsAbsolute = path.join(root, workflowDir);
  const workflows = fs.existsSync(workflowsAbsolute)
    ? fs
        .readdirSync(workflowsAbsolute)
        .filter((name) => name.endsWith('.yml'))
        .sort()
    : [];
  for (const name of workflows) {
    const file = path.join(workflowDir, name);
    const workflow = parseYaml(read(root, file)) ?? {};
    const reason = (where) =>
      `${file}: SENTRY_AUTH_TOKEN must be passed only to the uploader or build step, not workflow- or job-level env (${where})`;
    if (hasSentryTokenKey(workflow.env)) {
      errors.push(reason('top-level env'));
    }
    for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
      if (hasSentryTokenKey(job?.env)) {
        errors.push(reason(`jobs.${jobName}.env`));
      }
      (job?.steps ?? []).forEach((step, index) => {
        const buildArgs = step?.with?.['build-args'];
        if (buildArgs === undefined) {
          return;
        }
        const text = typeof buildArgs === 'string' ? buildArgs : JSON.stringify(buildArgs);
        if (sentryTokenName.test(text)) {
          errors.push(
            `${file}: SENTRY_AUTH_TOKEN must not be a Docker build-arg because it can remain in image layers (jobs.${jobName}.steps[${index}].with.build-args)`,
          );
        }
      });
    }
  }
  for (const file of listDockerfiles(root)) {
    for (const instruction of dockerfileInstructions(read(root, file))) {
      if (/^(ARG|ENV)\s/i.test(instruction.text) && sentryTokenName.test(instruction.text)) {
        errors.push(
          `${file}:${instruction.line}: SENTRY_AUTH_TOKEN must not be set by ARG or ENV because it can remain in image layers; use RUN --mount=type=secret,...,env=SENTRY_AUTH_TOKEN`,
        );
      }
    }
  }
  return errors;
}

export function checkRepositoryPolicy(root) {
  return [
    ...checkProductionReleaseTrigger(root),
    ...checkForbiddenTokens(root),
    ...checkSentryTokenBoundary(root),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = checkRepositoryPolicy(fileURLToPath(new URL('..', import.meta.url)));
  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log('Repository policy checks passed.');
}
