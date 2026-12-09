// Node-lane stub: the bench measures pure computation, and the real module
// only supplies the device locale. Same shape the app destructures, so the
// module under test runs its real code path.
export function getLocales() {
  return [{ languageCode: "zh", languageTag: "zh-CN" }];
}
