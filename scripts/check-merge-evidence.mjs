import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const WAIVED_LABEL = 'merge-evidence:waived';
const MARKER = /<!--\s*kosmo-merge-evidence v1 head=([0-9a-f]{40})\s*-->/;
// 마커는 누구나 코멘트로 달 수 있으므로 PR 작성자와 저장소 권한자의 코멘트만 인정한다.
// 조직 멤버십이 비공개면 GITHUB_TOKEN에는 MEMBER로 보이지 않을 수 있어 PR 작성자를 따로 인정한다.
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const DOCS_ONLY = [/\.md$/, /^docs\//, /^memory\//, /^openspec\//];
// apps/web은 Hono BFF라 화면이 없다. 화면은 apps/app(Expo)과 apps/admin(SvelteKit)에만 있다.
const UI_PATHS = [/^apps\/app\/(?:src|assets|public|locales)\//, /^apps\/admin\/src\//];
const NOT_UI = [
  /\.test\.[cm]?[jt]sx?$/,
  /\/__generated__\//,
  /\/__tests__\//,
  /(?:^|\/)(?:\+server|[^/]+\.server)\.[jt]s$/,
];
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const H2 = /^##\s+(.+?)\s*#*\s*$/;
const OPEN_FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/;
const IMAGE = /!\[[^\]]*\]\(\s*https:\/\/[^\s)]+|<img\b[^>]*\bsrc=["']https:\/\/[^"']+/i;
const FORMAT_GUIDE = 'memory/git-pr-workflow.md의 "Merge Evidence" 형식';

function isClosingFence(line, open) {
  const trimmed = line.trim();
  return (
    trimmed.length >= open.length &&
    [...trimmed].every((char) => char === open[0]) &&
    trimmed.startsWith(open)
  );
}

// 펜스 안의 `##`는 헤딩이 아니므로 펜스를 따라가며 섹션을 자른다.
function splitSections(body) {
  const sections = new Map();
  let current = null;
  let fence = null;
  for (const line of body.replace(HTML_COMMENT, '').split(/\r?\n/)) {
    if (fence) {
      if (isClosingFence(line, fence)) {
        fence = null;
      }
    } else {
      const open = OPEN_FENCE.exec(line);
      if (open) {
        fence = open[1];
      } else {
        const heading = H2.exec(line);
        if (heading) {
          current = heading[1].trim().toLowerCase();
          sections.set(current, []);
          continue;
        }
      }
    }
    if (current) {
      sections.get(current).push(line);
    }
  }
  return new Map([...sections].map(([name, lines]) => [name, lines.join('\n')]));
}

function withoutCode(text) {
  const kept = [];
  let fence = null;
  for (const line of text.split('\n')) {
    if (fence) {
      if (isClosingFence(line, fence)) {
        fence = null;
      }
      continue;
    }
    const open = OPEN_FENCE.exec(line);
    if (open) {
      fence = open[1];
    } else {
      kept.push(line.replace(/(`+).*?\1/g, ''));
    }
  }
  return kept.join('\n');
}

function mermaidBlocks(text) {
  const blocks = [];
  let fence = null;
  let isMermaid = false;
  let lines = [];
  for (const line of text.split('\n')) {
    if (fence) {
      if (isClosingFence(line, fence)) {
        if (isMermaid) {
          blocks.push(lines.join('\n'));
        }
        fence = null;
      } else if (isMermaid) {
        lines.push(line);
      }
      continue;
    }
    const open = OPEN_FENCE.exec(line);
    if (open) {
      fence = open[1];
      isMermaid = open[2].toLowerCase() === 'mermaid';
      lines = [];
    }
  }
  return blocks;
}

// mermaid는 v1 `stateDiagram`도 같은 diagramType으로 돌려주므로 선언 줄을 직접 본다.
function diagramDeclaration(source) {
  const lines = source.split('\n');
  let index = 0;
  const skipBlankAndDirectives = () => {
    while (index < lines.length && (!lines[index].trim() || lines[index].trim().startsWith('%%'))) {
      index += 1;
    }
  };
  skipBlankAndDirectives();
  if (lines[index]?.trim() === '---') {
    index += 1;
    while (index < lines.length && lines[index].trim() !== '---') {
      index += 1;
    }
    index += 1;
    skipBlankAndDirectives();
  }
  return lines[index]?.trim() ?? '';
}

let mermaidModule;
function loadMermaid() {
  // mermaid가 쓰는 DOMPurify는 import 시점의 전역 window에 묶이므로 jsdom을 먼저 전역에 둔다.
  mermaidModule ??= (async () => {
    const { JSDOM } = await import('jsdom');
    const { window } = new JSDOM('');
    global.window ??= window;
    global.document ??= window.document;
    return (await import('mermaid')).default;
  })();
  return mermaidModule;
}

async function stateDiagramError(source) {
  if (diagramDeclaration(source) !== 'stateDiagram-v2') {
    return '첫 선언 줄이 `stateDiagram-v2`가 아닙니다.';
  }
  const mermaid = await loadMermaid();
  try {
    const { diagramType } = await mermaid.parse(source);
    return diagramType === 'stateDiagram' ? null : `${diagramType}로 해석됩니다.`;
  } catch (error) {
    return String(error?.message ?? error)
      .split('\n')
      .slice(0, 3)
      .join(' ');
  }
}

export function requiredEvidence({ files, labels, authorType }) {
  if (authorType === 'Bot') {
    return { exempt: 'bot이 연 PR' };
  }
  if (labels.includes(WAIVED_LABEL)) {
    return { exempt: `${WAIVED_LABEL} 라벨` };
  }
  if (files.length > 0 && files.every((file) => DOCS_ONLY.some((pattern) => pattern.test(file)))) {
    return { exempt: '문서만 바뀐 PR' };
  }
  const uiFile = files.find(
    (file) =>
      UI_PATHS.some((pattern) => pattern.test(file)) &&
      !NOT_UI.some((pattern) => pattern.test(file)),
  );
  return { exempt: null, uiFile: uiFile ?? null };
}

export async function evaluateMergeEvidence({
  headSha,
  comments,
  files,
  labels,
  authorType,
  authorLogin,
}) {
  const required = requiredEvidence({ files, labels, authorType });
  const result = { headSha, exempt: required.exempt, evidenceUrl: null, errors: [] };
  if (required.exempt) {
    return { ok: true, ...result };
  }

  const marked = comments
    .map((comment) => ({ ...comment, head: MARKER.exec(comment.body ?? '')?.[1] }))
    .filter((comment) => comment.head);
  const trusted = marked.filter(
    (comment) =>
      comment.author === authorLogin || TRUSTED_ASSOCIATIONS.has(comment.authorAssociation),
  );
  const evidence = trusted.findLast((comment) => comment.head === headSha);
  if (!evidence) {
    if (trusted.length > 0) {
      result.errors.push(
        `증거 코멘트가 현재 head ${headSha}가 아니라 ${trusted.at(-1).head}에 묶여 있습니다. 새 head로 증거를 갱신하세요.`,
      );
    } else if (marked.length > 0) {
      result.errors.push(
        '마커가 있는 코멘트는 있지만 PR 작성자나 저장소 권한자(OWNER, MEMBER, COLLABORATOR)가 쓴 것이 아닙니다.',
      );
    } else {
      result.errors.push(
        `증거 코멘트가 없습니다. \`<!-- kosmo-merge-evidence v1 head=${headSha} -->\`로 시작하는 코멘트를 ${FORMAT_GUIDE}으로 남기세요.`,
      );
    }
    return { ok: false, ...result };
  }

  result.evidenceUrl = evidence.url ?? null;
  const sections = splitSections(evidence.body);
  if (!sections.get('interrogate')?.trim()) {
    result.errors.push('`## interrogate` 섹션에 결과가 없습니다.');
  }
  const blocks = mermaidBlocks(sections.get('statechart') ?? '');
  if (blocks.length === 0) {
    result.errors.push('`## statechart` 섹션에 닫힌 ```mermaid 블록이 없습니다.');
  }
  for (const [index, block] of blocks.entries()) {
    const error = await stateDiagramError(block);
    if (error) {
      result.errors.push(`statechart ${index + 1}번째 mermaid 블록: ${error}`);
    }
  }
  if (required.uiFile && !IMAGE.test(withoutCode(sections.get('screenshots') ?? ''))) {
    result.errors.push(
      `UI 파일(${required.uiFile})이 바뀌었는데 \`## screenshots\` 섹션에 https 이미지가 없습니다.`,
    );
  }
  return { ok: result.errors.length === 0, ...result };
}

function ghApiLines(args) {
  return execFileSync('gh', ['api', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\n')
    .filter(Boolean);
}

export function fetchPullRequest(repo, number) {
  const [summary] = ghApiLines([
    `repos/${repo}/pulls/${number}`,
    '--jq',
    '{headSha: .head.sha, authorType: .user.type, authorLogin: .user.login, labels: [.labels[].name]} | tojson',
  ]);
  // 이름이 바뀐 파일은 옛 경로도 변경으로 본다. UI 파일을 밖으로 옮긴 PR도 화면이 바뀐다.
  const files = ghApiLines([
    '--paginate',
    `repos/${repo}/pulls/${number}/files?per_page=100`,
    '--jq',
    '.[] | {filename, previous_filename} | tojson',
  ])
    .map((line) => JSON.parse(line))
    .flatMap((file) => [file.filename, file.previous_filename].filter(Boolean));
  const comments = ghApiLines([
    '--paginate',
    `repos/${repo}/issues/${number}/comments?per_page=100`,
    '--jq',
    '.[] | {body, author: .user.login, authorAssociation: .author_association, url: .html_url} | tojson',
  ]).map((line) => JSON.parse(line));
  return { ...JSON.parse(summary), files, comments };
}

function formatReport(result) {
  const lines = ['## Merge evidence', '', `- head: \`${result.headSha}\``];
  if (result.exempt) {
    lines.push(`- 결과: 통과 (면제: ${result.exempt})`);
  } else if (result.ok) {
    lines.push('- 결과: 통과', `- 증거: ${result.evidenceUrl}`);
  } else {
    lines.push('- 결과: 실패', ...result.errors.map((error) => `- ${error}`));
  }
  return lines.join('\n');
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      repo: { type: 'string' },
      pr: { type: 'string' },
      head: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
  });
  if (!/^[\w.-]+\/[\w.-]+$/.test(values.repo ?? '') || !/^\d+$/.test(values.pr ?? '')) {
    throw new Error('--repo <owner/name>과 --pr <번호>가 필요합니다.');
  }
  if (values.head !== undefined && !/^[0-9a-f]{40}$/.test(values.head)) {
    throw new Error('--head는 40자 commit SHA여야 합니다.');
  }
  const pullRequest = fetchPullRequest(values.repo, values.pr);
  const result = await evaluateMergeEvidence({
    ...pullRequest,
    headSha: values.head ?? pullRequest.headSha,
  });
  console.log(values.json ? JSON.stringify(result) : formatReport(result));
  return result.ok ? 0 : 1;
}

function isEntryPoint() {
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1] ?? '');
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`Merge evidence check could not run: ${error.message}`);
      process.exitCode = 2;
    },
  );
}
