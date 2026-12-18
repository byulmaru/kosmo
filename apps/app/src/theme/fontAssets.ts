import { Platform } from 'react-native';
import { fontFamilies } from './tokens';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro needs a static require for bundled assets.
const pretendardAsset = require('pretendard/dist/public/variable/PretendardVariable.ttf');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro needs a static require for bundled assets.
const suitAsset = require('@sun-typeface/suit/fonts/variable/ttf/SUIT-Variable.ttf');

export const fontAssets = Platform.select<Record<string, number>>({
  ios: {
    Pretendard: pretendardAsset,
    SUIT: suitAsset,
  },
  default: {
    [fontFamilies.content]: pretendardAsset,
    [fontFamilies.ui]: suitAsset,
  },
});
