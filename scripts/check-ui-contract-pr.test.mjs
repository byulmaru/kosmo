import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  checkPullRequest,
  ensureMergeGroupCommits,
  resolveMergeGroupEntries,
} from './check-ui-contract-pr.mjs';

const repositoryRoot = path.resolve(new URL('..', import.meta.url).pathname);
const CHECKER_PATH = 'scripts/check-ui-contract-pr.mjs';
const SVG_OWNER_ENTRIES = [
  'apps/app/src/components/ui/StateView.tsx',
  'apps/app/src/components/ui/BottomTabBarIcon.tsx',
  'apps/app/src/components/ui/RadioGroup.tsx',
  'apps/app/src/components/ui/ColorPickerPanel.tsx',
  'apps/app/src/components/reaction/ReactionPendingSpinner.tsx',
  'apps/app/src/components/post/PostComposer.tsx',
];
const temporaryRepositories = [];

function svgOwnerConfig(entries, marker = '') {
  return `const svgOwnerFiles = ${JSON.stringify(entries, null, 2)};\n${marker}export default [];\n`;
}

function customIconBody() {
  return [
    '- 고려한 Lucide 대안: Lucide glyph를 검토했지만 동일한 형태가 없습니다.',
    '- 미채택 이유: 이 UI는 제품 전용 경로 geometry가 필요합니다.',
  ].join('\n');
}

async function createCustomIconFixture({
  iconPath = 'apps/app/src/components/icons/CustomBadge.tsx',
  configEntries = [...SVG_OWNER_ENTRIES, iconPath],
  configMarker = '',
  includeStory = true,
} = {}) {
  const iconImport = `@/${iconPath.slice('apps/app/src/'.length).replace(/\.[^.]+$/, '')}`;
  const root = await createRepository({
    [CHECKER_PATH]: 'export {};\n',
    'eslint.config.mjs': svgOwnerConfig(SVG_OWNER_ENTRIES),
    [iconPath]: 'export const CustomBadge = () => null;\n',
  });
  await writeRepositoryFile(root, 'eslint.config.mjs', svgOwnerConfig(configEntries, configMarker));
  await writeRepositoryFile(
    root,
    iconPath,
    'import Svg, { Path } from \'react-native-svg\';\nexport const CustomBadge = () => <Svg><Path d="M0 0" /></Svg>;\n',
  );
  if (includeStory) {
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/CustomBadge.stories.tsx',
      `import { CustomBadge } from '${iconImport}';\nconst CustomBadgeCatalog = () => <CustomBadge />;\nexport default { component: CustomBadgeCatalog };\n`,
    );
  }
  commit(root, 'custom icon admission');
  const bodyPath = path.join(root, 'pr-body.md');
  const eventPath = path.join(root, 'pull-request-event.json');
  await writeFile(bodyPath, customIconBody(), 'utf8');
  await writeFile(eventPath, JSON.stringify({ pull_request: { body: customIconBody() } }), 'utf8');
  return { root, bodyPath, eventPath, ...refs(root) };
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

async function createRepository(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'ui-contract-pr-'));
  temporaryRepositories.push(root);
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 'test@example.invalid']);
  git(root, ['config', 'user.name', 'Test']);
  for (const [file, source] of Object.entries(files)) {
    await writeRepositoryFile(root, file, source);
  }
  git(root, ['add', '.']);
  git(root, ['commit', '-m', 'base']);
  return root;
}

async function writeRepositoryFile(root, file, source) {
  const target = path.join(root, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, source, 'utf8');
}

function commit(cwd, message) {
  git(cwd, ['add', '.']);
  git(cwd, ['commit', '-m', message]);
}

function refs(cwd) {
  return {
    base: git(cwd, ['rev-parse', 'HEAD^']).trim(),
    head: git(cwd, ['rev-parse', 'HEAD']).trim(),
  };
}

function runCli(cwd, args, scriptPath = path.join(repositoryRoot, CHECKER_PATH)) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, UI_CONTRACT_REPOSITORY_ROOT: cwd },
  });
}

afterEach(async () => {
  await Promise.all(
    temporaryRepositories.splice(0).map((root) => rm(root, { force: true, recursive: true })),
  );
});

