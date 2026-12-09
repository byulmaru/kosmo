import { View } from 'react-native';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { Catalog, Row, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SurfaceBorder, SurfaceTone } from '@/components/ui/Surface';

const tones = [
  'canvas',
  'surface',
  'elevated',
  'inverse',
  'disabled',
] as const satisfies readonly SurfaceTone[];
const borders = [
  'none',
  'subtle',
  'default',
  'strong',
  'disabled',
  'selected',
] as const satisfies readonly SurfaceBorder[];
const elevations = ['flat', 'raised', 'floating', 'overlay'] as const;
const paddings = [0, 4, 8, 12, 16, 24, 32, 48] as const;
const radii = [0, 4, 8, 12, 16, 20, 24, 'full'] as const;

const meta = {
  args: {
    border: 'default',
    children: '표면 안의 내용',
    elevation: 'flat',
    padding: 16,
    radius: 12,
    tone: 'surface',
  },
  argTypes: {
    border: { control: 'select', options: borders },
    elevation: { control: 'select', options: elevations },
    padding: { control: 'select', options: paddings },
    radius: { control: 'select', options: radii },
    tone: { control: 'select', options: tones },
  },
  component: Surface,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Surface',
} satisfies Meta<typeof Surface>;

export default meta;
type Story = StoryObj<typeof meta>;

const sample = { alignSelf: 'flex-start', minWidth: 120 } as const;

function SampleText({ inverse = false, label }: { inverse?: boolean; label: string }) {
  return (
    <Text tone={inverse ? 'inverse' : 'default'} variant="labelM">
      {label}
    </Text>
  );
}

export const Playground: Story = {
  parameters: {
    controls: {
      disable: false,
      include: ['border', 'children', 'elevation', 'padding', 'radius', 'tone'],
    },
  },
  render: ({ children, tone, ...args }) => (
    <View style={{ padding: space[24] }}>
      <Surface {...args} style={sample} tone={tone}>
        <SampleText
          inverse={tone === 'inverse'}
          label={typeof children === 'string' ? children : ''}
        />
      </Surface>
    </View>
  ),
};

export const Tones: Story = {
  render: () => (
    <Catalog>
      <Section title="Tone">
        <Row>
          {tones.map((tone) => (
            <Surface border="subtle" key={tone} padding={16} radius={12} style={sample} tone={tone}>
              <SampleText inverse={tone === 'inverse'} label={tone} />
            </Surface>
          ))}
        </Row>
      </Section>
      <Section title="Hover and pressed overlay">
        <Row>
          <View style={{ ...sample, minHeight: 56, position: 'relative' }}>
            <SampleText label="hover 덮개 아래" />
            <Surface
              pointerEvents="none"
              style={{ bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 }}
              tone="hover"
            />
          </View>
          <View style={{ ...sample, minHeight: 56, position: 'relative' }}>
            <SampleText label="pressedSubtle 덮개 아래" />
            <Surface
              pointerEvents="none"
              style={{ bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 }}
              tone="pressedSubtle"
            />
          </View>
        </Row>
      </Section>
      <Section title="Without tone">
        <Surface border="default" padding={16} radius={12} style={sample}>
          <SampleText label="배경 없음" />
        </Surface>
      </Section>
    </Catalog>
  ),
};

export const Borders: Story = {
  render: () => (
    <Catalog>
      <Section title="Border">
        <Row>
          {borders.map((border) => (
            <Surface
              border={border}
              key={border}
              padding={16}
              radius={12}
              style={sample}
              tone="surface"
            >
              <SampleText label={border} />
            </Surface>
          ))}
        </Row>
      </Section>
      <Section title="Radius">
        <Row>
          {radii.map((radius) => (
            <Surface
              border="default"
              key={radius}
              padding={12}
              radius={radius}
              style={{ minWidth: 64 }}
              tone="surface"
            >
              <SampleText label={String(radius)} />
            </Surface>
          ))}
        </Row>
      </Section>
    </Catalog>
  ),
};

export const Elevations: Story = {
  render: () => (
    <Catalog>
      <Section title="Elevation">
        <Row>
          {elevations.map((elevation) => (
            <Surface
              border="subtle"
              elevation={elevation}
              key={elevation}
              padding={16}
              radius={12}
              style={sample}
              tone="elevated"
            >
              <SampleText label={elevation} />
            </Surface>
          ))}
        </Row>
      </Section>
    </Catalog>
  ),
};

export const LongContent: Story = {
  render: () => (
    <View style={{ maxWidth: 240, width: '100%' }}>
      <Surface border="default" padding={16} radius={12} tone="surface">
        <Text>
          표면 안의 문구가 길어서 여러 줄로 줄바꿈되어도 테두리와 여백이 내용을 감싸야 합니다
        </Text>
      </Surface>
    </View>
  ),
};
