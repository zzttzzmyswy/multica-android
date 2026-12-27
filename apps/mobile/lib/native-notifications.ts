/**
 * Safe JS bridge to the Android native `MulticaNotifications` module injected
 * by `plugins/with-android-notifications.js`.
 *
 * No-ops gracefully on iOS, web, Expo Go, and Node vitest so callers never
 * need platform guards around every call site.
 */
import { NativeModules, Platform } from "react-native";
import type { MobileNotificationPayload } from "./mobile-notifications";

export type NotificationPermissionStatus =
  | "granted"
  | "denied"
  | "blocked"
  | "unsupported";

export interface NativeBackgroundSyncConfig {
  apiBaseUrl: string;
  token: string;
  userId: string;
  activeWorkspaceId: string;
  activeWorkspaceSlug: string;
  workspaces: Array<{ id: string; slug: string; name: string }>;
  systemNotificationsMuted: boolean;
  chatRepliesMuted: boolean;
  deviceAlertsEnabled: boolean;
  backgroundRealtimeEnabled: boolean;
  periodicSyncEnabled: boolean;
  clientVersion: string;
  /** Localized strings shown in the silent foreground-service status notification. */
  serviceTitle: string;
  serviceBodyConnected: string;
  serviceBodyConnecting: string;
  fallbackInboxTitle: string;
  fallbackChatTitle: string;
  fallbackNewMessageBody: string;
}

export interface NativeBackgroundSyncStatus {
  realtimeRunning: boolean;
  periodicScheduled: boolean;
}

interface NativeMulticaNotificationsSpec {
  getPermissionStatus(): Promise<NotificationPermissionStatus>;
  requestPermission(): Promise<NotificationPermissionStatus>;
  openSystemNotificationSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  configureBackgroundSync(configJson: string): Promise<NativeBackgroundSyncStatus>;
  setAppForegroundState(inForeground: boolean): void;
  showLocalNotification(payloadJson: string): Promise<boolean>;
  markIdsSeen(idsJson: string): void;
  cancelNotificationsByTag(tag: string): void;
  clearSession(): Promise<void>;
  sendTestNotification(title: string, body: string, deepLink: string): Promise<boolean>;
}

function getNativeModule(): NativeMulticaNotificationsSpec | null {
  if (Platform.OS !== "android") return null;
  const mod = (
    NativeModules as { MulticaNotifications?: NativeMulticaNotificationsSpec }
  ).MulticaNotifications;
  return mod ?? null;
}

export function isNativeNotificationsAvailable(): boolean {
  return getNativeModule() !== null;
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionStatus> {
  const mod = getNativeModule();
  if (!mod) return "unsupported";
  try {
    return await mod.getPermissionStatus();
  } catch {
    return "denied";
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionStatus> {
  const mod = getNativeModule();
  if (!mod) return "unsupported";
  try {
    return await mod.requestPermission();
  } catch {
    return "denied";
  }
}

export async function openSystemNotificationSettings(): Promise<void> {
  const mod = getNativeModule();
  if (!mod) return;
  try {
    await mod.openSystemNotificationSettings();
  } catch {
    // Best-effort OEM intent.
  }
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  const mod = getNativeModule();
  if (!mod) return;
  try {
    await mod.openBatteryOptimizationSettings();
  } catch {
    // Best-effort OEM intent.
  }
}

export async function isIgnoringBatteryOptimizations(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.isIgnoringBatteryOptimizations();
  } catch {
    return false;
  }
}

export async function configureNativeBackgroundSync(
  config: NativeBackgroundSyncConfig,
): Promise<NativeBackgroundSyncStatus> {
  const mod = getNativeModule();
  if (!mod) return { realtimeRunning: false, periodicScheduled: false };
  try {
    return await mod.configureBackgroundSync(JSON.stringify(config));
  } catch {
    return { realtimeRunning: false, periodicScheduled: false };
  }
}

export function setNativeAppForegroundState(inForeground: boolean): void {
  const mod = getNativeModule();
  if (!mod) return;
  try {
    mod.setAppForegroundState(inForeground);
  } catch {
    // Ignore native bridge error during teardown.
  }
}

export async function showNativeNotification(
  payload: MobileNotificationPayload,
): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.showLocalNotification(JSON.stringify(payload));
  } catch {
    return false;
  }
}

export function markNativeNotificationIdsSeen(ids: readonly string[]): void {
  const mod = getNativeModule();
  if (!mod || ids.length === 0) return;
  try {
    mod.markIdsSeen(JSON.stringify(ids));
  } catch {
    // Best-effort dedupe seeding.
  }
}

export function cancelNativeNotificationsByTag(tag: string): void {
  const mod = getNativeModule();
  if (!mod || !tag) return;
  try {
    mod.cancelNotificationsByTag(tag);
  } catch {
    // Best-effort cleanup.
  }
}

export async function clearNativeNotificationSession(): Promise<void> {
  const mod = getNativeModule();
  if (!mod) return;
  try {
    await mod.clearSession();
  } catch {
    // Ignore teardown failures on sign-out.
  }
}

export async function sendNativeTestNotification(params: {
  title: string;
  body: string;
  deepLink: string;
}): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.sendTestNotification(
      params.title,
      params.body,
      params.deepLink,
    );
  } catch {
    return false;
  }
}
