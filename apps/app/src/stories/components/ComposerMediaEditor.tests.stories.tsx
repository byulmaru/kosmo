import baseMeta, {
  AltTextCodePointLimitContract as altTextCodePointLimitContract,
  EditModeContract as editModeContract,
  FeatureFlagOffContract as featureFlagOffContract,
  FutureImageEditPreviewContract as futureImageEditPreviewContract,
  InteractionContract as interactionContract,
  MobileDefaultContract as mobileDefaultContract,
  MobileFeatureFlagOffContract as mobileFeatureFlagOffContract,
  MobileRightsInteractionContract as mobileRightsInteractionContract,
  MobileStaleFeatureFlagDropContract as mobileStaleFeatureFlagDropContract,
  MobileSubmittedRightsLockedContract as mobileSubmittedRightsLockedContract,
  MobileToolInteractionContract as mobileToolInteractionContract,
  PlaygroundMobileViewportContract as playgroundMobileViewportContract,
  ReorderContract as reorderContract,
  RightsInteractionContract as rightsInteractionContract,
  StaleFeatureFlagDropContract as staleFeatureFlagDropContract,
  SubmittedRightsLockedContract as submittedRightsLockedContract,
} from './ComposerMediaEditor.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Composer Media Editor/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const AltTextCodePointLimitContract: Story = altTextCodePointLimitContract;
export const EditModeContract: Story = editModeContract;
export const FutureImageEditPreviewContract: Story = futureImageEditPreviewContract;
export const FeatureFlagOffContract: Story = featureFlagOffContract;
export const MobileDefaultContract: Story = mobileDefaultContract;
export const MobileFeatureFlagOffContract: Story = mobileFeatureFlagOffContract;
export const ReorderContract: Story = reorderContract;
export const RightsInteractionContract: Story = rightsInteractionContract;
export const MobileRightsInteractionContract: Story = mobileRightsInteractionContract;
export const MobileStaleFeatureFlagDropContract: Story = mobileStaleFeatureFlagDropContract;
export const MobileSubmittedRightsLockedContract: Story = mobileSubmittedRightsLockedContract;
export const MobileToolInteractionContract: Story = mobileToolInteractionContract;
export const PlaygroundMobileViewportContract: Story = playgroundMobileViewportContract;
export const StaleFeatureFlagDropContract: Story = staleFeatureFlagDropContract;
export const SubmittedRightsLockedContract: Story = submittedRightsLockedContract;
