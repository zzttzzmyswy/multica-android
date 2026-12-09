// Node-lane stub: no keychain off-device. Returns null so the app falls back
// to its device-locale branch — the same branch a fresh install takes.
export async function getItemAsync() {
  return null;
}
export async function setItemAsync() {}
export async function deleteItemAsync() {}
