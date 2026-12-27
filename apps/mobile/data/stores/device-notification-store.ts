/**
 * Device-local notification preferences store.
 *
 * Persisted to a per-device JSON file via `expo-file-system` (same pattern as
 * `type-appearance-store.ts`, zero extra dependencies). Controls Android
 * push/background delivery knobs that belong to the phone in the hand rather
 * than a server workspace:
 *   - `deviceAlertsEnabled`       — master toggle for OS banners on this device
 *   - `foregroundAlertsEnabled`   — alert while in-app on another screen/workspace
 *   - `backgroundRealtimeEnabled` — persistent native OkHttp WebSocket FGS (<1s)
 *   - `periodicSyncEnabled`       — 15-min Android JobScheduler fallback
 *   - `permissionPrompted`        — avoid nagging Android 13+ permission dialog
 */
import { create } from "zustand";
import { File, Paths } from "expo-file-system";

export interface DeviceNotificationPrefs {
  deviceAlertsEnabled: boolean;
  foregroundAlertsEnabled: boolean;
  backgroundRealtimeEnabled: boolean;
  periodicSyncEnabled: boolean;
  permissionPrompted: boolean;
}

export const DEFAULT_DEVICE_NOTIFICATION_PREFS: DeviceNotificationPrefs = {
  deviceAlertsEnabled: true,
  foregroundAlertsEnabled: true,
  backgroundRealtimeEnabled: true,
  periodicSyncEnabled: true,
  permissionPrompted: false,
};

export function parseDeviceNotificationPrefs(
  raw: unknown,
): DeviceNotificationPrefs {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const boolOr = (key: keyof DeviceNotificationPrefs): boolean =>
    typeof src[key] === "boolean"
      ? (src[key] as boolean)
      : DEFAULT_DEVICE_NOTIFICATION_PREFS[key];

  return {
    deviceAlertsEnabled: boolOr("deviceAlertsEnabled"),
    foregroundAlertsEnabled: boolOr("foregroundAlertsEnabled"),
    backgroundRealtimeEnabled: boolOr("backgroundRealtimeEnabled"),
    periodicSyncEnabled: boolOr("periodicSyncEnabled"),
    permissionPrompted: boolOr("permissionPrompted"),
  };
}

let persistChain: Promise<void> = Promise.resolve();

function prefsFile(): File {
  return new File(Paths.document, "multica-device-notifications.json");
}

function persist(state: DeviceNotificationPrefs): void {
  persistChain = persistChain
    .then(() => {
      prefsFile().write(JSON.stringify(state));
    })
    .catch(() => {
      // Best-effort device preference persistence.
    });
}

interface DeviceNotificationStore extends DeviceNotificationPrefs {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: (patch: Partial<DeviceNotificationPrefs>) => void;
}

let hydratePromise: Promise<void> | null = null;

export const useDeviceNotificationStore = create<DeviceNotificationStore>(
  (set, get) => ({
    ...DEFAULT_DEVICE_NOTIFICATION_PREFS,
    hydrated: false,

    hydrate: () => {
      if (get().hydrated) return Promise.resolve();
      if (hydratePromise) return hydratePromise;
      hydratePromise = (async () => {
        try {
          const file = prefsFile();
          if (file.exists) {
            const text = await file.text();
            const parsed = parseDeviceNotificationPrefs(JSON.parse(text));
            set({ ...parsed, hydrated: true });
            return;
          }
        } catch {
          // Corrupt or missing file falls back cleanly to defaults.
        }
        set({ hydrated: true });
      })();
      return hydratePromise;
    },

    update: (patch) => {
      const curr = get();
      const next: DeviceNotificationPrefs = {
        deviceAlertsEnabled:
          patch.deviceAlertsEnabled ?? curr.deviceAlertsEnabled,
        foregroundAlertsEnabled:
          patch.foregroundAlertsEnabled ?? curr.foregroundAlertsEnabled,
        backgroundRealtimeEnabled:
          patch.backgroundRealtimeEnabled ?? curr.backgroundRealtimeEnabled,
        periodicSyncEnabled:
          patch.periodicSyncEnabled ?? curr.periodicSyncEnabled,
        permissionPrompted: patch.permissionPrompted ?? curr.permissionPrompted,
      };
      set(next);
      persist(next);
    },
  }),
);
