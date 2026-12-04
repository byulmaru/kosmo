import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkPrText, derivePlaceholders, deriveRequiredHeadings } from './check-pr-text.mjs';

const TEMPLATE = [
  '## 무엇을 변경했나요',
  '',
  '<!-- 구체적인 변경 내용을 적습니다. -->',
  '',
  '## 왜 변경했나요',
  '',
  '## 이번 PR의 주요 결정',
  '',
  '### 결정 제목',
  '',
  '- 선택:',
  '- 이유:',
  '- 결정자: @작성자',
  '',
  '## 커스텀 아이콘 (해당하는 경우에만)',
  '',
  '<!-- 해당 없으면 이 섹션을 지워도 됩니다. -->',
  '',
  '## 아직 어떤 문제가 남았나요',
  '',
  '',
].join('\n');

const GOOD_BODY = [
  '## 무엇을 변경했는지',
  '',
  '- 검사 스크립트를 추가했습니다.',
  '',
  '## 왜 변경했는지',
  '',
  '리뷰 전에 본문 형식을 맞추기 위해서입니다.',
  '',
  '## 이번 PR의 주요 결정',
  '',
  '없음',
  '',
  '## 아직 어떤 문제가 남았는지',
  '',
  '없음',
].join('\n');

function check(overrides = {}) {
  return checkPrText({
    title: '리뷰 전에 PR 본문 형식을 맞추게 한다',
    body: GOOD_BODY,
    template: TEMPLATE,
    ...overrides,
  });
}

describe('checkPrText', () => {
  it('accepts a Korean title and a body that follows the template headings', () => {
    assert.deepEqual(check(), []);
  });

  it('rejects a title without Hangul', () => {
    const errors = check({ title: 'Add PR text check' });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /한국어/);
  });

  it('rejects a body missing a required heading and names it', () => {
    const body = GOOD_BODY.replace('## 왜 변경했는지', '## 배경');
    const errors = check({ body });
    assert.deepEqual(errors, ['PR 본문에 템플릿 헤딩 "## 왜 변경했나요"이(가) 없습니다.']);
  });

  it('rejects required headings that appear out of template order', () => {
    const body = [
      '## 왜 변경했는지',
      '',
      '이유',
      '',
      '## 무엇을 변경했는지',
      '',
      '변경',
      '',
      '## 이번 PR의 주요 결정',
      '',
      '없음',
      '',
      '## 아직 어떤 문제가 남았는지',
      '',
      '없음',
    ].join('\n');
    assert.deepEqual(check({ body }), [
      'PR 본문의 템플릿 헤딩 순서가 .github/pull_request_template.md와 다릅니다.',
    ]);
  });

  it('does not require optional sections marked as conditional', () => {
    const body = GOOD_BODY.replace(
      '## 아직 어떤 문제가 남았는지',
      '## 커스텀 아이콘\n\n없음\n\n## 아직 어떤 문제가 남았는지',
    );
    assert.deepEqual(check({ body }), []);
  });

  it('flags a template placeholder label left with an empty value', () => {
    const body = GOOD_BODY.replace('없음\n\n## 아직', '### 결정 제목\n\n- 선택:\n\n## 아직');
    const errors = check({ body });
    assert.ok(errors.includes('PR 본문에 템플릿 placeholder가 남아 있습니다: "### 결정 제목"'));
    assert.ok(errors.includes('PR 본문에 템플릿 placeholder가 남아 있습니다: "- 선택:"'));
  });

  it('flags a leftover Korean mention placeholder', () => {
    const body = GOOD_BODY.replace('없음\n\n## 아직', '- 결정자: @작성자\n\n## 아직');
    assert.ok(
      check({ body }).includes('PR 본문에 템플릿 placeholder 멘션이 남아 있습니다: "@작성자"'),
    );
  });

  it('ignores HTML comments in the body when checking headings', () => {
    const body = `<!-- ## 왜 변경했는지 -->\n${GOOD_BODY.replace('## 왜 변경했는지', '## 배경')}`;
    assert.deepEqual(check({ body }), ['PR 본문에 템플릿 헤딩 "## 왜 변경했나요"이(가) 없습니다.']);
  });

  it('rejects an agent-generated footer in the body', () => {
    for (const footer of [
      '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      'Generated with Codex',
    ]) {
      const errors = check({ body: `${GOOD_BODY}\n\n${footer}` });
      assert.equal(errors.length, 1, footer);
      assert.match(errors[0], /footer/);
    }
  });

  it('treats a missing title or body as empty input', () => {
    const errors = checkPrText({ template: TEMPLATE });
    assert.ok(errors.includes('PR 제목에 한국어(한글)가 포함되어야 합니다.'));
    assert.ok(errors.some((error) => error.includes('"## 무엇을 변경했나요"')));
  });
});

describe('deriveRequiredHeadings', () => {
  it('omits sections whose template text marks them optional', () => {
    assert.deepEqual(
      deriveRequiredHeadings(TEMPLATE).map((heading) => heading.title),
      ['무엇을 변경했나요', '왜 변경했나요', '이번 PR의 주요 결정', '아직 어떤 문제가 남았나요'],
    );
  });
});

describe('derivePlaceholders', () => {
  it('collects empty label lines, decision headings and Korean mention placeholders', () => {
    const { lines, mentions } = derivePlaceholders(TEMPLATE);
    assert.ok(lines.includes('### 결정 제목'));
    assert.ok(lines.includes('- 선택:'));
    assert.ok(!lines.includes('- 결정자: @작성자'));
    assert.deepEqual(mentions, ['@작성자']);
  });
});
