import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ESLint } from 'eslint';
import ts from 'typescript-eslint';
import uiContract from './eslint-ui-contract.mjs';

const repositoryRoot = new URL('..', import.meta.url).pathname;
const eslint = new ESLint({ cwd: repositoryRoot });

async function lint(source, name = 'scripts/ui-contract-fixture.tsx', ruleOptions) {
  const runner = ruleOptions
    ? new ESLint({
        cwd: repositoryRoot,
        overrideConfigFile: true,
        overrideConfig: [
          {
            files: ['**/*.tsx'],
            languageOptions: {
              ecmaVersion: 'latest',
              parser: ts.parser,
              sourceType: 'module',
            },
            plugins: { 'ui-contract': uiContract },
            rules: {
              'ui-contract/no-visual-style-overrides': ['error', { legacySnapshot: ruleOptions }],
            },
          },
        ],
      })
    : eslint;
  const [result] = await runner.lintText(source, { filePath: name });
  assert.ok(result);
  assert.equal(result.fatalErrorCount, 0);
  return result.messages;
}

function violations(messages) {
  return messages.filter(
    ({ ruleId, severity }) => ruleId === 'ui-contract/no-visual-style-overrides' && severity === 2,
  );
}

function iconContractViolations(messages) {
  return messages.filter(
    ({ ruleId, severity }) =>
      severity === 2 && (ruleId === 'no-restricted-imports' || ruleId === 'no-restricted-syntax'),
  );
}

