/**
 * Per-workspace persisted display preferences for Multica 1.0 Inbox Working
 * section (collapsed state, compact view, and mine/workspace scope).
 *
 * Uses best-effort `expo-file-system` persistence matching
 * `comment-collapse-store.ts` with no extra native dependencies.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { File, Paths } from "expo-file-system";
import type { V1InboxWorkingScope } from "@/lib/v1-inbox-sections";

export interface InboxV1Prefs {
  workingCollapsed: boolean;
  workingOthersCollapsed: boolean;
  workingCompact: boolean;
  workingScope: V1InboxWorkingScope;
}

export const DEFAULT_INBOX_V1_PREFS: InboxV1Prefs = {
  workingCollapsed: false,
  workingOthersCollapsed: false,
  workingCompact: false,
  workingScope: "mine",
};

export function normalizeInboxV1Prefs(raw: unknown): InboxV1Prefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_INBOX_V1_PREFS };
  const obj = raw as Record<string, unknown>;
  return {
    workingCollapsed:
      typeof obj.workingCollapsed === "boolean"
        ? obj.workingCollapsed
        : DEFAULT_INBOX_V1_PREFS.workingCollapsed,
    workingOthersCollapsed:
      typeof obj.workingOthersCollapsed === "boolean"
        ? obj.workingOthersCollapsed
        : DEFAULT_INBOX_V1_PREFS.workingOthersCollapsed,
    workingCompact:
      typeof obj.workingCompact === "boolean"
        ? obj.workingCompact
        : DEFAULT_INBOX_V1_PREFS.workingCompact,
    workingScope:
      obj.workingScope === "workspace" || obj.workingScope === "mine"
        ? obj.workingScope
        : DEFAULT_INBOX_V1_PREFS.workingScope,
  };
}

interface InboxV1PrefsState {
  byWorkspace: Partial<Record<string, InboxV1Prefs>>;
  hydrated: Record<string, boolean>;
  hydrate: (wsId: string) => Promise<void>;
  update: (wsId: string, patch: Partial<InboxV1Prefs>) => void;
}

let persistChain: Promise<void> = Promise.resolve();

function prefsFile(wsId: string): File {
  return new File(Paths.document, `multica-inbox-v1-prefs-${wsId}.json`);
}

function persist(wsId: string, prefs: InboxV1Prefs): void {
  persistChain = persistChain
    .then(() => {
      prefsFile(wsId).write(JSON.stringify(prefs));
    })
    .catch(() => undefined);
}

export const useInboxV1PrefsStore = create<InboxV1PrefsState>((set) => ({
  byWorkspace: {},
  hydrated: {},

  hydrate: async (wsId) => {
    set((s) => {
      if (s.hydrated[wsId]) return s;
      return { hydrated: { ...s.hydrated, [wsId]: true } };
    });
    let raw: unknown = null;
    try {
      const file = prefsFile(wsId);
      if (file.exists) raw = JSON.parse(await file.text()) as unknown;
    } catch {
      raw = null;
    }
    const normalized = normalizeInboxV1Prefs(raw);
    set((s) => {
      if (s.byWorkspace[wsId] !== undefined) return s;
      return { byWorkspace: { ...s.byWorkspace, [wsId]: normalized } };
    });
  },

  update: (wsId, patch) =>
    set((s) => {
      const prev = s.byWorkspace[wsId] ?? DEFAULT_INBOX_V1_PREFS;
      const next: InboxV1Prefs = { ...prev, ...patch };
      persist(wsId, next);
      return { byWorkspace: { ...s.byWorkspace, [wsId]: next } };
    }),
}));

export function useInboxV1Prefs(wsId: string | null) {
  const prefs = useInboxV1PrefsStore(
    (s) => (wsId ? s.byWorkspace[wsId] : undefined) ?? DEFAULT_INBOX_V1_PREFS,
  );
  const hydrate = useInboxV1PrefsStore((s) => s.hydrate);
  const update = useInboxV1PrefsStore((s) => s.update);

  useEffect(() => {
    if (wsId) void hydrate(wsId);
  }, [wsId, hydrate]);

  return {
    ...prefs,
    setWorkingCollapsed: (workingCollapsed: boolean) =>
      wsId && update(wsId, { workingCollapsed }),
    setWorkingOthersCollapsed: (workingOthersCollapsed: boolean) =>
      wsId && update(wsId, { workingOthersCollapsed }),
    setWorkingCompact: (workingCompact: boolean) =>
      wsId && update(wsId, { workingCompact }),
    setWorkingScope: (workingScope: V1InboxWorkingScope) =>
      wsId && update(wsId, { workingScope }),
  };
}
