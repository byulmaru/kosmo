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

function readWorkflows(root) {
  const workflowDir = '.github/workflows';
  const workflowsAbsolute = path.join(root, workflowDir);
  if (!fs.existsSync(workflowsAbsolute)) {
    return [];
  }
  return fs
    .readdirSync(workflowsAbsolute)
    .filter((name) => name.endsWith('.yml'))
    .sort()
    .map((name) => {
      const file = path.join(workflowDir, name);
      return { file, workflow: parseYaml(read(root, file)) ?? {} };
    });
}

// A token in workflow or job env, or in a build arg, reaches steps beyond the uploader and can persist in image layers.
export function checkSentryTokenBoundary(root) {
  const errors = [];
  for (const { file, workflow } of readWorkflows(root)) {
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

const sentryReleaseCommitsWorkflow = '.github/workflows/sentry-release-commits.yml';
const releaseNames = new Set(['SENTRY_RELEASE', 'EXPO_PUBLIC_SENTRY_RELEASE']);
const releaseValues = new Set([
  '${{ github.sha }}',
  '${{ inputs.source_sha }}',
  '${{ github.event.workflow_run.head_sha }}',
  '${{ env.SENTRY_RELEASE }}',
]);

function releaseAssignments(workflow) {
  const assignments = [];
  const fromEnv = (env, where) => {
    if (isMapping(env)) {
      for (const [name, value] of Object.entries(env)) {
        if (releaseNames.has(name)) {
          assignments.push({ name, value: String(value).trim(), where });
        }
      }
    }
  };
  fromEnv(workflow.env, 'env');
  for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
    fromEnv(job?.env, `jobs.${jobName}.env`);
    (job?.steps ?? []).forEach((step, index) => {
      const where = `jobs.${jobName}.steps[${index}]`;
      fromEnv(step?.env, `${where}.env`);
      const buildArgs = step?.with?.['build-args'];
      if (typeof buildArgs === 'string') {
        for (const line of buildArgs.split('\n')) {
          const [name, ...value] = line.trim().split('=');
          if (releaseNames.has(name)) {
            assignments.push({
              name,
              value: value.join('=').trim(),
              where: `${where}.with.build-args`,
            });
          }
        }
      }
    });
  }
  return assignments;
}

// Sentry releases and their Code Mappings assume the release is the full commit SHA of the built source.
export function checkSentryReleaseValues(root) {
  const errors = [];
  for (const { file, workflow } of readWorkflows(root)) {
    for (const { name, value, where } of releaseAssignments(workflow)) {
      if (!releaseValues.has(value)) {
        errors.push(
          `${file}: ${name} must be one of ${[...releaseValues].join(', ')}; found ${JSON.stringify(value)} (${where})`,
        );
      }
    }
  }
  return errors;
}

// A Sentry release gets commits only when the workflow that names it triggers the commit linker.
export function checkSentryReleaseCommitLink(root) {
  const workflows = readWorkflows(root);
  const linker = workflows.find(({ file }) => file === sentryReleaseCommitsWorkflow)?.workflow;
  const linked = new Set(linker?.on?.workflow_run?.workflows ?? []);
  const errors = [];
  for (const { file, workflow } of workflows) {
    if (file === sentryReleaseCommitsWorkflow) {
      continue;
    }
    const createsRelease = releaseAssignments(workflow).some(
      ({ name }) => name === 'SENTRY_RELEASE',
    );
    const triggers = isMapping(workflow.on) ? Object.keys(workflow.on) : [workflow.on].flat();
    const reusableOnly = triggers.length === 1 && triggers[0] === 'workflow_call';
    if (createsRelease && !reusableOnly && !linked.has(workflow.name)) {
      errors.push(
        `${file}: workflow "${workflow.name}" sets SENTRY_RELEASE but is not in ${sentryReleaseCommitsWorkflow} on.workflow_run.workflows`,
      );
    }
  }
  return errors;
}

// Deploy Dev and Production release gate on the Docker Build conclusion, so a Sentry outage there blocks deploys.
export function checkDockerBuildHasNoSentryCalls(root) {
  const file = '.github/workflows/docker-build.yml';
  const workflow = readWorkflows(root).find((entry) => entry.file === file)?.workflow ?? {};
  const errors = [];
  for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
    (job?.steps ?? []).forEach((step, index) => {
      if (
        /sentry-cli|@sentry\/cli/.test(step?.run ?? '') ||
        /^getsentry\//.test(step?.uses ?? '')
      ) {
        errors.push(
          `${file}: jobs.${jobName}.steps[${index}] calls Sentry; move it to ${sentryReleaseCommitsWorkflow} so deploy gates do not depend on Sentry`,
        );
      }
    });
  }
  return errors;
}

// The Sentry Code Mapping for server runtimes strips this stack root.
export function checkServerWorkdir(root) {
  const workdirs = dockerfileInstructions(read(root, 'Dockerfile')).filter(({ text }) =>
    /^WORKDIR\s/i.test(text),
  );
  if (workdirs.length === 0) {
    return ['Dockerfile: WORKDIR /app is required by the Sentry Code Mapping stack root'];
  }
  return workdirs
    .filter(({ text }) => text.split(/\s+/)[1] !== '/app')
    .map(
      ({ line, text }) =>
        `Dockerfile:${line}: ${text} breaks the Sentry Code Mapping stack root /app/; keep WORKDIR /app`,
    );
}

export function checkRepositoryPolicy(root) {
  return [
    ...checkProductionReleaseTrigger(root),
    ...checkForbiddenTokens(root),
    ...checkSentryTokenBoundary(root),
    ...checkSentryReleaseValues(root),
    ...checkSentryReleaseCommitLink(root),
    ...checkDockerBuildHasNoSentryCalls(root),
    ...checkServerWorkdir(root),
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