describe('ui-contract/no-visual-style-overrides', () => {
  it('rejects visual overrides through named aliases and local StyleSheet values', async () => {
    const messages = await lint(`
      import { Button as PrimaryButton } from '@/components/ui/Button';
      import { StyleSheet } from 'react-native';

      const styles = StyleSheet.create({ primary: { color: 'red', margin: 4 } });
      export function Fixture() {
        return <PrimaryButton style={styles.primary}>Save</PrimaryButton>;
      }
    `);

    assert.equal(violations(messages).length, 1);
    assert.match(violations(messages)[0].message, /Button.*tone\/size.*UI-only PR/);
  });

  it('resolves namespace components while respecting a shadowed local namespace', async () => {
    const messages = await lint(`
      import * as UI from '@/components/ui';

      function LocalScope() {
        const UI = { Button: 'local' };
        return <UI.Button style={{ backgroundColor: 'red' }}>Local</UI.Button>;
      }

      export function Fixture() {
        return <UI.Button style={{ backgroundColor: 'red' }}>Canonical</UI.Button>;
      }
    `);

    assert.equal(violations(messages).length, 1);
  });

  it('respects a shadowed local component with the same name as an imported component', async () => {
    const messages = await lint(`
      import { Button } from '@/components/ui/Button';

      function Shadowed() {
        const Button = ({ style }) => <div style={style} />;
        return <Button style={{ color: 'red' }}>Local</Button>;
      }

      export function Fixture() {
        return <Button style={{ color: 'red' }}>Canonical</Button>;
      }
    `);

    assert.equal(violations(messages).length, 1);
  });

  it('allows public variants, layout styles, container styles, and unrelated components', async () => {
    const messages = await lint(`
      import { Button } from '@/components/ui/Button';
      import { RadioGroup } from '@/components/ui/RadioGroup';

      function ButtonLike({ style }) {
        return <div style={style} />;
      }

      export function Fixture() {
        return <>
          <Button tone="secondary" size="compact" style={{ margin: 8, width: 120 }}>Save</Button>
          <RadioGroup accessibilityLabel="Choice" onChange={() => {}} value="a" style={{ backgroundColor: 'red' }} />
          <ButtonLike style={{ color: 'red' }} />
        </>;
      }
    `);

    assert.deepEqual(violations(messages), []);
  });

  it('distinguishes control visual style from IconButton target and StateView container style', async () => {
    const messages = await lint(`
      import { IconButton } from '@/components/ui/IconButton';
      import { RadioOption } from '@/components/ui/RadioGroup';
      import { StateView } from '@/components/ui/StateView';
      import { TextField } from '@/components/ui/TextField';

      export function Fixture() {
        return <>
          <IconButton
            accessibilityLabel="More"
            style={{ backgroundColor: 'red', width: 48, height: 48 }}
            visualStyle={{ opacity: 0.5 }}
          />
          <StateView title="Error" style={{ backgroundColor: 'red' }} actionStyle={{ borderColor: 'red' }} />
          <RadioOption option={{ label: 'A', value: 'a' }} style={{ color: 'red' }} />
          <TextField style={{ fontWeight: '600' }} />
        </>;
      }
    `);

    assert.equal(violations(messages).length, 5);
  });

  it('does not inspect unresolved dynamic styles or owner implementation files', async () => {
    const dynamicMessages = await lint(`
      import { Button } from '@/components/ui/Button';
      declare const getStyle: () => unknown;
      export function Fixture() {
        return <Button style={getStyle()}>Save</Button>;
      }
    `);
    assert.deepEqual(violations(dynamicMessages), []);

    const ownerMessages = await lint(
      `
        import { Button } from '@/components/ui/Button';
        export function Fixture() {
          return <Button style={{ color: 'red' }}>Save</Button>;
        }
      `,
      'apps/app/src/components/ui/ColorPickerPanel.tsx',
    );
    assert.deepEqual(violations(ownerMessages), []);
  });

  it('allows an unchanged legacy snapshot entry and reports an edited expression as stale plus new', async () => {
    const snapshot = {
      entries: {
        "scripts/ui-contract-fixture.tsx::Button::style::color::String:'red'": {
          occurrences: 1,
          reason: 'fixture legacy recipe',
          reference: 'scripts/ui-contract-fixture.tsx',
        },
      },
    };
    const unchanged = await lint(
      `
        import { Button } from '@/components/ui/Button';
        export function Fixture() {
          return <Button style={{ color: 'red' }}>Save</Button>;
        }
      `,
      'scripts/ui-contract-fixture.tsx',
      snapshot,
    );
    assert.deepEqual(violations(unchanged), []);

    const edited = await lint(
      `
        import { Button } from '@/components/ui/Button';
        export function Fixture() {
          return <Button style={{ color: 'blue' }}>Save</Button>;
        }
      `,
      'scripts/ui-contract-fixture.tsx',
      snapshot,
    );
    assert.equal(violations(edited).length, 2);
    assert.ok(edited.some(({ message }) => message.includes('stale')));
  });

  it('reports a newly added occurrence and a removed legacy override', async () => {
    const snapshot = {
      entries: {
        "scripts/ui-contract-fixture.tsx::Button::style::color::String:'red'": {
          occurrences: 1,
          reason: 'fixture legacy recipe',
          reference: 'scripts/ui-contract-fixture.tsx',
        },
      },
    };
    const added = await lint(
      `
        import { Button } from '@/components/ui/Button';
        export function Fixture() {
          return <><Button style={{ color: 'red' }}>One</Button><Button style={{ color: 'red' }}>Two</Button></>;
        }
      `,
      'scripts/ui-contract-fixture.tsx',
      snapshot,
    );
    assert.equal(violations(added).length, 1);

    const removed = await lint(
      `
        import { Button } from '@/components/ui/Button';
        export function Fixture() {
          return <Button>Save</Button>;
        }
      `,
      'scripts/ui-contract-fixture.tsx',
      snapshot,
    );
    assert.equal(violations(removed).length, 1);
    assert.ok(removed.some(({ message }) => message.includes('stale')));
  });

  it('resolves local style spreads, repeated style members, JSX props spreads, and string keys', async () => {
    const messages = await lint(`
      import { Button } from '@/components/ui/Button';

      const styles = { first: { color: 'red' }, second: { backgroundColor: 'blue' } };
      const key = 'margin';
      const keyedStyles = { margin: { color: 'red' } };
      const props = { style: { opacity: 0.5 } };
      const visualOverrides = [{ backgroundColor: 'green' }];
      const layoutOverrides = [{ margin: 8 }];
      export function Fixture() {
        return <>
          <Button style={{ ...styles.first, ...styles.second }}>Spread</Button>
          <Button style={[...visualOverrides]}>Visual array spread</Button>
          <Button style={[...layoutOverrides]}>Layout array spread</Button>
          <Button {...props}>Props</Button>
          <Button style={{ ['borderColor']: 'red' }}>Computed</Button>
          <Button style={{ color: 'red' }}>Color</Button>
          <Button style={{ [key]: 8 }}>Dynamic key</Button>
          <Button style={keyedStyles[key]}>Dynamic member</Button>
        </>;
      }
    `);

    assert.equal(violations(messages).length, 6);
  });

  it('rejects new SVG value imports, reexports, and intrinsic SVG elements', async () => {
    const messages = await lint(
      `
        import { Svg } from 'react-native-svg';
        export { Svg as ReexportedSvg } from 'react-native-svg/native';

        export function Fixture() {
          return <svg aria-label="custom" />;
        }
      `,
      'apps/app/src/components/CustomIcon.tsx',
    );

    const iconMessages = iconContractViolations(messages);
    assert.equal(iconMessages.filter(({ ruleId }) => ruleId === 'no-restricted-imports').length, 2);
    assert.equal(iconMessages.filter(({ ruleId }) => ruleId === 'no-restricted-syntax').length, 1);
  });

  it('rejects namespace SVG and Lucide custom APIs through builtin import restrictions', async () => {
    const messages = await lint(
      `
        import * as Svg from 'react-native-svg';
        import * as Lucide from 'lucide-react-native';

        const Custom = Lucide.createLucideIcon('Custom', []);
        export function Fixture() {
          return <Lucide.Icon iconNode={[]} />;
        }
      `,
      'apps/app/src/components/CustomIcon.tsx',
    );

    const iconMessages = iconContractViolations(messages);
    assert.equal(iconMessages.filter(({ ruleId }) => ruleId === 'no-restricted-imports').length, 2);
    assert.equal(iconMessages.filter(({ ruleId }) => ruleId === 'no-restricted-syntax').length, 0);
  });

  it('rejects Lucide custom value reexports', async () => {
    const messages = await lint(
      "export { createLucideIcon, Icon as CustomIcon } from 'lucide-react-native';\n",
      'apps/app/src/components/CustomIcon.tsx',
    );

    assert.equal(
      iconContractViolations(messages).filter(({ ruleId }) => ruleId === 'no-restricted-imports')
        .length,
      2,
    );
  });

  it('allows regular Lucide glyphs and type-only icon imports', async () => {
    const messages = await lint(
      `
        import { Search as SearchIcon } from 'lucide-react-native';
        import type { LucideIcon } from 'lucide-react-native';
        import type { SvgProps } from 'react-native-svg';

        const Local = { Icon: () => null };
        export function Fixture() {
          return <><SearchIcon aria-label="Search" /><Local.Icon /></>;
        }
      `,
      'apps/app/src/components/ExistingIcon.tsx',
    );

    assert.deepEqual(iconContractViolations(messages), []);
  });

  it('allows SVG imports only in the six existing owner files and still blocks Lucide factories', async () => {
    const svgOwners = [
      'apps/app/src/components/ui/StateView.tsx',
      'apps/app/src/components/ui/BottomTabBarIcon.tsx',
      'apps/app/src/components/ui/RadioGroup.tsx',
      'apps/app/src/components/ui/ColorPickerPanel.tsx',
      'apps/app/src/components/reaction/ReactionPendingSpinner.tsx',
      'apps/app/src/components/post/PostComposer.tsx',
    ];

    for (const filePath of svgOwners) {
      const messages = await lint(
        `
          import { Svg } from 'react-native-svg';
          export function Fixture() {
            return <Svg />;
          }
        `,
        filePath,
      );
      assert.deepEqual(iconContractViolations(messages), [], filePath);
    }

    const factoryMessages = await lint(
      `
        import { Svg } from 'react-native-svg';
        import { createLucideIcon } from 'lucide-react-native';
        const Custom = createLucideIcon('Custom', []);
        export function Fixture() {
          return <Svg />;
        }
      `,
      svgOwners[0],
    );
    assert.equal(
      iconContractViolations(factoryMessages).filter(
        ({ ruleId }) => ruleId === 'no-restricted-imports',
      ).length,
      1,
    );
  });

  it('does not apply production icon restrictions to story placeholders or test fixtures', async () => {
    const storyMessages = await lint(
      'export const Placeholder = () => <svg aria-label="placeholder" />;\n',
      'apps/app/src/stories/components/Icon.stories.tsx',
    );
    const testMessages = await lint(
      'export const Fixture = () => <svg aria-label="fixture" />;\n',
      'apps/app/src/components/Icon.test.tsx',
    );

    assert.deepEqual(iconContractViolations(storyMessages), []);
    assert.deepEqual(iconContractViolations(testMessages), []);
  });
});

