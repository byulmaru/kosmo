import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '.github',
  'pull_request_template.md',
);
const HANGUL_SYLLABLE = /[가-힣]/;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const FENCE = /^\s*(```|~~~)/;
const KOREAN_MENTION_PLACEHOLDER = /@[가-힣]+/g;
const H2_HEADING = /^##\s+(.+?)\s*$/;
// 템플릿이 생략을 허용한 섹션: 헤딩 괄호, 또는 안내 주석의 "해당 없음"/"지워도 됩니다"/"해당하는 경우".
const OPTIONAL_SECTION_TEXT = /해당하는 경우|해당 없음|지워도 됩니다/;
const AGENT_FOOTER = /Generated with \[?(Claude|Codex)/i;

function readTemplate() {
  return readFileSync(TEMPLATE_PATH, 'utf8');
}

// 본문 헤딩 비교용 키. 헤딩 괄호 안내문과, 질문형 어미만 다른 표기("했나요"/"했는지")는 같은 섹션으로 본다.
function headingKey(text) {
  return text
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .replace(/(나요|는지)$/, '');
}

function withoutFencedLines(lines) {
  const result = [];
  let inFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      result.push(line);
    }
  }
  return result;
}

// 템플릿의 `## ` 섹션과 생략 가능 여부. 안내 주석은 생략 판정에만 쓰고 헤딩 탐색에서는 제외한다.
function templateSections(templateMarkdown) {
  const sections = [];
  for (const line of withoutFencedLines(templateMarkdown.split(/\r?\n/))) {
    const heading = H2_HEADING.exec(line);
    if (heading) {
      sections.push({ title: heading[1], text: '' });
    } else if (sections.length > 0) {
      sections[sections.length - 1].text += `${line}\n`;
    }
  }
  return sections.map((section) => ({
    title: section.title,
    optional: OPTIONAL_SECTION_TEXT.test(section.title) || OPTIONAL_SECTION_TEXT.test(section.text),
  }));
}

export function deriveRequiredHeadings(templateMarkdown = readTemplate()) {
  return templateSections(templateMarkdown)
    .filter((section) => !section.optional)
    .map((section) => ({ title: section.title.trim(), key: headingKey(section.title) }));
}

// 템플릿에서 "채워 넣어야 하는 자리"로 볼 줄만 placeholder로 삼는다.
//  - `### 결정 제목`처럼 값 대신 남긴 소제목
//  - `- 선택:`처럼 값이 비어 있는 라벨 줄
//  - `@작성자`처럼 한글 이름이 들어간 멘션 자리 (GitHub login은 ASCII라 실제 멘션과 구분된다)
export function derivePlaceholders(templateMarkdown = readTemplate()) {
  const lines = new Set();
  const mentions = new Set();
  for (const raw of withoutFencedLines(templateMarkdown.replace(HTML_COMMENT, '').split(/\r?\n/))) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    if (/^###\s+\S/.test(line) || /^[-*]\s+[^:]+:\s*$/.test(line)) {
      lines.add(line);
    }
    for (const match of line.matchAll(KOREAN_MENTION_PLACEHOLDER)) {
      mentions.add(match[0]);
    }
  }
  return { lines: [...lines], mentions: [...mentions] };
}

export function checkPrText({ title, body, template } = {}) {
  const templateMarkdown = template ?? readTemplate();
  const errors = [];
  const titleText = typeof title === 'string' ? title : '';
  const bodyText = typeof body === 'string' ? body : '';

  if (!HANGUL_SYLLABLE.test(titleText)) {
    errors.push('PR 제목에 한국어(한글)가 포함되어야 합니다.');
  }

  if (AGENT_FOOTER.test(bodyText)) {
    errors.push('PR 본문에 에이전트 생성 footer를 넣을 수 없습니다.');
  }

  const bodyLines = withoutFencedLines(bodyText.replace(HTML_COMMENT, '').split(/\r?\n/));
  const bodyHeadingKeys = bodyLines
    .map((line) => H2_HEADING.exec(line))
    .filter(Boolean)
    .map((match) => headingKey(match[1]));

  let cursor = 0;
  let outOfOrder = false;
  for (const { title: heading, key } of deriveRequiredHeadings(templateMarkdown)) {
    if (!bodyHeadingKeys.includes(key)) {
      errors.push(`PR 본문에 템플릿 헤딩 "## ${heading}"이(가) 없습니다.`);
      continue;
    }
    const index = bodyHeadingKeys.indexOf(key, cursor);
    if (index === -1) {
      outOfOrder = true;
      continue;
    }
    cursor = index + 1;
  }
  if (outOfOrder) {
    errors.push('PR 본문의 템플릿 헤딩 순서가 .github/pull_request_template.md와 다릅니다.');
  }

  const { lines: placeholderLines, mentions } = derivePlaceholders(templateMarkdown);
  const bodyTrimmed = new Set(bodyLines.map((line) => line.trim()));
  for (const placeholder of placeholderLines) {
    if (bodyTrimmed.has(placeholder)) {
      errors.push(`PR 본문에 템플릿 placeholder가 남아 있습니다: "${placeholder}"`);
    }
  }
  for (const mention of mentions) {
    if (bodyLines.some((line) => line.includes(mention))) {
      errors.push(`PR 본문에 템플릿 placeholder 멘션이 남아 있습니다: "${mention}"`);
    }
  }

  return errors;
}

function readPullRequestEvent(eventPath) {
  if (!eventPath) {
    throw new Error('GITHUB_EVENT_PATH가 없어 pull_request 이벤트를 읽을 수 없습니다.');
  }
  const event = JSON.parse(readFileSync(eventPath, 'utf8'));
  if (!event.pull_request) {
    throw new Error('pull_request 이벤트 payload가 아닙니다.');
  }
  return event.pull_request;
}

function main(env = process.env) {
  const pullRequest = readPullRequestEvent(env.GITHUB_EVENT_PATH);
  const errors = checkPrText({ title: pullRequest.title, body: pullRequest.body });
  if (errors.length > 0) {
    console.error(`PR text check failed:\n${errors.map((error) => `- ${error}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('PR text check passed.');
}

function isEntryPoint() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  try {
    main();
  } catch (error) {
    console.error(`PR text check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