describe('check-ui-contract-pr', () => {
  it('requires explicit base and head refs', () => {
    const result = runCli(repositoryRoot, []);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Both --base and --head are required/);
  });

  it('executes the real CLI through a symlink and a path containing spaces', async () => {
    const root = await createRepository({ 'README.md': 'base\n' });
    await writeRepositoryFile(root, 'README.md', 'head\n');
    commit(root, 'fixture change');
    const cliDirectory = await mkdtemp(path.join(tmpdir(), 'ui contract cli-'));
    temporaryRepositories.push(cliDirectory);
    const linkedScript = path.join(cliDirectory, 'check-ui-contract-pr.mjs');
    await symlink(path.join(repositoryRoot, CHECKER_PATH), linkedScript);
    const result = runCli(
      root,
      [`--base`, refs(root).base, `--head`, refs(root).head],
      linkedScript,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /UI contract PR check passed/);
  });

  it('allows a layout-only feature change', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        'export const Feature = () => <div style={{ margin: 1 }} />;\n',
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      'export const Feature = () => <div style={{ margin: 2 }} />;\n',
    );
    commit(root, 'layout change');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('uses the merge-base snapshot for a stale branch layout-only change', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        "export const Feature = () => <div style={{ color: 'red', margin: 1 }} />;\n",
    });
    git(root, ['checkout', '-b', 'pr']);
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "export const Feature = () => <div style={{ color: 'red', margin: 2 }} />;\n",
    );
    commit(root, 'stale PR layout change');
    const prHead = git(root, ['rev-parse', 'HEAD']).trim();
    git(root, ['checkout', 'main']);
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "export const Feature = () => <div style={{ color: 'blue', margin: 1 }} />;\n",
    );
    commit(root, 'upstream visual change');
    const currentBase = git(root, ['rev-parse', 'HEAD']).trim();
    const result = checkPullRequest({ base: currentBase, head: prHead, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('fails closed when the base and head have no merge base', async () => {
    const root = await createRepository({ 'README.md': 'main\n' });
    const currentBase = git(root, ['rev-parse', 'HEAD']).trim();
    git(root, ['checkout', '--orphan', 'isolated']);
    git(root, ['rm', '-rf', '.']);
    await writeRepositoryFile(root, 'README.md', 'isolated\n');
    commit(root, 'unrelated root');
    const result = checkPullRequest({
      base: currentBase,
      head: git(root, ['rev-parse', 'HEAD']).trim(),
      cwd: root,
    });
    assert.ok(result.errors.some((error) => error.includes('Unable to resolve merge base')));
  });

  it('treats removal of a visual property and its solely-used token import as UI cleanup', async () => {
    const root = await createRepository({
      'apps/app/src/app/index.tsx':
        "import { radii, spacing } from '@/theme/tokens';\nimport { StyleSheet } from 'react-native';\nconst styles = StyleSheet.create({ startButton: { borderRadius: radii.sm, height: 48, width: 200, marginTop: spacing.sm } });\nexport const Index = () => null;\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/app/index.tsx',
      "import { spacing } from '@/theme/tokens';\nimport { StyleSheet } from 'react-native';\nconst styles = StyleSheet.create({ startButton: { height: 48, width: 200, marginTop: spacing.sm } });\nexport const Index = () => null;\n",
    );
    commit(root, 'remove redundant visual override');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows the initial policy bootstrap with an existing UI cleanup only', async () => {
    const root = await createRepository({
      'eslint.config.mjs': 'export default [];\n',
      'apps/app/src/app/index.tsx':
        "import { radii, spacing } from '@/theme/tokens';\nimport { StyleSheet } from 'react-native';\nconst styles = StyleSheet.create({ button: { borderRadius: radii.sm, height: 48, marginTop: spacing.sm } });\nexport const Index = () => null;\n",
    });
    await writeRepositoryFile(root, CHECKER_PATH, 'export {};\n');
    await writeRepositoryFile(root, 'eslint.config.mjs', 'export default [{ rules: {} }];\n');
    await writeRepositoryFile(
      root,
      'apps/app/src/app/index.tsx',
      "import { spacing } from '@/theme/tokens';\nimport { StyleSheet } from 'react-native';\nconst styles = StyleSheet.create({ button: { height: 48, marginTop: spacing.sm } });\nexport const Index = () => null;\n",
    );
    commit(root, 'initial policy with cleanup');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('does not treat unrelated data fields as visual style changes', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        "const metadata = { color: 'red' };\nexport const Feature = () => <div>{metadata.color}</div>;\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "const metadata = { color: 'blue' };\nexport const Feature = () => <div>{metadata.color}</div>;\n",
    );
    commit(root, 'data color change');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('does not follow a member value into an unrelated local object', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        'const geometry = { width: 10, borderWidth: 1 };\nconst style = { margin: geometry.width };\nexport const Feature = () => <div style={style} />;\n',
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      'const geometry = { width: 10, borderWidth: 2 };\nconst style = { margin: geometry.width };\nexport const Feature = () => <div style={style} />;\n',
    );
    commit(root, 'change unrelated geometry data');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows an owner-only visual change and derives a catalog owner from a story', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        "export const Feature = () => <div style={{ color: 'red' }} />;\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "export const Feature = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/Feature.stories.tsx',
      "import { Feature } from '@/components/Feature';\nexport default { component: Feature };\n",
    );
    commit(root, 'cataloged UI change');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('catalogs a production component rendered by a local story wrapper', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Checkbox.tsx',
      "export const Checkbox = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/Checkbox.stories.tsx',
      "import { Checkbox } from '@/components/Checkbox';\nconst CheckboxCatalog = () => <Checkbox />;\nexport default { component: CheckboxCatalog };\n",
    );
    commit(root, 'local wrapper story catalog');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('does not catalog an imported component that a local story wrapper does not render', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Checkbox.tsx',
      "export const Checkbox = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/Checkbox.stories.tsx',
      "import { Checkbox } from '@/components/Checkbox';\nconst CheckboxCatalog = ({ Checkbox }) => { const unused = <Checkbox />; return <span />; };\nexport default { component: CheckboxCatalog };\n",
    );
    commit(root, 'fake wrapper story');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no component/pattern story catalog')));
  });

  it('requires a story catalog entry for a new ui source', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/ui/NewButton.tsx',
      "import { graphql } from 'react-relay';\nconst query = graphql`query NewButtonQuery { viewer { id } }`;\nexport const NewButton = () => <div style={{ color: 'blue' }} />;\n",
    );
    commit(root, 'uncataloged ui source');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no component/pattern story catalog')));
    assert.match(result.reviewNotes.join('\n'), /NewButton\.tsx/);
  });

  it('accepts a platform sibling of an existing cataloged source', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        "export const Feature = () => <div style={{ color: 'red' }} />;\n",
      'apps/app/src/stories/components/Feature.stories.tsx':
        "import { Feature } from '@/components/Feature';\nexport default { component: Feature };\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.native.tsx',
      "export const Feature = () => <div style={{ color: 'blue' }} />;\n",
    );
    commit(root, 'platform sibling ui source');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows a new cataloged visual source with Relay integration', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "import { graphql } from 'react-relay';\nconst query = graphql`query FeatureQuery { viewer { id } }`;\nexport const Feature = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/Feature.stories.tsx',
      "import { Feature } from '@/components/Feature';\nexport default { component: Feature };\n",
    );
    commit(root, 'new mixed source');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
    assert.match(result.reviewNotes.join('\n'), /기능\/runtime 근거:/);
  });

  it('allows visual changes in a source with feature-flag integration', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        "import { useFeatureFlag } from '@/components/FeatureFlagsContext';\nexport const Feature = () => <div style={{ color: 'red' }}>{useFeatureFlag('nightshade')}</div>;\n",
      'apps/app/src/stories/components/Feature.stories.tsx':
        "import { Feature } from '@/components/Feature';\nexport default { component: Feature };\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "import { useFeatureFlag } from '@/components/FeatureFlagsContext';\nexport const Feature = () => <div style={{ color: 'blue' }}>{useFeatureFlag('nightshade')}</div>;\n",
    );
    commit(root, 'flag source visual update');
    let result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);

    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "import { useFeatureFlag } from '@/components/FeatureFlagsContext';\nexport const Feature = () => <div style={{ color: 'green' }}>{useFeatureFlag('new-rollout')}</div>;\n",
    );
    commit(root, 'flag key and visual update');
    result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
    assert.match(result.reviewNotes.join('\n'), /Feature\.tsx/);
  });

  it('allows removing feature-flag integration with a visual update', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        "import { useFeatureFlag } from '@/components/FeatureFlagsContext';\nexport const Feature = () => <div style={{ color: 'red' }}>{useFeatureFlag('nightshade')}</div>;\n",
      'apps/app/src/stories/components/Feature.stories.tsx':
        "import { Feature } from '@/components/Feature';\nexport default { component: Feature };\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "export const Feature = () => <div style={{ color: 'blue' }} />;\n",
    );
    commit(root, 'remove flag integration and update visual');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows visual and feature edits in one non-owner source file', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx':
        'const version = 1;\nexport const Feature = () => <div style={{ margin: 1 }} />;\n',
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "const version = 2;\nexport const Feature = () => <div style={{ color: 'blue' }} />;\n",
    );
    commit(root, 'mixed change');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
    assert.match(result.reviewNotes.join('\n'), /Feature\.tsx/);
  });

  it('allows UI and feature files mixed in one PR', async () => {
    const root = await createRepository({
      'apps/app/src/components/ui/Button.tsx':
        "export const Button = () => <div style={{ color: 'red' }} />;\n",
      'apps/app/src/components/Feature.tsx': 'export const Feature = () => <div />;\n',
      'docs/review.md': 'old\n',
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/ui/Button.tsx',
      "export const Button = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      'export const Feature = () => <span />;\n',
    );
    await writeRepositoryFile(root, 'docs/review.md', 'new\n');
    commit(root, 'mixed PR');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
    assert.match(result.reviewNotes.join('\n'), /Button\.tsx/);
    assert.match(result.reviewNotes.join('\n'), /기존 component\/recipe 재사용 여부/);
    const cli = runCli(root, ['--base', refs(root).base, '--head', refs(root).head]);
    assert.equal(cli.status, 0, cli.stderr);
  });

  it('keeps deleted or renamed UI owners in the UI classification', async () => {
    const root = await createRepository({
      'apps/app/src/components/ui/Button.tsx':
        "export const Button = () => <div style={{ color: 'red' }} />;\n",
    });
    git(root, [
      'mv',
      'apps/app/src/components/ui/Button.tsx',
      'apps/app/src/components/ui/PrimaryButton.tsx',
    ]);
    commit(root, 'rename owner');
    let result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);

    await writeRepositoryFile(root, 'apps/app/src/components/ui/PrimaryButton.tsx', '');
    git(root, ['add', '.']);
    git(root, ['commit', '-m', 'delete owner']);
    result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('uses the pre-change catalog for deleted and renamed component stories', async () => {
    const componentPath = 'apps/app/src/components/post/CatalogedFeature.tsx';
    const storyPath = 'apps/app/src/stories/components/CatalogedFeature.stories.tsx';
    const baseFiles = {
      [componentPath]: 'export const CatalogedFeature = () => <div />;\n',
      [storyPath]:
        "import { CatalogedFeature } from '@/components/post/CatalogedFeature';\nexport default { component: CatalogedFeature };\n",
    };

    const deletedRoot = await createRepository(baseFiles);
    git(deletedRoot, ['rm', componentPath, storyPath]);
    commit(deletedRoot, 'delete cataloged component and story');
    const deletedResult = checkPullRequest({
      ...refs(deletedRoot),
      bootstrap: true,
      cwd: deletedRoot,
    });
    assert.deepEqual(deletedResult.errors, []);

    const renamedRoot = await createRepository(baseFiles);
    const renamedComponentPath = 'apps/app/src/components/post/RenamedFeature.tsx';
    const renamedStoryPath = 'apps/app/src/stories/components/RenamedFeature.stories.tsx';
    git(renamedRoot, ['mv', componentPath, renamedComponentPath]);
    git(renamedRoot, ['mv', storyPath, renamedStoryPath]);
    await writeRepositoryFile(
      renamedRoot,
      renamedStoryPath,
      "import { CatalogedFeature } from '@/components/post/RenamedFeature';\nexport default { component: CatalogedFeature };\n",
    );
    commit(renamedRoot, 'rename cataloged component and story');
    const renamedResult = checkPullRequest({
      ...refs(renamedRoot),
      bootstrap: true,
      cwd: renamedRoot,
    });
    assert.deepEqual(renamedResult.errors, []);
  });

  it('rejects a story that does not admit a production component', async () => {
    const root = await createRepository({
      'apps/app/src/components/Feature.tsx': 'export const Feature = () => null;\n',
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/Unrelated.stories.tsx',
      "export default { title: 'Unrelated' };\n",
    );
    commit(root, 'unrelated story');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no production component import')));
  });

  it('treats only the exact test story suffixes as supporting changes', async () => {
    for (const suffix of ['test', 'tests']) {
      const root = await createRepository({ 'README.md': 'fixture\n' });
      await writeRepositoryFile(
        root,
        `apps/app/src/stories/patterns/Feature.${suffix}.stories.tsx`,
        "export default { title: 'Feature tests' };\n",
      );
      commit(root, `support ${suffix} story`);
      const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
      assert.deepEqual(result.errors, []);
    }
  });

  it('keeps similar non-test story names under the production story guard', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/patterns/Feature.testimonial.stories.tsx',
      "export default { title: 'Feature testimonial' };\n",
    );
    commit(root, 'reject similar story name');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no production component import')));
  });

  it('does not let a Tests story register a new UI owner without a main story', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/ui/NewButton.tsx',
      "export const NewButton = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/components/NewButton.tests.stories.tsx',
      "import { NewButton } from '@/components/ui/NewButton';\nexport default { component: NewButton };\n",
    );
    commit(root, 'uncataloged UI owner with Tests story');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no component/pattern story catalog')));
  });

  it('reports a legacy snapshot expansion independently of runtime files', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': '{"version":1,"entries":{}}\n',
      '.github/workflows/ui-contract-review.yml': 'name: old\n',
    });
    await writeRepositoryFile(
      root,
      'scripts/ui-contract-legacy.json',
      '{"version":1,"entries":{"new":{}}}\n',
    );
    await writeRepositoryFile(root, '.github/workflows/ui-contract-review.yml', 'name: new\n');
    commit(root, 'policy self exemption');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^scripts\/ui-contract-legacy\.json:/);
    assert.match(result.errors[0], /new entries are not allowed/);
  });

  it('reports a legacy snapshot expansion without classifying supporting files', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': '{"version":1,"entries":{}}\n',
      'apps/app/src/components/Feature.tsx':
        'export const Feature = () => <div style={{ margin: 1 }} />;\n',
      'docs/review.md': 'old\n',
    });
    await writeRepositoryFile(
      root,
      'scripts/ui-contract-legacy.json',
      '{"version":1,"entries":{"new":{}}}\n',
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      'export const Feature = () => <div style={{ margin: 2 }} />;\n',
    );
    await writeRepositoryFile(root, 'docs/review.md', 'new\n');
    commit(root, 'mixed policy and runtime change');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^scripts\/ui-contract-legacy\.json:/);
    assert.match(result.errors[0], /new entries are not allowed/);
  });

  it('allows a custom icon, owner registration, canonical component, story, and review body together', async () => {
    const fixture = await createCustomIconFixture();
    const result = runCli(fixture.root, [
      '--base',
      fixture.base,
      '--head',
      fixture.head,
      '--event-file',
      fixture.eventPath,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /UI contract PR check passed/);
  });

  it('does not use a Tests story as custom icon representative evidence', async () => {
    const fixture = await createCustomIconFixture({ includeStory: false });
    await writeRepositoryFile(
      fixture.root,
      'apps/app/src/stories/components/CustomBadge.tests.stories.tsx',
      "import { CustomBadge } from '@/components/icons/CustomBadge';\nexport default { component: CustomBadge };\n",
    );
    commit(fixture.root, 'add Tests story only');
    const result = checkPullRequest({
      base: fixture.base,
      head: git(fixture.root, ['rev-parse', 'HEAD']).trim(),
      cwd: fixture.root,
      prBody: customIconBody(),
    });
    assert.ok(
      result.errors.some((error) =>
        error.includes('requires a changed representative component/pattern story'),
      ),
    );
  });

  it('keeps registered custom owners covered in follow-up source changes', async () => {
    const fixture = await createCustomIconFixture();
    await writeRepositoryFile(
      fixture.root,
      'apps/app/src/components/icons/CustomBadge.tsx',
      'import Svg, { Path } from \'react-native-svg\';\nexport const CustomBadge = () => <Svg><Path d="M1 1" /></Svg>;\n',
    );
    git(fixture.root, ['add', 'apps/app/src/components/icons/CustomBadge.tsx']);
    git(fixture.root, ['commit', '-m', 'custom icon geometry follow-up']);
    const followUpHead = git(fixture.root, ['rev-parse', 'HEAD']).trim();
    const missingBody = checkPullRequest({
      base: fixture.head,
      head: followUpHead,
      cwd: fixture.root,
    });
    assert.ok(missingBody.errors.some((error) => error.includes('고려한 Lucide 대안')));

    const withBody = checkPullRequest({
      base: fixture.head,
      head: followUpHead,
      cwd: fixture.root,
      prBody: customIconBody(),
    });
    assert.deepEqual(withBody.errors, []);

    await writeRepositoryFile(
      fixture.root,
      'apps/app/src/components/icons/CustomBadge.tsx',
      "import { graphql } from 'react-relay';\nimport Svg, { Path } from 'react-native-svg';\nconst query = graphql`query CustomBadgeQuery { viewer { id } }`;\nexport const CustomBadge = () => <Svg style={{ color: 'red' }}><Path d=\"M2 2\" /></Svg>;\n",
    );
    git(fixture.root, ['add', 'apps/app/src/components/icons/CustomBadge.tsx']);
    git(fixture.root, ['commit', '-m', 'custom icon runtime mixed follow-up']);
    const mixed = checkPullRequest({
      base: fixture.head,
      head: git(fixture.root, ['rev-parse', 'HEAD']).trim(),
      cwd: fixture.root,
      prBody: customIconBody(),
    });
    assert.deepEqual(mixed.errors, []);
  });

  it('requires both custom icon review fields and rejects missing or placeholder bodies', async () => {
    const fixture = await createCustomIconFixture();
    const emptyFirstField = '- 고려한 Lucide 대안:\n- 미채택 이유: 실제 이유\n';
    const directResult = checkPullRequest({
      ...fixture,
      cwd: fixture.root,
      prBody: emptyFirstField,
    });
    assert.ok(directResult.errors.some((error) => error.includes('고려한 Lucide 대안')));
    for (const body of [
      '',
      emptyFirstField,
      '- 고려한 Lucide 대안: 없음\n- 미채택 이유: 해당 없음\n',
      '<!-- - 고려한 Lucide 대안: 실제 대안 -->\n<!-- - 미채택 이유: 실제 이유 -->',
    ]) {
      await writeFile(fixture.bodyPath, body, 'utf8');
      const result = runCli(fixture.root, [
        '--base',
        fixture.base,
        '--head',
        fixture.head,
        '--pr-body-file',
        fixture.bodyPath,
      ]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /고려한 Lucide 대안/);
    }
  });

  it('allows custom icon admission alongside feature source changes', async () => {
    const fixture = await createCustomIconFixture();
    await writeRepositoryFile(
      fixture.root,
      'apps/app/src/components/Feature.tsx',
      'export const Feature = () => <div />;\n',
    );
    commit(fixture.root, 'feature integration');
    const result = checkPullRequest({
      base: fixture.base,
      head: git(fixture.root, ['rev-parse', 'HEAD']).trim(),
      cwd: fixture.root,
      prBody: customIconBody(),
    });
    assert.deepEqual(result.errors, []);
  });

  it('keeps custom icon admission checks with unrelated config edits', async () => {
    const fixture = await createCustomIconFixture({
      configMarker: "const policyMarker = 'head';\n",
    });
    const result = checkPullRequest({
      ...fixture,
      cwd: fixture.root,
      prBody: customIconBody(),
    });
    assert.deepEqual(result.errors, []);

    const missingBody = checkPullRequest({
      ...fixture,
      cwd: fixture.root,
      prBody: '',
    });
    assert.ok(missingBody.errors.some((error) => error.includes('고려한 Lucide 대안')));

    const noStoryFixture = await createCustomIconFixture({
      configMarker: "const policyMarker = 'head';\n",
      includeStory: false,
    });
    const noStory = checkPullRequest({
      ...noStoryFixture,
      cwd: noStoryFixture.root,
      prBody: customIconBody(),
    });
    assert.ok(
      noStory.errors.some((error) =>
        error.includes('requires a changed representative component/pattern story'),
      ),
    );

    const removedFixture = await createCustomIconFixture();
    await writeRepositoryFile(removedFixture.root, 'eslint.config.mjs', svgOwnerConfig([]));
    commit(removedFixture.root, 'remove svg owner entry');
    const removed = checkPullRequest({
      ...removedFixture,
      head: git(removedFixture.root, ['rev-parse', 'HEAD']).trim(),
      cwd: removedFixture.root,
      prBody: customIconBody(),
    });
    assert.ok(
      removed.errors.some((error) => error.includes('cannot remove an existing owner entry')),
    );

    const malformedFixture = await createCustomIconFixture();
    await writeRepositoryFile(
      malformedFixture.root,
      'eslint.config.mjs',
      'const svgOwnerFiles = [not-a-string];\nexport default [];\n',
    );
    commit(malformedFixture.root, 'malform svg owner config');
    const malformed = checkPullRequest({
      ...malformedFixture,
      head: git(malformedFixture.root, ['rev-parse', 'HEAD']).trim(),
      cwd: malformedFixture.root,
      prBody: customIconBody(),
    });
    assert.ok(malformed.errors.some((error) => error.includes('entries must be string literals')));
  });

  it('rejects an owner registration without a changed source and representative story', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'eslint.config.mjs': svgOwnerConfig(SVG_OWNER_ENTRIES),
    });
    await writeRepositoryFile(
      root,
      'eslint.config.mjs',
      svgOwnerConfig([...SVG_OWNER_ENTRIES, 'apps/app/src/components/ui/MissingIcon.tsx']),
    );
    commit(root, 'unmatched icon owner registration');
    const result = checkPullRequest({ ...refs(root), cwd: root, prBody: customIconBody() });
    assert.ok(result.errors.some((error) => error.includes('must be added or modified')));
  });

  it('rejects a test fixture path as a custom icon owner', async () => {
    const fixture = await createCustomIconFixture({
      iconPath: 'apps/app/src/components/ui/CustomIcon.test.tsx',
    });
    const result = checkPullRequest({
      ...fixture,
      cwd: fixture.root,
      prBody: customIconBody(),
    });
    assert.ok(result.errors.some((error) => error.includes('exact components/* source paths')));
  });

  it('requires the custom icon body when an existing BottomTabBarIcon owner changes', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'eslint.config.mjs': svgOwnerConfig(SVG_OWNER_ENTRIES),
      'apps/app/src/components/ui/BottomTabBarIcon.tsx':
        'export const BottomTabBarIcon = () => null;\n',
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/ui/BottomTabBarIcon.tsx',
      'export const BottomTabBarIcon = () => <span />;\n',
    );
    commit(root, 'modify known custom icon owner');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.ok(result.errors.some((error) => error.includes('고려한 Lucide 대안')));
  });

  it('allows legacy snapshot narrowing with the corresponding visual cleanup', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json':
        '{"version":1,"entries":{"apps/app/src/components/Feature.tsx::TextField::style::color::String:\'red\'":{"occurrences":1,"reason":"legacy","reference":"docs/design/x.md"}}}\n',
      'apps/app/src/components/Feature.tsx':
        "export const Feature = () => <TextField style={{ color: 'red', margin: 1 }} />;\n",
    });
    await writeRepositoryFile(
      root,
      'scripts/ui-contract-legacy.json',
      '{"version":1,"entries":{}}\n',
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      'export const Feature = () => <TextField style={{ margin: 1 }} />;\n',
    );
    commit(root, 'legacy cleanup');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('matches a legacy cleanup through a local style array and object', async () => {
    const legacyKey =
      'apps/app/src/components/post/ComposerMediaEditor.tsx::TextArea::style::borderWidth::Identifier:borderWidths|Punctuator:[|Numeric:1|Punctuator:]';
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': JSON.stringify({
        version: 1,
        entries: {
          [legacyKey]: {
            occurrences: 1,
            reason: 'existing media editor focus recipe',
            reference: 'docs/design/post-composer.md',
          },
        },
      }),
      'apps/app/src/components/post/ComposerMediaEditor.tsx':
        "import { TextArea } from '@/components/ui/TextArea';\nimport { borderWidths } from '@/theme/tokens';\nconst composerFieldFocusStyle = { borderWidth: borderWidths[1], outlineWidth: 0 };\nexport const Fixture = () => <TextArea style={[composerFieldFocusStyle]} />;\n",
    });
    await writeRepositoryFile(
      root,
      'scripts/ui-contract-legacy.json',
      '{"version":1,"entries":{}}\n',
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/post/ComposerMediaEditor.tsx',
      "import { TextArea } from '@/components/ui/TextArea';\nconst composerFieldFocusStyle = { outlineWidth: 0 };\nexport const Fixture = () => <TextArea style={[composerFieldFocusStyle]} />;\n",
    );
    commit(root, 'remove nested legacy visual override');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('matches a legacy cleanup only for the selected StyleSheet member', async () => {
    const legacyKey =
      'apps/app/src/components/post/PostComposerMediaItemsTarget.tsx::IconButton::visualStyle::borderWidth::Identifier:borderWidths|Punctuator:[|Numeric:1|Punctuator:]';
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': JSON.stringify({
        version: 1,
        entries: {
          [legacyKey]: {
            occurrences: 5,
            reason: 'existing media action recipe',
            reference: 'docs/design/post-composer.md',
          },
        },
      }),
      'apps/app/src/components/post/PostComposerMediaItemsTarget.tsx':
        "import { StyleSheet } from 'react-native';\nimport { borderWidths } from '@/theme/tokens';\nconst styles = StyleSheet.create({ actionVisual: { borderWidth: borderWidths[1], borderRadius: 999 }, navigationVisual: { borderWidth: borderWidths[1], borderRadius: 999 }, galleryShell: { borderWidth: borderWidths[1], width: '100%' } });\nexport const Fixture = () => <> <View style={styles.galleryShell} /> <IconButton visualStyle={styles.actionVisual} /> <IconButton visualStyle={styles.actionVisual} /> <IconButton visualStyle={styles.actionVisual} /> <IconButton visualStyle={styles.navigationVisual} /> <IconButton visualStyle={styles.navigationVisual} /> </>;\n",
    });
    await writeRepositoryFile(
      root,
      'scripts/ui-contract-legacy.json',
      JSON.stringify({
        version: 1,
        entries: {
          [legacyKey]: {
            occurrences: 2,
            reason: 'existing media action recipe',
            reference: 'docs/design/post-composer.md',
          },
        },
      }) + '\n',
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/post/PostComposerMediaItemsTarget.tsx',
      "import { StyleSheet } from 'react-native';\nimport { borderWidths } from '@/theme/tokens';\nconst styles = StyleSheet.create({ actionVisual: { borderRadius: 999 }, navigationVisual: { borderWidth: borderWidths[1], borderRadius: 999 }, galleryShell: { borderWidth: borderWidths[1], width: '100%' } });\nexport const Fixture = () => <> <View style={styles.galleryShell} /> <IconButton visualStyle={styles.actionVisual} /> <IconButton visualStyle={styles.actionVisual} /> <IconButton visualStyle={styles.actionVisual} /> <IconButton visualStyle={styles.navigationVisual} /> <IconButton visualStyle={styles.navigationVisual} /> </>;\n",
    );
    commit(root, 'remove selected action visual override');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows a screen story as supporting evidence without classifying it as feature work', async () => {
    const root = await createRepository({
      'apps/app/src/stories/screens/Home.stories.tsx': "export default { title: 'Home' };\n",
    });
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/screens/Home.stories.tsx',
      "export default { title: 'Home updated' };\n",
    );
    commit(root, 'screen story support');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('does not let a screen story catalog a new visual source', async () => {
    const root = await createRepository({ 'README.md': 'fixture\n' });
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "export const Feature = () => <div style={{ color: 'blue' }} />;\n",
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/stories/screens/Feature.stories.tsx',
      "import { Feature } from '@/components/Feature';\nexport default { component: Feature };\n",
    );
    commit(root, 'screen story cannot own source');
    const result = checkPullRequest({ ...refs(root), bootstrap: true, cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no component/pattern story catalog')));
  });

  it('does not classify unrelated package metadata as enforcement policy', async () => {
    const root = await createRepository({
      'package.json': '{"scripts":{"test":"node test.mjs"}}\n',
    });
    await writeRepositoryFile(
      root,
      'package.json',
      '{"private":true,"scripts":{"test":"node test.mjs"}}\n',
    );
    commit(root, 'unrelated package metadata');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows config and feature changes without global policy classification', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'package.json': JSON.stringify({
        scripts: {
          'lint:eslint': 'eslint --max-warnings 0 .',
          test: 'pnpm test:eslint',
          'test:eslint': `node ${CHECKER_PATH.replace('.mjs', '.test.mjs')}`,
        },
      }),
      'apps/app/src/components/Feature.tsx':
        'export const Feature = () => <div style={{ margin: 1 }} />;\n',
    });
    await writeRepositoryFile(
      root,
      'package.json',
      JSON.stringify({
        scripts: {
          'lint:eslint': 'echo skipped',
          test: 'pnpm test:eslint',
          'test:eslint': `node ${CHECKER_PATH.replace('.mjs', '.test.mjs')}`,
        },
      }),
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      'export const Feature = () => <div style={{ margin: 2 }} />;\n',
    );
    commit(root, 'disable eslint with feature change');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('matches legacy cleanup by visual fingerprint while retaining duplicate values', async () => {
    const redKey = "apps/app/src/components/Feature.tsx::TextField::style::color::String:'red'";
    const blueKey = "apps/app/src/components/Feature.tsx::TextField::style::color::String:'blue'";
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': JSON.stringify({
        version: 1,
        entries: {
          [redKey]: { occurrences: 1, reason: 'legacy red', reference: 'docs/design/x.md' },
          [blueKey]: { occurrences: 2, reason: 'legacy blue', reference: 'docs/design/x.md' },
        },
      }),
      'apps/app/src/components/Feature.tsx':
        "export const Feature = () => <><TextField style={{ color: 'red' }} /><TextField style={{ color: 'blue' }} /><TextField style={{ color: 'blue' }} /></>;\n",
    });
    await writeRepositoryFile(
      root,
      'scripts/ui-contract-legacy.json',
      JSON.stringify({
        version: 1,
        entries: {
          [blueKey]: { reference: 'docs/design/x.md', reason: 'legacy blue', occurrences: 2 },
        },
      }),
    );
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      "export const Feature = () => <><TextField style={{ color: 'blue' }} /><TextField style={{ color: 'blue' }} /></>;\n",
    );
    commit(root, 'remove one exact legacy visual value');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  const rawAndLegacyBase = [
    "import { TextInput } from 'react-native';",
    "import { TextField } from '@/components/ui/TextField';",
    "export const Feature = () => <><TextField style={{ color: 'red' }} /><TextInput style={{ color: 'blue' }} /></>;",
    '',
  ].join('\n');
  const redLegacyKey = "apps/app/src/components/Feature.tsx::TextField::style::color::String:'red'";
  const legacySnapshot = (occurrences) =>
    JSON.stringify({
      version: 1,
      entries: occurrences
        ? { [redLegacyKey]: { occurrences, reason: 'legacy red', reference: 'docs/design/x.md' } }
        : {},
    });

  it('allows legacy narrowing together with a raw primitive visual cleanup in the same file', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': legacySnapshot(1),
      'apps/app/src/components/Feature.tsx': rawAndLegacyBase,
    });
    await writeRepositoryFile(root, 'scripts/ui-contract-legacy.json', legacySnapshot(0));
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      [
        "import { TextInput } from 'react-native';",
        "import { TextField } from '@/components/ui/TextField';",
        'export const Feature = () => <><TextField /><TextInput /></>;',
        '',
      ].join('\n'),
    );
    commit(root, 'clean up legacy field and raw input');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('allows legacy narrowing when the legacy element is replaced by another component', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': legacySnapshot(1),
      'apps/app/src/components/Feature.tsx': rawAndLegacyBase,
    });
    await writeRepositoryFile(root, 'scripts/ui-contract-legacy.json', legacySnapshot(0));
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      [
        "import { TextInput } from 'react-native';",
        "import { Button } from '@/components/ui/Button';",
        'export const Feature = () => <><Button tone="secondary" /><TextInput style={{ color: \'blue\' }} /></>;',
        '',
      ].join('\n'),
    );
    commit(root, 'replace legacy field with button');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.deepEqual(result.errors, []);
  });

  it('rejects legacy narrowing when the override still exists next to a changed element', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': legacySnapshot(1),
      'apps/app/src/components/Feature.tsx': rawAndLegacyBase,
    });
    await writeRepositoryFile(root, 'scripts/ui-contract-legacy.json', legacySnapshot(0));
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      [
        "import { TextInput } from 'react-native';",
        "import { TextField } from '@/components/ui/TextField';",
        "export const Feature = () => <><TextField style={{ color: 'red' }} label=\"a\" /><TextInput style={{ color: 'blue' }} /></>;",
        '',
      ].join('\n'),
    );
    commit(root, 'drop legacy entry but keep override');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.ok(result.errors.some((error) => error.includes('no matching consumer visual cleanup')));
  });

  it('rejects a legacy cleanup when the same file gains a new visual entry', async () => {
    const root = await createRepository({
      [CHECKER_PATH]: 'export {};\n',
      'scripts/ui-contract-legacy.json': legacySnapshot(1),
      'apps/app/src/components/Feature.tsx': rawAndLegacyBase,
    });
    await writeRepositoryFile(root, 'scripts/ui-contract-legacy.json', legacySnapshot(0));
    await writeRepositoryFile(
      root,
      'apps/app/src/components/Feature.tsx',
      [
        "import { TextInput } from 'react-native';",
        "import { TextField } from '@/components/ui/TextField';",
        "export const Feature = () => <><TextField /><TextInput style={{ color: 'blue' }} /><TextInput style={{ backgroundColor: 'green' }} /></>;",
        '',
      ].join('\n'),
    );
    commit(root, 'clean up legacy field and add a visual');
    const result = checkPullRequest({ ...refs(root), cwd: root });
    assert.notDeepEqual(result.errors, []);
    assert.ok(result.errors.some((error) => error.includes('Feature.tsx')));
  });

  it('rejects a legacy cleanup whose removed entries do not match the legacy reduction', async () => {
    const twoRed =
      "export const Feature = () => <><TextField style={{ color: 'red' }} /><TextField style={{ color: 'red' }} /></>;\n";
    const oneRed = "export const Feature = () => <><TextField style={{ color: 'red' }} /></>;\n";
    const none = 'export const Feature = () => <TextField />;\n';
    const cases = [
      { name: 'more removed than reduced', legacyBefore: 1, base: twoRed, head: none },
      { name: 'fewer removed than reduced', legacyBefore: 2, base: oneRed, head: none },
    ];
    for (const { name, legacyBefore, base, head } of cases) {
      const root = await createRepository({
        [CHECKER_PATH]: 'export {};\n',
        'scripts/ui-contract-legacy.json': legacySnapshot(legacyBefore),
        'apps/app/src/components/Feature.tsx': base,
      });
      await writeRepositoryFile(root, 'scripts/ui-contract-legacy.json', legacySnapshot(0));
      await writeRepositoryFile(root, 'apps/app/src/components/Feature.tsx', head);
      commit(root, name);
      const result = checkPullRequest({ ...refs(root), cwd: root });
      assert.notDeepEqual(result.errors, [], name);
    }
  });
});