describe('observable App tests', () => {
  const unitTest = 'apps/app/src/components/example.test.ts';
  const story = 'apps/app/src/stories/example.stories.tsx';
  const childProps = 'export const reply = (bar) => bar.props.children.props.reply;';

  async function errors(source, filePath) {
    const messages = await lint(source, filePath);
    return messages.filter(({ severity }) => severity === 2).map(({ ruleId }) => ruleId);
  }

  it('rejects access to nested React child props', async () => {
    assert.deepEqual(await errors(childProps, unitTest), ['no-restricted-syntax']);
    assert.deepEqual(
      await errors("export const reply = (bar) => bar['props'].children['props'].reply;", unitTest),
      ['no-restricted-syntax'],
    );
  });

  it('rejects collecting test IDs as the observed values', async () => {
    const source = `export function check(rows, expect) {
      const ids = rows.map((row) => row.getAttribute('data-testid'));
      expect(ids).toEqual(['first', 'second']);
    }`;
    assert.deepEqual(await errors(source, story), ['no-restricted-syntax']);
    const explicitReturn =
      "export const ids = (rows) => rows.map((row) => { return row.getAttribute('data-testid'); });";
    assert.deepEqual(await errors(explicitReturn, story), ['no-restricted-syntax']);
  });

  it('allows test IDs as locators and visible state assertions', async () => {
    const source = `export function check(rows, expect, within, view) {
      const row = rows.find((row) => row.getAttribute('data-testid') === 'target');
      expect(within(row).getByRole('button', { name: '답글' })).toBeVisible();
      expect(view.getByTestId('thread')).toContainText('게시글 본문');
    }`;
    assert.deepEqual(await errors(source, story), []);
    assert.deepEqual(
      await errors('export const label = (button) => button.props.accessibilityLabel;', unitTest),
      [],
    );
  });

  it('keeps the restrictions inside App tests and stories', async () => {
    assert.deepEqual(await errors(childProps, 'apps/app/src/components/example.ts'), []);
  });

  it('keeps reporting a violation with an inline disable', async () => {
    assert.deepEqual(
      await errors(`/* eslint-disable no-restricted-syntax */\n${childProps}`, unitTest),
      ['no-restricted-syntax'],
    );
  });
});

