/**
 * Inbox auto-archive presets + notification preference patch helpers.
 *
 * Mirrors `packages/core/notification-preferences/auto-archive-presets.ts` and
 * `packages/core/notification-preferences/patch.ts` (v0.17.4-myswy.1) so
 * mobile and web agree on every server default, preset classification, and
 * atomic PATCH derivation.
 */
import type {
  AutoArchiveKey,
  NotificationPreferences,
} from "@multica/core/types";

type PreferenceKey = keyof NotificationPreferences;
type PreferenceValues = Record<PreferenceKey, string | undefined>;

export const AUTO_ARCHIVE_KEYS = [
  "auto_archive_completed",
  "auto_archive_on_agent_trigger",
  "auto_archive_on_comment",
  "auto_archive_on_status",
  "auto_archive_on_assignee",
  "auto_archive_on_priority",
  "auto_archive_on_project",
  "auto_archive_on_dates",
  "auto_archive_on_labels",
] as const satisfies readonly AutoArchiveKey[];

export type AutoArchivePreset = "never" | "completed" | "handled";

export const AUTO_ARCHIVE_PRESET_ORDER: readonly AutoArchivePreset[] = [
  "handled",
  "completed",
  "never",
];

/**
 * The actions each preset archives on. `handled`, the default for members who
 * never chose, matches what the server does with no stored keys.
 */
export const AUTO_ARCHIVE_PRESETS: Record<
  AutoArchivePreset,
  readonly AutoArchiveKey[]
> = {
  never: [],
  completed: ["auto_archive_completed"],
  handled: ["auto_archive_completed", "auto_archive_on_agent_trigger"],
};

export const AUTO_ARCHIVE_GROUPS = [
  {
    key: "settle",
    actions: [
      { key: "auto_archive_completed", label: "completed" },
      { key: "auto_archive_on_agent_trigger", label: "agentTrigger" },
      { key: "auto_archive_on_comment", label: "comment" },
      { key: "auto_archive_on_status", label: "status" },
      { key: "auto_archive_on_assignee", label: "assignee" },
    ],
  },
  {
    key: "tidy",
    actions: [
      { key: "auto_archive_on_priority", label: "priority" },
      { key: "auto_archive_on_project", label: "project" },
      { key: "auto_archive_on_dates", label: "dates" },
      { key: "auto_archive_on_labels", label: "labels" },
    ],
  },
] as const satisfies readonly {
  key: "settle" | "tidy";
  actions: readonly { key: AutoArchiveKey; label: string }[];
}[];

/**
 * Effective default for every notification preference key when omitted from
 * the sparse server map (`server/internal/inbox/registry.go` and
 * `server/internal/inbox/auto_archive.go`).
 */
export const NOTIFICATION_PREFERENCE_DEFAULTS: {
  [K in PreferenceKey]-?: NonNullable<NotificationPreferences[K]>;
} = {
  assignments: "all",
  status_changes: "muted",
  comments: "all",
  squad_handoffs: "muted",
  chat_replies: "all",
  mentions: "all",
  reactions: "all",
  updates: "all",
  new_issues: "all",
  agent_activity: "all",
  system_notifications: "all",
  auto_archive_completed: "all",
  auto_archive_on_agent_trigger: "all",
  auto_archive_on_comment: "muted",
  auto_archive_on_status: "muted",
  auto_archive_on_assignee: "muted",
  auto_archive_on_priority: "muted",
  auto_archive_on_project: "muted",
  auto_archive_on_dates: "muted",
  auto_archive_on_labels: "muted",
  others_issues: "key_updates",
};

const PREFERENCE_KEYS = Object.keys(
  NOTIFICATION_PREFERENCE_DEFAULTS,
) as PreferenceKey[];

/** The effective value of a preference, filling in its server default. */
export function notificationPreferenceValue<K extends PreferenceKey>(
  preferences: NotificationPreferences,
  key: K,
): NonNullable<NotificationPreferences[K]> {
  return (preferences[key] ??
    NOTIFICATION_PREFERENCE_DEFAULTS[key]) as NonNullable<
    NotificationPreferences[K]
  >;
}

function withValue(
  preferences: NotificationPreferences,
  key: PreferenceKey,
  value: string,
): NotificationPreferences {
  const next = { ...preferences } as PreferenceValues;
  if (value === NOTIFICATION_PREFERENCE_DEFAULTS[key]) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next as NotificationPreferences;
}

/** Smallest atomic PATCH between two preference bags. */
export function deriveNotificationPreferencePatch(
  previous: NotificationPreferences,
  next: NotificationPreferences,
): NotificationPreferences {
  const patch = {} as PreferenceValues;
  for (const key of PREFERENCE_KEYS) {
    const previousValue = notificationPreferenceValue(previous, key);
    const nextValue = notificationPreferenceValue(next, key);
    if (previousValue !== nextValue) {
      patch[key] = nextValue;
    }
  }
  return patch as NotificationPreferences;
}

/** Applies a preference patch while keeping defaults sparse. */
export function applyNotificationPreferencePatch(
  current: NotificationPreferences,
  patch: NotificationPreferences,
): NotificationPreferences {
  let next = { ...current };
  for (const key of PREFERENCE_KEYS) {
    const value = patch[key];
    if (value !== undefined) {
      next = withValue(next, key, value);
    }
  }
  return next;
}

/** Rolls back only values that still match this mutation's optimistic patch. */
export function rollbackNotificationPreferencePatch(
  current: NotificationPreferences,
  patch: NotificationPreferences,
  previous: NotificationPreferences,
): NotificationPreferences {
  let next = { ...current };
  for (const key of PREFERENCE_KEYS) {
    const patchedValue = patch[key];
    if (
      patchedValue === undefined ||
      notificationPreferenceValue(current, key) !== patchedValue
    ) {
      continue;
    }
    next = withValue(next, key, notificationPreferenceValue(previous, key));
  }
  return next;
}

/** The auto-archive actions turned on in `preferences`. */
export function autoArchiveActionsOn(
  preferences: NotificationPreferences,
): AutoArchiveKey[] {
  return AUTO_ARCHIVE_KEYS.filter(
    (key) => notificationPreferenceValue(preferences, key) === "all",
  );
}

/** The preset `preferences` match, or `"custom"` when they match none. */
export function autoArchivePreset(
  preferences: NotificationPreferences,
): AutoArchivePreset | "custom" {
  const on = autoArchiveActionsOn(preferences);
  const match = (Object.keys(AUTO_ARCHIVE_PRESETS) as AutoArchivePreset[]).find(
    (preset) => {
      const actions = AUTO_ARCHIVE_PRESETS[preset];
      return (
        actions.length === on.length &&
        actions.every((key) => on.includes(key))
      );
    },
  );
  return match ?? "custom";
}

/** Every auto-archive key set `"all"` or `"muted"` so exactly `on` archive. */
export function autoArchivePreferences(
  on: readonly AutoArchiveKey[],
): NotificationPreferences {
  return Object.fromEntries(
    AUTO_ARCHIVE_KEYS.map((key) => [key, on.includes(key) ? "all" : "muted"]),
  ) as NotificationPreferences;
}
