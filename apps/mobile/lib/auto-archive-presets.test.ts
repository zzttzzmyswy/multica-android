import { QueryClient } from "@tanstack/react-query";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationPreferenceResponseSchema } from "@/data/schemas";
import {
  AUTO_ARCHIVE_KEYS,
  AUTO_ARCHIVE_PRESETS,
  applyNotificationPreferencePatch,
  autoArchiveActionsOn,
  autoArchivePreferences,
  autoArchivePreset,
  deriveNotificationPreferencePatch,
  rollbackNotificationPreferencePatch,
} from "./auto-archive-presets";

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.test";
});

vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:///mock";
    exists = false;
  },
  Paths: { document: { uri: "file:///doc" } },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

let api: typeof import("@/data/api").api;
let notificationPreferenceKeys: typeof import("@/data/queries/notification-preferences").notificationPreferenceKeys;
let applyResolveAutoArchivePromptCache: typeof import("@/data/mutations/notification-preferences").applyResolveAutoArchivePromptCache;
let invalidateAfterAutoArchivePrompt: typeof import("@/data/mutations/notification-preferences").invalidateAfterAutoArchivePrompt;

beforeAll(async () => {
  api = (await import("@/data/api")).api;
  notificationPreferenceKeys = (
    await import("@/data/queries/notification-preferences")
  ).notificationPreferenceKeys;
  const muts = await import("@/data/mutations/notification-preferences");
  applyResolveAutoArchivePromptCache = muts.applyResolveAutoArchivePromptCache;
  invalidateAfterAutoArchivePrompt = muts.invalidateAfterAutoArchivePrompt;
});

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("auto-archive presets & 9-key mapping", () => {
  it("recognizes handled (default), completed, never, and custom presets", () => {
    // Empty preferences inherit server defaults: completed + agent_trigger = handled.
    expect(autoArchivePreset({})).toBe("handled");
    expect(autoArchiveActionsOn({})).toEqual([
      "auto_archive_completed",
      "auto_archive_on_agent_trigger",
    ]);

    expect(
      autoArchivePreset(autoArchivePreferences(AUTO_ARCHIVE_PRESETS.completed)),
    ).toBe("completed");
    expect(
      autoArchivePreset(autoArchivePreferences(AUTO_ARCHIVE_PRESETS.never)),
    ).toBe("never");
    expect(
      autoArchivePreset(
        autoArchivePreferences([
          "auto_archive_completed",
          "auto_archive_on_comment",
        ]),
      ),
    ).toBe("custom");
  });

  it("expands all 9 auto-archive keys explicitly to all/muted", () => {
    const prefs = autoArchivePreferences([
      "auto_archive_completed",
      "auto_archive_on_labels",
    ]);
    expect(Object.keys(prefs).sort()).toEqual([...AUTO_ARCHIVE_KEYS].sort());
    expect(prefs.auto_archive_completed).toBe("all");
    expect(prefs.auto_archive_on_labels).toBe("all");
    expect(prefs.auto_archive_on_agent_trigger).toBe("muted");
    expect(prefs.auto_archive_on_comment).toBe("muted");
    expect(prefs.auto_archive_on_status).toBe("muted");
    expect(prefs.auto_archive_on_assignee).toBe("muted");
    expect(prefs.auto_archive_on_priority).toBe("muted");
    expect(prefs.auto_archive_on_project).toBe("muted");
    expect(prefs.auto_archive_on_dates).toBe("muted");
  });

  it("derives, applies, and rolls back sparse patches including auto-archive keys", () => {
    const patch = deriveNotificationPreferencePatch(
      {},
      { auto_archive_on_agent_trigger: "muted", auto_archive_on_comment: "all" },
    );
    expect(patch).toEqual({
      auto_archive_on_agent_trigger: "muted",
      auto_archive_on_comment: "all",
    });

    const applied = applyNotificationPreferencePatch({}, patch);
    expect(applied).toEqual({
      auto_archive_on_agent_trigger: "muted",
      auto_archive_on_comment: "all",
    });

    // Resetting back to defaults keeps the map sparse.
    const reverted = rollbackNotificationPreferencePatch(applied, patch, {});
    expect(reverted).toEqual({});
  });
});

describe("NotificationPreferenceResponseSchema & resolveAutoArchivePrompt cache sync", () => {
  it("preserves auto_archive_prompt boolean and degrades malformed value to undefined", () => {
    expect(
      NotificationPreferenceResponseSchema.parse({
        workspace_id: "ws-1",
        preferences: { auto_archive_completed: "all" },
        auto_archive_prompt: true,
      }),
    ).toMatchObject({
      workspace_id: "ws-1",
      auto_archive_prompt: true,
    });

    expect(
      NotificationPreferenceResponseSchema.parse({
        workspace_id: "ws-1",
        preferences: {},
        auto_archive_prompt: "not-a-bool",
      }).auto_archive_prompt,
    ).toBeUndefined();
  });

  it("POSTs resolveAutoArchivePrompt and syncs workspace cache + cross-workspace invalidations", async () => {
    const serverResp = {
      workspace_id: "ws-1",
      preferences: autoArchivePreferences(AUTO_ARCHIVE_PRESETS.handled),
      auto_archive_prompt: false,
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(serverResp), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await api.resolveAutoArchivePrompt(
      autoArchivePreferences(AUTO_ARCHIVE_PRESETS.handled),
    );
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://api.test/api/notification-preferences/auto-archive-prompt",
    );
    expect((fetchSpy.mock.calls[0]?.[1] as RequestInit).method).toBe("POST");
    expect(result.auto_archive_prompt).toBe(false);

    const qc = new QueryClient();
    applyResolveAutoArchivePromptCache(qc, "ws-1", result);
    expect(qc.getQueryData(notificationPreferenceKeys.all("ws-1"))).toEqual(
      result,
    );

    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    invalidateAfterAutoArchivePrompt(qc);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: notificationPreferenceKeys.root(),
    });
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ predicate: expect.any(Function) }),
    );
  });
});
