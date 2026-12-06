import { View } from 'react-native';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { NavigationLink } from '@/components/shell/NavigationLink';
import { Text } from '@/components/ui/Text';
import { TextLink } from '@/components/ui/TextLink';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Href } from 'expo-router';

const meta = {
  args: { children: '이용 약관 보기', onPress: fn() },
  argTypes: {
    variant: {
      control: 'select',
      options: [
        undefined,
        'headingM',
        'headingS',
        'copyL',
        'copyM',
        'copyS',
        'labelL',
        'labelM',
        'labelS',
        'contentM',
      ],
    },
  },
  component: TextLink,
  excludeStories: ['DisabledContract', 'InteractionContract', 'NavigationLinkContract'],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/TextLink',
} satisfies Meta<typeof TextLink>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: { controls: { disable: false, include: ['children', 'variant'] } },
  render: (args) => <TextLink {...args} />,
};

export const InteractionContract: Story = {
  render: (args) => <TextLink {...args} />,
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const link = within(canvasElement).getByRole('link', { name: '이용 약관 보기' });
    await userEvent.click(link);
    expect(args.onPress).toHaveBeenCalledOnce();
    args.onPress?.mockClear();
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const DisabledContract: Story = {
  args: { disabled: true },
  render: (args) => <TextLink {...args} />,
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const link = within(canvasElement).getByRole('link', { name: '이용 약관 보기' });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link).toHaveAttribute('tabindex', '-1');
    await userEvent.tab();
    expect(link).not.toHaveFocus();
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const NavigationLinkContract: Story = {
  render: (args) => (
    <NavigationLink href={'/terms' as Href}>
      <TextLink {...args} />
    </NavigationLink>
  ),
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const link = within(canvasElement).getByRole('link', { name: '이용 약관 보기' });
    expect(link).toHaveAttribute('href', '/terms');
    await userEvent.click(link);
    expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const InlineAndVariants: Story = {
  render: () => (
    <Catalog>
      <Section title="Inline in a paragraph">
        <Text tone="secondary" variant="copyM">
          계속하면 <TextLink onPress={() => undefined}>이용 약관</TextLink>과{' '}
          <TextLink onPress={() => undefined} variant="labelM">
            개인정보 처리방침
          </TextLink>
          에 동의한 것으로 봅니다.
        </Text>
      </Section>
      <Section title="Standalone variants">
        <View style={{ alignItems: 'flex-start', gap: space[8] }}>
          <TextLink onPress={() => undefined} variant="copyL">
            copyL
          </TextLink>
          <TextLink onPress={() => undefined} variant="copyM">
            copyM
          </TextLink>
          <TextLink onPress={() => undefined} variant="labelS">
            labelS
          </TextLink>
        </View>
      </Section>
    </Catalog>
  ),
};

export const LongContent: Story = {
  render: () => (
    <View style={{ maxWidth: 240, width: '100%' }}>
      <Text>
        긴 링크 문구가 여러 줄로 줄바꿈되어도{' '}
        <TextLink onPress={() => undefined}>
          밑줄과 링크 색이 줄마다 끊기지 않고 이어져야 하는 아주 긴 링크 문구
        </TextLink>
        가 문장 흐름을 유지합니다.
      </Text>
    </View>
  ),
};
