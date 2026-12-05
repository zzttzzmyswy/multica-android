// Node-lane stub for `react-native`. The bench measures pure computation; RN's
// real entry is Flow-typed and unbundleable by esbuild. Anything the pure
// helpers touch (Platform.OS, StyleSheet.flatten, Dimensions) is answered here
// with the Android values the app would see, so a module that reads them takes
// the same branch it does on the S22-family device we measure on.
export const Platform = { OS: "android", select: (o) => o.android ?? o.default };
export const Dimensions = {
  get: () => ({ width: 411, height: 866, scale: 2.625, fontScale: 1 }),
  addEventListener: () => ({ remove() {} }),
};
export const StyleSheet = {
  create: (s) => s,
  flatten: (s) => s,
  hairlineWidth: 1,
  absoluteFill: {},
  absoluteFillObject: {},
};
export const PixelRatio = { get: () => 2.625, getFontScale: () => 1, roundToNearestPixel: (n) => n };
export const NativeModules = {};
export const I18nManager = { isRTL: false };
export const Appearance = { getColorScheme: () => "light", addChangeListener: () => ({ remove() {} }) };
export default {};
