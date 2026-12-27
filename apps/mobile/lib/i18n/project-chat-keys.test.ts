import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const LOCALES_DIR = path.resolve(__dirname, "locales");
const en = JSON.parse(
  readFileSync(path.join(LOCALES_DIR, "en.json"), "utf8"),
) as Record<string, string>;
const zh = JSON.parse(
  readFileSync(path.join(LOCALES_DIR, "zh.json"), "utf8"),
) as Record<string, string>;

const REQUIRED_KEYS = [
  "project.tabChat",
  "project.chat.activateDescription",
  "project.chat.activateFailed",
  "project.chat.activatePickerTitle",
  "project.chat.activateTitle",
  "project.chat.archivedReadonly",
  "project.chat.compactAction",
  "project.chat.compactAlready",
  "project.chat.compactBusy",
  "project.chat.compactConfirmMessage",
  "project.chat.compactConfirmTitle",
  "project.chat.compactDone",
  "project.chat.compactFailed",
  "project.chat.compactTitle",
  "project.chat.leadAgent",
  "project.chat.leadFailed",
  "project.chat.leadReply",
  "project.chat.noAgent",
  "project.chat.noPermissionMessage",
  "project.chat.noPermissionTitle",
  "project.chat.originWithLead",
  "project.chat.privateNote",
  "project.chat.revoked",
  "project.chat.starterPlan",
  "project.chat.starterReview",
  "project.chat.swapBlockedPending",
  "project.chat.swapBlockedTitle",
  "project.chat.swapBlockedUnverified",
  "project.chat.swapFailed",
  "project.chat.swapPickerHint",
  "project.chat.swapPickerTitle",
  "project.runningAgents.agentsOne",
  "project.runningAgents.agentsOther",
  "project.runningAgents.pillOne",
  "project.runningAgents.pillOther",
  "project.runningAgents.title",
  "project.checkin.archived",
  "project.checkin.automatic",
  "project.checkin.briefFallbackTitle",
  "project.checkin.briefTitle",
  "project.checkin.cadenceShort",
  "project.checkin.cancelled",
  "project.checkin.closed",
  "project.checkin.dailyShort",
  "project.checkin.dailyTimeLabel",
  "project.checkin.description",
  "project.checkin.errorBusy",
  "project.checkin.errorFailed",
  "project.checkin.errorNoPermission",
  "project.checkin.errorOffline",
  "project.checkin.errorUnavailable",
  "project.checkin.every",
  "project.checkin.failedReason",
  "project.checkin.frequency",
  "project.checkin.idlePaused",
  "project.checkin.instructionsCustom",
  "project.checkin.instructionsDefault",
  "project.checkin.instructionsNote",
  "project.checkin.instructionsRestore",
  "project.checkin.instructionsTitle",
  "project.checkin.instructionsUnsaved",
  "project.checkin.interval14400",
  "project.checkin.interval1800",
  "project.checkin.interval3600",
  "project.checkin.interval86400",
  "project.checkin.jumpToMessage",
  "project.checkin.last",
  "project.checkin.loading",
  "project.checkin.localTime",
  "project.checkin.manual",
  "project.checkin.nextCheckin",
  "project.checkin.nextRun",
  "project.checkin.off",
  "project.checkin.outcomeNoChange",
  "project.checkin.outcomeSilent",
  "project.checkin.overdue",
  "project.checkin.pausedShort",
  "project.checkin.quietActive",
  "project.checkin.quietCustomize",
  "project.checkin.quietEnd",
  "project.checkin.quietEqual",
  "project.checkin.quietHours",
  "project.checkin.quietInherited",
  "project.checkin.quietStart",
  "project.checkin.quietUseDefault",
  "project.checkin.retry",
  "project.checkin.runNow",
  "project.checkin.running",
  "project.checkin.settings",
  "project.checkin.shortLabel",
  "project.checkin.started",
  "project.checkin.statusFailed",
  "project.checkin.timeFormatHint",
  "project.checkin.timeout",
  "project.checkin.timezone",
  "project.checkin.title",
  "project.checkin.updateFailed",
  "project.checkin.viewBrief",
];

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!).sort();
}

describe("Project Chat / Running Agents / Check-in i18n completeness", () => {
  it("defines every required key in both en and zh with matching placeholders", () => {
    for (const key of REQUIRED_KEYS) {
      expect(en[key], `en missing ${key}`).toBeTruthy();
      expect(zh[key], `zh missing ${key}`).toBeTruthy();
      expect(
        placeholders(zh[key]!),
        `placeholder mismatch for ${key}`,
      ).toEqual(placeholders(en[key]!));
    }
  });
});
