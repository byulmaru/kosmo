import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const eslint = new ESLint({ cwd });

async function ruleIds(source, filePath) {
  const [result] = await eslint.lintText(source, { filePath });
  assert.equal(result.fatalErrorCount, 0);
  return result.messages.map(({ ruleId }) => ruleId);
}

const cases = [
  {
    rule: 'documented-contracts/graphql-nullable-default',
    rejected: [['apps/api/src/graphql/example.ts', 'export const field = { nullable: false };\n']],
    allowed: [
      ['apps/api/src/graphql/example.ts', 'export const field = { nullable: true };\n'],
      ['apps/api/src/example.ts', 'export const field = { nullable: false };\n'],
    ],
  },
  {
    rule: 'documented-contracts/unique-violation-helper',
    rejected: [
      [
        'apps/api/src/graphql/example.ts',
        "export const isDuplicate = (code: string) => code === '23505';\n",
      ],
      ['packages/core/services/example.ts', 'export const code = `23505`;\n'],
    ],
    allowed: [
      ['packages/core/db/utils.ts', "export const code = '23505';\n"],
      ['packages/core/services/example.test.ts', "export const failure = { code: '23505' };\n"],
      ['apps/api/src/example.ts', 'export const limit = 23505;\n'],
    ],
  },
  {
    rule: '@typescript-eslint/no-restricted-imports',
    rejected: [
      [
        'packages/core/db/relations.ts',
        "import { defineRelations } from 'drizzle-orm';\n\nexport const define = defineRelations;\n",
      ],
      [
        'packages/core/db/relations.ts',
        "import { relations } from 'drizzle-orm/_relations';\n\nexport const define = relations;\n",
      ],
      [
        'apps/app/src/components/Editor.tsx',
        "import { Editor } from '@tiptap/core';\n\nexport const editor = Editor;\n",
      ],
      [
        'apps/app/src/components/Body.tsx',
        "import { Node } from 'prosemirror-model';\n\nexport const node = Node;\n",
      ],
      [
        'apps/app/src/components/Photo.tsx',
        "import { Image } from 'expo-image';\n\nexport const photo = Image;\n",
      ],
    ],
    allowed: [
      [
        'apps/app/src/components/Photo.tsx',
        "import type { ImageProps } from 'expo-image';\n\nexport type PhotoProps = ImageProps;\n",
      ],
      [
        'apps/app/src/lib/RemoteImage.tsx',
        "import { Image } from 'expo-image';\n\nexport const photo = Image;\n",
      ],
      [
        'packages/core/db/query.ts',
        "import { eq } from 'drizzle-orm';\n\nexport const equals = eq;\n",
      ],
      [
        'apps/app/src/components/Body.tsx',
        "import type { Node } from 'prosemirror-model';\n\nexport type BodyNode = Node;\n",
      ],
      [
        'packages/core/post/content.ts',
        "import { Node } from 'prosemirror-model';\n\nexport const node = Node;\n",
      ],
    ],
  },
  {
    rule: 'documented-contracts/story-fragment-key-cast',
    rejected: [
      [
        'apps/app/src/components/PostCard.stories.tsx',
        'export const post = {} as unknown as PostCard_post$key;\n',
      ],
    ],
    allowed: [
      ['apps/app/src/components/PostCard.stories.tsx', 'export const post = {} as Post;\n'],
      ['apps/app/src/components/PostCard.tsx', 'export const post = {} as PostCard_post$key;\n'],
    ],
  },
  {
    rule: 'documented-contracts/activity-pick-allowlist',
    rejected: [
      [
        'apps/worker/src/workflows/example.ts',
        "import type * as activities from '../activities';\n\nexport type Allowed = Pick<typeof activities, 'sendActivity'>;\n",
      ],
      [
        'apps/worker/src/workflows/example.ts',
        "import type * as activities from '../activities';\n\nexport type Allowed = Pick<typeof activities, 'a' | 'b'>;\n",
      ],
    ],
    allowed: [
      [
        'apps/worker/src/workflows/example.ts',
        "export type Details = Pick<{ error: string; result: string }, 'error'>;\n",
      ],
      [
        'apps/worker/src/workflows/example.ts',
        "import type { Media } from '@kosmo/core/db';\n\nexport type Row = Pick<typeof Media.$inferSelect, 'id' | 'type'>;\n",
      ],
      [
        'apps/worker/src/example.workflow.test.ts',
        "import type * as activities from './activities';\n\nexport type Mocked = Pick<typeof activities, 'sendActivity'>;\n",
      ],
    ],
  },
  {
    rule: 'documented-contracts/app-slack-env',
    rejected: [
      ['apps/app/src/feedback.ts', 'export const url = process.env.SLACK_FEEDBACK_WEBHOOK_URL;\n'],
      [
        'apps/app/src/feedback.ts',
        "export const url = process.env['SLACK_FEEDBACK_WEBHOOK_URL'];\n",
      ],
      ['apps/app/src/feedback.ts', 'export const { SLACK_FEEDBACK_WEBHOOK_URL } = process.env;\n'],
    ],
    allowed: [
      ['apps/app/src/feedback.ts', 'export const url = process.env.EXPO_PUBLIC_API_URL;\n'],
      ['apps/api/src/feedback.ts', 'export const url = process.env.SLACK_FEEDBACK_WEBHOOK_URL;\n'],
    ],
  },
];

for (const { rule, rejected, allowed } of cases) {
  for (const [filePath, source] of rejected) {
    test(`${rule} rejects ${filePath}: ${source.trim().split('\n').at(-1)}`, async () => {
      assert.ok((await ruleIds(source, filePath)).includes(rule));
    });
  }
  for (const [filePath, source] of allowed) {
    test(`${rule} allows ${filePath}: ${source.trim().split('\n').at(-1)}`, async () => {
      assert.ok(!(await ruleIds(source, filePath)).includes(rule));
    });
  }
}

test('keeps the existing app SVG import guard next to the editor runtime guard', async () => {
  const ids = await ruleIds(
    "import Svg from 'react-native-svg';\n\nexport const svg = Svg;\n",
    'apps/app/src/components/Example.tsx',
  );
  assert.ok(ids.includes('no-restricted-imports'));
});
