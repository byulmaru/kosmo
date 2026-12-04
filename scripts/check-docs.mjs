import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const markdownEntries = ['docs', 'memory', 'AGENTS.md', 'CLAUDE.md'];
const domainObjectsDir = 'docs/domain/objects';
const domainDecisionsDir = 'docs/domain/decisions';
const canonicalDomainEntries = [
  'docs/domain/README.md',
  'docs/domain/AGENTS.md',
  domainObjectsDir,
  'docs/domain/policies',
  domainDecisionsDir,
];
// ADR 0024 names the request-scoped DataLoader context, a runtime term rather than a domain boundary.
const contextTermExemptions = new Set([
  'docs/domain/decisions/0024-application-policy-and-runtime-db-boundary.md',
]);
const removedDomainPaths =
  /docs\/features|contexts\/|objects\/search-index\.md|objects\/post-list-definition\.md|objects\/profile-relation-rule\.md/;
const capabilityPermissionName =
  /\.(Visible|Accessible|Usable|Manage|Eligible|EligibleProfile|TargetAvailable|Repliable|RepostSource|SafeScope|HomeViewer|ProfileViewer|PublicExplorer)\b/;
const permissionReference = /`([A-Z][A-Za-z]+(?:\.[A-Za-z]+)+)`/g;
const permissionDefinition = /^\|\s*`([A-Z][A-Za-z]+(?:\.[A-Za-z]+)+)`\s*\|/gm;
// Built from parts so this file does not contain the token it forbids.
const forbiddenTokens = [['EXPO', 'UPDATES', 'FINGERPRINT', 'OVERRIDE'].join('_')];

function listMarkdown(root, entries) {
  const files = [];
  const visit = (relative) => {
    const absolute = path.join(root, relative);
    if (!fs.existsSync(absolute)) {
      return;
    }
    if (fs.statSync(absolute).isDirectory()) {
      for (const entry of fs.readdirSync(absolute).sort()) {
        visit(path.join(relative, entry));
      }
    } else if (relative.endsWith('.md')) {
      files.push(relative);
    }
  };
  entries.forEach(visit);
  return files;
}

function read(root, relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function withoutFencedCode(source) {
  let fence = null;
  return source.split('\n').map((line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === null && marker) {
      fence = marker;
      return '';
    }
    if (fence !== null) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) {
        fence = null;
      }
      return '';
    }
    return line;
  });
}

// Mirrors GitHub's heading anchors so links that render correctly also pass here.
export function headingAnchors(source) {
  const anchors = new Set();
  const seen = new Map();
  for (const line of withoutFencedCode(source)) {
    const heading = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading === undefined) {
      continue;
    }
    const base = heading
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{Letter}\p{Mark}\p{Number}\p{Connector_Punctuation} -]/gu, '')
      .replace(/ /g, '-');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

export function checkMarkdownLinks(root) {
  const errors = [];
  const anchorCache = new Map();
  const anchorsOf = (relative) => {
    if (!anchorCache.has(relative)) {
      anchorCache.set(relative, headingAnchors(read(root, relative)));
    }
    return anchorCache.get(relative);
  };
  for (const file of listMarkdown(root, markdownEntries)) {
    // Match across line breaks because link text often wraps.
    const text = withoutFencedCode(read(root, file)).join('\n');
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = match[1].replace(/^<(.*)>$/, '$1');
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
        continue;
      }
      const [target, anchor] = href.split('#');
      const resolved = target
        ? path.normalize(path.join(path.dirname(file), decodeURI(target)))
        : file;
      const line = text.slice(0, match.index + match[0].length).split('\n').length;
      const where = `${file}:${line}: ${href}`;
      if (!fs.existsSync(path.join(root, resolved))) {
        errors.push(`${where} (missing target)`);
      } else if (
        anchor &&
        resolved.endsWith('.md') &&
        !anchorsOf(resolved).has(decodeURIComponent(anchor))
      ) {
        errors.push(`${where} (missing anchor)`);
      }
    }
  }
  return errors;
}

function domainObjectFiles(root) {
  return listMarkdown(root, [domainObjectsDir]);
}