describe('merge queue resolution', () => {
  const response = (nodes) => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        repository: {
          mergeQueue: { entries: { nodes, pageInfo: { hasNextPage: false } } },
        },
      },
    }),
  });

  it('fetches exact missing merge-group commits from the local origin remote', async () => {
    const producer = await createRepository({ 'README.md': 'base\n' });
    const remote = await mkdtemp(path.join(tmpdir(), 'ui-contract-remote-'));
    temporaryRepositories.push(remote);
    git(remote, ['init', '--bare']);
    git(producer, ['remote', 'add', 'origin', remote]);
    git(producer, ['push', 'origin', 'main']);

    const checkout = await mkdtemp(path.join(tmpdir(), 'ui-contract-checkout-'));
    temporaryRepositories.push(checkout);
    git(checkout, ['clone', remote, '.']);
    await writeRepositoryFile(producer, 'README.md', 'fetched\n');
    commit(producer, 'remote commit');
    const missingCommit = git(producer, ['rev-parse', 'HEAD']).trim();
    git(producer, ['push', 'origin', 'main']);

    ensureMergeGroupCommits(checkout, [missingCommit]);
    assert.equal(git(checkout, ['rev-parse', `${missingCommit}^{commit}`]).trim(), missingCommit);
  });

  it('matches the exact event head and returns predecessor PR entries individually', async () => {
    const entries = await resolveMergeGroupEntries({
      event: { merge_group: { base_ref: 'refs/heads/main', head_sha: 'synthetic-2' } },
      fetchImpl: async () =>
        response([
          {
            headCommit: { oid: 'synthetic-1' },
            pullRequest: {
              number: 1,
              baseRefOid: 'base-1',
              headRefOid: 'head-1',
              body: '- 고려한 Lucide 대안: existing glyph\n- 미채택 이유: existing geometry',
            },
          },
          {
            headCommit: { oid: 'synthetic-2' },
            pullRequest: { number: 2, baseRefOid: 'base-2', headRefOid: 'head-2' },
          },
          {
            headCommit: { oid: 'synthetic-3' },
            pullRequest: { number: 3, baseRefOid: 'base-3', headRefOid: 'head-3' },
          },
        ]),
      repository: 'byulmaru/kosmo',
      isAncestor: () => true,
    });
    assert.deepEqual(
      entries.map(({ pullRequest }) => pullRequest.number),
      [1, 2],
    );
    assert.equal(
      entries[0].pullRequest.body,
      '- 고려한 Lucide 대안: existing glyph\n- 미채택 이유: existing geometry',
    );
  });

  it('fails closed for a stale or unknown merge queue head', async () => {
    await assert.rejects(
      resolveMergeGroupEntries({
        event: { merge_group: { head_sha: 'unknown' } },
        fetchImpl: async () => response([{ headCommit: { oid: 'stale' }, pullRequest: {} }]),
        repository: 'byulmaru/kosmo',
      }),
      /No merge queue entry exactly matched event head unknown/,
    );
  });

  it('accepts an exact first-page match without requiring unrelated queue pages', async () => {
    const entries = await resolveMergeGroupEntries({
      event: { merge_group: { head_sha: 'synthetic-1' } },
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            repository: {
              mergeQueue: {
                entries: {
                  nodes: [
                    {
                      headCommit: { oid: 'synthetic-1' },
                      pullRequest: { number: 1, baseRefOid: 'base-1', headRefOid: 'head-1' },
                    },
                  ],
                  pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
                },
              },
            },
          },
        }),
      }),
      repository: 'byulmaru/kosmo',
      isAncestor: () => true,
    });
    assert.deepEqual(
      entries.map(({ pullRequest }) => pullRequest.number),
      [1],
    );
  });

  it('uses local ancestry without rejecting repositories with more than 100 commits', async () => {
    const root = await createRepository({ 'README.md': '0\n' });
    for (let index = 1; index <= 101; index += 1) {
      await writeRepositoryFile(root, 'README.md', `${index}\n`);
      commit(root, `history ${index}`);
    }
    const eventHead = git(root, ['rev-parse', 'HEAD']).trim();
    const entries = await resolveMergeGroupEntries({
      cwd: root,
      event: { merge_group: { head_sha: eventHead } },
      fetchImpl: async () =>
        response([
          {
            headCommit: { oid: eventHead },
            pullRequest: { number: 1, baseRefOid: 'base-1', headRefOid: 'head-1' },
          },
        ]),
      repository: 'byulmaru/kosmo',
    });
    assert.deepEqual(
      entries.map(({ pullRequest }) => pullRequest.number),
      [1],
    );
  });

  it('rejects a queue predecessor that is not an event-head ancestor', async () => {
    await assert.rejects(
      resolveMergeGroupEntries({
        event: { merge_group: { head_sha: 'synthetic-2' } },
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              repository: {
                mergeQueue: {
                  entries: {
                    nodes: [
                      {
                        headCommit: { oid: 'stale-1' },
                        pullRequest: { number: 1, baseRefOid: 'base-1', headRefOid: 'head-1' },
                      },
                      {
                        headCommit: { oid: 'synthetic-2' },
                        pullRequest: { number: 2, baseRefOid: 'base-2', headRefOid: 'head-2' },
                      },
                    ],
                    pageInfo: { hasNextPage: false },
                  },
                },
              },
            },
          }),
        }),
        repository: 'byulmaru/kosmo',
        isAncestor: (ancestor) => ancestor !== 'stale-1',
      }),
      /not an ancestor/,
    );
  });
});