describe('Avatar visual contract', () => {
  it('rejects visual style on Avatar and accepts layout style and enum props', async () => {
    const visual = await lint(`
      import { Avatar } from '@/components/ui/Avatar';
      export function Fixture() {
        return <Avatar label="코스모" style={{ backgroundColor: 'red', width: 48 }} />;
      }
    `);
    assert.equal(violations(visual).length, 1);
    assert.match(violations(visual)[0].message, /Avatar.*size\/elevation/);

    const allowed = await lint(`
      import { Avatar } from '@/components/ui/Avatar';
      export function Fixture() {
        return <Avatar label="코스모" size={48} elevation="hero" style={{ marginTop: 4 }} />;
      }
    `);
    assert.deepEqual(violations(allowed), []);
  });
});

describe('ui-contract/primitives-only', () => {
  const screenFile = 'apps/app/src/components/post/Fixture.tsx';

  async function lintPrimitives(source, baselineFiles = {}, name = screenFile) {
    const runner = new ESLint({
      cwd: repositoryRoot,
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['**/*.tsx'],
          languageOptions: {
            ecmaVersion: 'latest',
            parser: ts.parser,
            sourceType: 'module',
          },
          plugins: { 'ui-contract': uiContract },
          rules: {
            'ui-contract/primitives-only': [
              'error',
              { baseline: { version: 1, files: baselineFiles } },
            ],
          },
        },
      ],
    });
    const [result] = await runner.lintText(source, { filePath: name });
    assert.ok(result);
    assert.equal(result.fatalErrorCount, 0);
    return result.messages.filter(({ ruleId }) => ruleId === 'ui-contract/primitives-only');
  }

  const rawSource = `
    import { Pressable, Text, View } from 'react-native';
    export function Fixture() {
      return (
        <View>
          <Text>a</Text>
          <Pressable />
        </View>
      );
    }
  `;

  it('reports only the excess over the baseline for each category', async () => {
    const messages = await lintPrimitives(rawSource, { [screenFile]: { 'raw-primitive': 1 } });

    assert.equal(messages.length, 1);
    assert.match(messages[0].message, /raw-primitive <Pressable>.*현재 2건, baseline 1건/);
    assert.match(messages[0].message, /components\/ui의 기본 컴포넌트를 조합하라/);
  });

  it('reports every occurrence when the file has no baseline entry', async () => {
    assert.equal((await lintPrimitives(rawSource)).length, 2);
  });

  it('passes when the count equals the baseline', async () => {
    assert.deepEqual(await lintPrimitives(rawSource, { [screenFile]: { 'raw-primitive': 2 } }), []);
  });

  it('asks to lower the baseline when the count dropped', async () => {
    const messages = await lintPrimitives(rawSource, {
      [screenFile]: { 'raw-primitive': 3, 'visual-style': 2 },
    });

    assert.equal(messages.length, 2);
    assert.match(messages[0].message, /raw-primitive.*baseline을 2\(으\)로 낮춰라/);
    assert.match(messages[1].message, /visual-style.*baseline을 0\(으\)로 낮춰라/);
  });

  it('ignores files inside components/ui', async () => {
    assert.deepEqual(
      await lintPrimitives(rawSource, {}, 'apps/app/src/components/ui/Fixture.tsx'),
      [],
    );
  });

  it('counts aliased and namespace imports of react-native primitives', async () => {
    const messages = await lintPrimitives(`
      import * as RN from 'react-native';
      import { Switch as Toggle, Modal as Sheet } from 'react-native';
      export function Fixture() {
        return (
          <RN.Text>
            <Toggle />
            <Sheet />
          </RN.Text>
        );
      }
    `);

    assert.deepEqual(
      messages.map(({ message }) => message.match(/<(\w+)>/)?.[1]),
      ['Text', 'Switch', 'Modal'],
    );
  });

  it('does not count View or primitives that are not from react-native', async () => {
    const messages = await lintPrimitives(`
      import { Image, ScrollView, View } from 'react-native';
      import { Text } from '@/components/ui/Text';
      export function Fixture() {
        return (
          <View>
            <Text>ui</Text>
            <Image />
            <ScrollView />
          </View>
        );
      }
    `);

    assert.deepEqual(messages, []);
  });

  it('does not count a shadowed local name as the imported primitive', async () => {
    const messages = await lintPrimitives(`
      import { Text } from 'react-native';
      export function Fixture({ Text }) {
        return <Text />;
      }
    `);

    assert.deepEqual(messages, []);
  });

  it('counts visual keys in StyleSheet.create and style props but not layout keys', async () => {
    const messages = await lintPrimitives(`
      import { StyleSheet, View } from 'react-native';
      const styles = StyleSheet.create({
        box: { padding: 4, gap: 2, flex: 1, color: 'red', borderRadius: 4 },
      });
      export function Fixture() {
        return (
          <View
            style={[styles.box, { backgroundColor: 'blue', margin: 1 }]}
            contentContainerStyle={{ opacity: 0.5, flexDirection: 'row' }}
            other={{ color: 'green' }}
          />
        );
      }
    `);

    assert.deepEqual(
      messages.map(({ message }) => message.match(/visual-style (\w+):/)?.[1]),
      ['color', 'borderRadius', 'backgroundColor', 'opacity'],
    );
  });

  it('counts a visual key once even when a style prop sits inside StyleSheet.create', async () => {
    const messages = await lintPrimitives(`
      import { StyleSheet } from 'react-native';
      const styles = StyleSheet.create({ box: { color: 'red' } });
      export const Fixture = () => <View style={StyleSheet.create({ a: { color: 'blue' } }).a} />;
    `);

    assert.equal(messages.length, 2);
  });

  it('counts visual keys whether the value is a token or a literal', async () => {
    const messages = await lintPrimitives(`
      import { StyleSheet } from 'react-native';
      import { theme } from '@/theme';
      const styles = StyleSheet.create({
        a: { color: theme.text },
        b: { 'fontFamily': 'Pretendard' },
      });
    `);

    assert.equal(messages.length, 2);
  });

  function details(messages) {
    return messages.map(
      ({ message }) => message.match(/(?:raw-primitive|visual-style) ([^:]+):/)?.[1],
    );
  }

  it('does not count top-level StyleSheet.create keys as style properties', async () => {
    const messages = await lintPrimitives(`
      import { StyleSheet } from 'react-native';
      const styles = StyleSheet.create({
        backgroundBlocked: { padding: 1 },
        opacityDim: { color: 'red' },
      });
    `);

    assert.deepEqual(details(messages), ['color']);
  });

  it('counts Animated.Text from react-native but not Animated.View', async () => {
    const messages = await lintPrimitives(`
      import * as RN from 'react-native';
      import { Animated, Animated as Anim } from 'react-native';
      export function Fixture() {
        return (
          <Animated.View>
            <Animated.Text />
            <Anim.Text />
            <RN.Animated.Text />
            <Anim.View />
          </Animated.View>
        );
      }
    `);

    assert.deepEqual(details(messages), ['<Animated.Text>', '<Animated.Text>', '<Animated.Text>']);
  });

  it('does not count Animated.Text from another module', async () => {
    const messages = await lintPrimitives(`
      import { Animated } from 'react-native-reanimated';
      export const Fixture = () => <Animated.Text />;
    `);

    assert.deepEqual(messages, []);
  });

  it('counts each JSX use of createAnimatedComponent over a raw primitive', async () => {
    const messages = await lintPrimitives(`
      import { Animated, Pressable, View } from 'react-native';
      const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
      const AnimatedView = Animated.createAnimatedComponent(View);
      const Unused = Animated.createAnimatedComponent(Pressable);
      export function Fixture() {
        return (
          <AnimatedView>
            <AnimatedPressable />
            <AnimatedPressable />
          </AnimatedView>
        );
      }
    `);

    assert.equal(messages.length, 2);
    assert.match(messages[0].message, /raw-primitive <Pressable>/);
  });

  it('counts createAnimatedComponent through a react-native namespace import', async () => {
    const messages = await lintPrimitives(`
      import * as RN from 'react-native';
      const AnimatedInput = RN.Animated.createAnimatedComponent(RN.TextInput);
      export const Fixture = () => <AnimatedInput />;
    `);

    assert.equal(messages.length, 1);
    assert.match(messages[0].message, /raw-primitive <TextInput>/);
  });

  it('counts gesture-handler primitives but not its other exports', async () => {
    const messages = await lintPrimitives(`
      import * as Gesture from 'react-native-gesture-handler';
      import { GestureDetector, Pressable, TextInput as Field } from 'react-native-gesture-handler';
      export function Fixture() {
        return (
          <GestureDetector>
            <Pressable />
            <Field />
            <Gesture.TouchableOpacity />
            <Gesture.GestureHandlerRootView />
          </GestureDetector>
        );
      }
    `);

    assert.deepEqual(details(messages), ['<Pressable>', '<TextInput>', '<TouchableOpacity>']);
  });

  it('counts visual keys of a same-file object that flows into a style prop', async () => {
    const messages = await lintPrimitives(`
      import { View } from 'react-native';
      const frame = { borderWidth: 1, margin: 2 };
      const unused = { color: 'red' };
      export function Fixture() {
        const tint = { backgroundColor: 'blue' };
        let shadow = { shadowOpacity: 0.2 };
        return (
          <View style={frame} contentContainerStyle={[tint, shadow]} pointerEvents={unused} />
        );
      }
    `);

    assert.deepEqual(details(messages), ['borderWidth', 'backgroundColor', 'shadowOpacity']);
  });

  it('counts a same-file object that flows into StyleSheet.create', async () => {
    const messages = await lintPrimitives(`
      import { StyleSheet } from 'react-native';
      const base = { color: 'red' };
      const styles = StyleSheet.create({ box: base, other: { ...base, fontSize: 12 } });
    `);

    assert.deepEqual(details(messages), ['color', 'fontSize']);
  });

  it('counts only the accessed member of a same-file style map', async () => {
    const messages = await lintPrimitives(`
      import { View } from 'react-native';
      const palette = { a: { color: 'red' }, b: { opacity: 0.5 } };
      export const Fixture = () => <View style={palette.b} />;
    `);

    assert.deepEqual(details(messages), ['opacity']);
  });

  it('counts a visual key once however many paths reach it', async () => {
    const messages = await lintPrimitives(`
      import { StyleSheet, View } from 'react-native';
      const shared = { color: 'red' };
      const styles = StyleSheet.create({ box: shared });
      export const Fixture = () => (
        <View style={[shared, styles.box]} contentContainerStyle={shared} />
      );
    `);

    assert.equal(messages.length, 1);
  });

  it('terminates on self-referencing style variables', async () => {
    const messages = await lintPrimitives(`
      import { View } from 'react-native';
      const a = b;
      const b = a;
      export const Fixture = () => <View style={a} />;
    `);

    assert.deepEqual(messages, []);
  });
  it('reports a lucide icon rendered as JSX beyond the baseline', async () => {
    const messages = await lintPrimitives(`
      import { Bell } from 'lucide-react-native';
      export function Fixture() {
        return <Bell />;
      }
    `);

    assert.equal(messages.length, 1);
    assert.match(messages[0].message, /raw-icon <Bell>.*현재 1건, baseline 0건/);
    assert.match(messages[0].message, /아이콘은 components\/ui\/Icon으로 그려라\./);
    assert.doesNotMatch(messages[0].message, /기본 컴포넌트를 조합하라/);
  });

  it('does not report a lucide icon passed as a value or imported as a type', async () => {
    const messages = await lintPrimitives(`
      import { Icon } from '@/components/ui/Icon';
      import { Bell } from 'lucide-react-native';
      import type { LucideIcon } from 'lucide-react-native';
      const icon: LucideIcon = Bell;
      export function Fixture() {
        return <Icon icon={Bell} size={20} />;
      }
    `);

    assert.deepEqual(messages, []);
  });

  it('ignores lucide icons rendered inside components/ui', async () => {
    const messages = await lintPrimitives(
      `
      import { Bell } from 'lucide-react-native';
      export function Fixture() {
        return <Bell />;
      }
    `,
      {},
      'apps/app/src/components/ui/Fixture.tsx',
    );

    assert.deepEqual(messages, []);
  });
});