export function checkDomainPermissions(root) {
  const definitions = new Set();
  const references = new Map();
  const errors = [];
  for (const file of domainObjectFiles(root)) {
    const source = read(root, file);
    for (const [, name] of source.matchAll(permissionDefinition)) {
      definitions.add(name);
    }
    for (const [, name] of source.matchAll(permissionReference)) {
      references.set(name, [...(references.get(name) ?? []), file]);
      if (capabilityPermissionName.test(name)) {
        errors.push(
          `${file}: ${name} names a capability; name the permission after a fact such as Post.Author`,
        );
      }
    }
  }
  for (const [name, files] of [...references].sort(([a], [b]) => a.localeCompare(b))) {
    if (!definitions.has(name)) {
      errors.push(
        `${name} is referenced but not defined in an object permission table <- ${[...new Set(files)].join(', ')}`,
      );
    }
  }
  return errors;
}

export function checkDomainObjectStructure(root) {
  const errors = [];
  for (const file of domainObjectFiles(root)) {
    const source = read(root, file);
    if (/^## 불변 조건$/m.test(source)) {
      errors.push(`${file}: remove the 불변 조건 section; move each item to 행동, 속성 or 관계`);
    }
    if (/미정/.test(source)) {
      errors.push(`${file}: remove the 미정 placeholder; record the open item under 제외/보류`);
    }
    const relationshipHeader = /## 관계\n[\s\S]*?\n(\|[^\n]+\|)/.exec(source)?.[1];
    if (relationshipHeader && !/방향/.test(relationshipHeader)) {
      errors.push(`${file}: the 관계 table needs a 방향 column`);
    }
    if (relationshipHeader && !/cardinality/.test(relationshipHeader)) {
      errors.push(`${file}: the 관계 table needs a cardinality column`);
    }
    const actions = /## 행동\n([\s\S]*?)(?=\n## )/.exec(source)?.[1] ?? '';
    for (const line of actions.split('\n')) {
      if (
        /^\|[^-].*\|/.test(line) &&
        /조회|검색|lookup|Lookup|억제/.test(line.split('|')[1] ?? '')
      ) {
        errors.push(`${file}: 행동 lists only Mutations; move this row to 조회 정책: ${line}`);
      }
    }
  }
  return errors;
}

export function checkDomainTerms(root) {
  const errors = [];
  for (const file of listMarkdown(root, canonicalDomainEntries)) {
    if (contextTermExemptions.has(file)) {
      continue;
    }
    read(root, file)
      .split('\n')
      .forEach((line, index) => {
        if (/context|컨텍스트/i.test(line)) {
          errors.push(
            `${file}:${index + 1}: the domain has no context boundary; name the object or policy instead`,
          );
        }
      });
  }
  for (const file of listMarkdown(root, ['docs/domain'])) {
    if (file.startsWith(path.join('docs', 'domain', 'records'))) {
      continue;
    }
    read(root, file)
      .split('\n')
      .forEach((line, index) => {
        if (removedDomainPaths.test(line)) {
          errors.push(`${file}:${index + 1}: points to a removed domain document path`);
        }
      });
  }
  return errors;
}

export function checkDecisionRecords(root) {
  const errors = [];
  for (const file of listMarkdown(root, [domainDecisionsDir])) {
    const source = read(root, file);
    for (const heading of ['## 상태', '## 날짜']) {
      if (!source.split('\n').includes(heading)) {
        errors.push(`${file}: an ADR needs a "${heading}" section`);
      }
    }
  }
  return errors;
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

export function checkDocs(root) {
  return [
    ...checkMarkdownLinks(root),
    ...checkDomainPermissions(root),
    ...checkDomainObjectStructure(root),
    ...checkDomainTerms(root),
    ...checkDecisionRecords(root),
    ...checkProductionReleaseTrigger(root),
    ...checkForbiddenTokens(root),
    ...checkSentryTokenBoundary(root),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = checkDocs(fileURLToPath(new URL('..', import.meta.url)));
  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log('Documentation and repository contract checks passed.');
}
