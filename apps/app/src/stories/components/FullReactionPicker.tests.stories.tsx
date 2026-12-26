import baseMeta, {
  InteractionContract as interactionContract,
  LoadingContract as loadingContract,
  MobileHandleContract as mobileHandleContract,
  MobileOverlayContract as mobileOverlayContract,
  MobileWebSearchScrollResetContract as mobileWebSearchScrollResetContract,
  RecentSectionContract as recentSectionContract,
  RecentTwoRowsMobileWebContract as recentTwoRowsMobileWebContract,
  RecentTwoRowsNativeContract as recentTwoRowsNativeContract,
  RecentTwoRowsWebContract as recentTwoRowsWebContract,
  SearchScrollResetContract as searchScrollResetContract,
  SequentialKeyboardBrowseContract as sequentialKeyboardBrowseContract,
  WebMobileFitsViewportContract as webMobileFitsViewportContract,
} from './FullReactionPicker.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Full Reaction Picker/Tests',
} satisfies Meta<typeof baseMeta.component>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const LoadingContract: Story = loadingContract;
export const MobileOverlayContract: Story = mobileOverlayContract;
export const RecentSectionContract: Story = recentSectionContract;
export const RecentTwoRowsWebContract: Story = recentTwoRowsWebContract;
export const SearchScrollResetContract: Story = searchScrollResetContract;
export const RecentTwoRowsMobileWebContract: Story = recentTwoRowsMobileWebContract;
export const RecentTwoRowsNativeContract: Story = recentTwoRowsNativeContract;
export const SequentialKeyboardBrowseContract: Story = sequentialKeyboardBrowseContract;
export const WebMobileFitsViewportContract: Story = webMobileFitsViewportContract;

export const MobileWebSearchScrollResetContract: Story = mobileWebSearchScrollResetContract;
export const MobileHandleContract: Story = mobileHandleContract;
