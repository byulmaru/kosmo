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
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const MARKER_GLOBAL = new RegExp(MARKER.source, 'g');
const IMG_OPEN = /<img\b/iy;
const ATTRIBUTE = /[\s/]*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`=]+)))?/y;
const FORMAT_GUIDE = 'memory/git-pr-workflow.md의 "Merge Evidence" 형식';

let markedModule;
async function loadMarked() {
  // 면제 PR은 파싱이 필요 없으므로, node_modules 없는 체크아웃에서도 면제 판정은 돌게 늦게 불러온다.
  markedModule ??= import('marked').then((module) => module.marked);
  return markedModule;
}

function* walk(tokens = []) {
  for (const token of tokens) {
    yield token;
    yield* walk(token.tokens);
    yield* walk(token.items);
    for (const cell of [...(token.header ?? []), ...(token.rows ?? []).flat()]) {
      yield* walk(cell.tokens);
    }
  }
}

function markerHeads(tokens) {
  const heads = [];
  for (const token of walk(tokens)) {
    if (token.type === 'html') {
      for (const match of token.raw.matchAll(MARKER_GLOBAL)) {
        heads.push(match[1]);
      }
    }
  }
  return heads;
}

function splitSections(tokens) {
  const sections = new Map();
  let current = null;
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth === 2) {
      current = token.text.trim().toLowerCase();
      sections.set(current, []);
    } else if (current) {
      sections.get(current).push(token);
    }
  }
  return sections;
}

function hasVisibleText(tokens) {
  return [...walk(tokens)].some((token) => {
    if (token.tokens || token.items) {
      return false;
    }
    const text = token.type === 'html' ? token.raw.replace(HTML_COMMENT, '') : (token.text ?? '');
    return text.trim() !== '';
  });
}

// 닫는 펜스가 없으면 GFM은 문서 끝까지를 코드로 보지만, 증거로는 닫힌 블록만 인정한다.
function isClosedFence(raw) {
  const lines = raw.trimEnd().split('\n');
  const open = /^ {0,3}(`{3,}|~{3,})/.exec(lines[0])?.[1];
  const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines.at(-1))?.[1];
  return Boolean(
    open && close && lines.length > 1 && close[0] === open[0] && close.length >= open.length,
  );
}

function mermaidBlocks(tokens) {
  return tokens
    .filter(
      (token) =>
        token.type === 'code' &&
        token.codeBlockStyle !== 'indented' &&
        token.lang?.trim().split(/\s+/)[0].toLowerCase() === 'mermaid' &&
        isClosedFence(token.raw),
    )
    .map((token) => token.text);
}

// 따옴표 안의 `<img`는 태그가 아니므로 태그 하나를 끝까지 읽고 그 뒤에서 다시 찾는다.
function hasHttpsImgTag(html) {
  const text = html.replace(HTML_COMMENT, '');
  let index = text.indexOf('<');
  while (index !== -1) {
    IMG_OPEN.lastIndex = index;
    if (!IMG_OPEN.test(text)) {
      index = text.indexOf('<', index + 1);
      continue;
    }
    let end = IMG_OPEN.lastIndex;
    ATTRIBUTE.lastIndex = end;
    for (let match = ATTRIBUTE.exec(text); match; match = ATTRIBUTE.exec(text)) {
      const [, name, double, single, bare] = match;
      if (name.toLowerCase() === 'src' && /^https:\/\//i.test(double ?? single ?? bare ?? '')) {
        return true;
      }
      end = ATTRIBUTE.lastIndex;
    }
    index = text.indexOf('<', end);
  }
  return false;
}

function hasHttpsImage(tokens) {
  for (const token of walk(tokens)) {
    if (token.type === 'image' && /^https:\/\//i.test(token.href)) {
      return true;
    }
    if (token.type === 'html' && hasHttpsImgTag(token.raw)) {
      return true;
    }
  }
  return false;
}

// mermaid는 v1 `stateDiagram`도 같은 diagramType으로 돌려주므로 선언 줄을 직접 본다.
function diagramDeclaration(source) {
  const lines = source.split('\n');
  let index = 0;
  const skipBlankAndDirectives = () => {
    while (index < lines.length) {
      const line = lines[index].trim();
      if (line.startsWith('%%{')) {
        while (index < lines.length && !lines[index].includes('}%%')) {
          index += 1;
        }
      } else if (line && !line.startsWith('%%')) {
        return;
      }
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
  return lines[index]?.trim().split(/\s+/)[0] ?? '';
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

async function parseMermaid(source) {
  const mermaid = await loadMermaid();
  try {
    const { diagramType } = await mermaid.parse(source);
    return { diagramType };
  } catch (error) {
    return {
      error: String(error?.message ?? error)
        .split('\n')
        .slice(0, 3)
        .join(' '),
    };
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

  const lex = (await loadMarked()).lexer;
  const parsed = comments.map((comment) => {
    const body = comment.body ?? '';
    const tokens = body.includes('kosmo-merge-evidence') ? lex(body, { gfm: true }) : [];
    return { ...comment, tokens, heads: markerHeads(tokens) };
  });
  const marked = parsed.filter((comment) => comment.heads.length > 0);
  const trusted = marked.filter(
    (comment) =>
      comment.author === authorLogin || TRUSTED_ASSOCIATIONS.has(comment.authorAssociation),
  );
  const evidence = trusted.findLast((comment) => comment.heads.includes(headSha));
  if (!evidence) {
    if (trusted.length > 0) {
      result.errors.push(
        `증거 코멘트가 현재 head ${headSha}가 아니라 ${trusted.at(-1).heads.at(-1)}에 묶여 있습니다. 새 head로 증거를 갱신하세요.`,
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
  const sections = splitSections(evidence.tokens);
  if (!hasVisibleText(sections.get('interrogate') ?? [])) {
    result.errors.push('`## interrogate` 섹션에 결과가 없습니다.');
  }
  const blocks = mermaidBlocks(sections.get('statechart') ?? []);
  if (blocks.length === 0) {
    result.errors.push('`## statechart` 섹션에 닫힌 ```mermaid 블록이 없습니다.');
  }
  let hasStateDiagram = false;
  let hasParseError = false;
  for (const [index, block] of blocks.entries()) {
    const { diagramType, error } = await parseMermaid(block);
    if (error) {
      hasParseError = true;
      result.errors.push(`statechart ${index + 1}번째 mermaid 블록: ${error}`);
    } else if (diagramType === 'stateDiagram' && diagramDeclaration(block) === 'stateDiagram-v2') {
      hasStateDiagram = true;
    }
  }
  if (blocks.length > 0 && !hasParseError && !hasStateDiagram) {
    result.errors.push(
      '`## statechart` 섹션에 첫 선언 줄이 `stateDiagram-v2`인 mermaid 블록이 없습니다.',
    );
  }
  if (required.uiFile && !hasHttpsImage(sections.get('screenshots') ?? [])) {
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
