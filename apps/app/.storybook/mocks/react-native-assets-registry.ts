// react-native-svg's web resolver imports this package, which is neither installed nor declared by react-native-svg.
// Storybook never registers packager assets, so numeric asset sources are reported as missing.
export function getAssetByID(): undefined {
  return undefined;
}
