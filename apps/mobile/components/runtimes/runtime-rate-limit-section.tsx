/**
 * Runtime multi-pool remaining rate-limits section (detail screen) and
 * compact inline bar (runtimes list rows) — aligned with Web
 * `packages/views/runtimes/components/rate-limit-section.tsx` (MUL-11840).
 */
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import {
  describeRateLimitWindow,
  hasActiveRateLimitCredits,
  orderRateLimitWindowViews,
  parseRateLimitWindowLabel,
  runtimeReportsRateLimits,
  summarizeRateLimitViews,
  type RateLimitPeriodHint,
  type RateLimitTone,
  type RateLimitWindowView,
} from "@multica/core/runtimes";
import type {
  AgentRuntime,
  RuntimeRateLimits,
  RuntimeRateLimitWindow,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { runtimeRateLimitsOptions } from "@/data/queries/runtime-rate-limits";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useAuthStore } from "@/data/auth-store";
import { resolveViewingTimezone } from "@/lib/timezone";
import { useTimeAgo } from "@/lib/time-ago";
import { useAppLocale, useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { cn } from "@/lib/utils";

const FILL_TONE: Record<RateLimitTone, string> = {
  normal: "bg-brand",
  warning: "bg-warning",
  critical: "bg-destructive",
};

const TEXT_TONE: Record<RateLimitTone, string> = {
  normal: "text-foreground",
  warning: "text-warning",
  critical: "text-destructive",
};

export function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function useRateLimitText() {
  const { t } = useTranslation();
  const locale = useAppLocale();
  const user = useAuthStore((s) => s.user);
  const tz = resolveViewingTimezone(user);

  const resetFormat = useMemo(() => {
    try {
      const weekday = new Intl.DateTimeFormat(locale, {
        weekday: "short",
        timeZone: tz,
      });
      const time = new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: tz,
      });
      return (date: Date) => `${weekday.format(date)} ${time.format(date)}`;
    } catch {
      return (date: Date) =>
        `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
    }
  }, [locale, tz]);

  const creditFormat = useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    } catch {
      return null;
    }
  }, [locale]);

  const creditBalance = (balance: string) => {
    const n = Number(balance);
    return balance.trim() !== "" && Number.isFinite(n) && creditFormat
      ? creditFormat.format(n)
      : balance;
  };

  const duration = (minutes: number) => {
    if (minutes < 60) {
      return t("runtimes.rateLimits.durationMinutes", {
        minutes: Math.max(1, minutes),
      });
    }
    if (minutes < 24 * 60) {
      return t("runtimes.rateLimits.durationHours", {
        hours: Math.floor(minutes / 60),
        minutes: minutes % 60,
      });
    }
    return t("runtimes.rateLimits.durationDays", {
      days: Math.floor(minutes / (24 * 60)),
      hours: Math.floor((minutes % (24 * 60)) / 60),
    });
  };

  const periodShort = (
    period: RateLimitPeriodHint,
    window: RuntimeRateLimitWindow,
  ) => {
    switch (period) {
      case "session":
        return window.window_minutes > 0 && window.window_minutes % 60 === 0
          ? t("runtimes.rateLimits.shortSessionHours", {
              hours: window.window_minutes / 60,
            })
          : t("runtimes.rateLimits.shortSession");
      case "weekly":
        return t("runtimes.rateLimits.shortWeekly");
      case "monthly":
        return t("runtimes.rateLimits.shortMonthly");
    }
  };

  const windowLabel = (window: RuntimeRateLimitWindow) => {
    const parsed = parseRateLimitWindowLabel(window);
    if (parsed.pool) {
      if (parsed.period) {
        return `${parsed.pool} · ${periodShort(parsed.period, window)}`;
      }
      if (parsed.customSuffix) return `${parsed.pool} · ${parsed.customSuffix}`;
      return parsed.pool;
    }
    switch (window.kind) {
      case "session":
        return window.window_minutes > 0 && window.window_minutes % 60 === 0
          ? t("runtimes.rateLimits.windowSessionHours", {
              hours: window.window_minutes / 60,
            })
          : t("runtimes.rateLimits.windowSession");
      case "weekly":
        return t("runtimes.rateLimits.windowWeekly");
      case "weekly_opus":
        return t("runtimes.rateLimits.windowWeeklyOpus");
      case "weekly_sonnet":
        return t("runtimes.rateLimits.windowWeeklySonnet");
      case "monthly":
        return t("runtimes.rateLimits.windowMonthly");
      default:
        return t("runtimes.rateLimits.windowGeneric");
    }
  };

  const reset = (view: RateLimitWindowView) => {
    if (view.hasReset) return t("runtimes.rateLimits.resetSince");
    if (view.resetsInMinutes === undefined || !view.window.resets_at) {
      return null;
    }
    if (view.resetsInMinutes < 24 * 60) {
      return t("runtimes.rateLimits.resetsIn", {
        duration: duration(view.resetsInMinutes),
      });
    }
    return t("runtimes.rateLimits.resetsAt", {
      time: resetFormat(new Date(view.window.resets_at)),
    });
  };

  const usage = (view: RateLimitWindowView) => {
    if (view.limited) return t("runtimes.rateLimits.limited");
    if (view.remaining === undefined) return null;
    return t("runtimes.rateLimits.remaining", {
      pct: Math.round(view.remaining),
    });
  };

  const usageShort = (view: RateLimitWindowView) => {
    if (view.hasReset) return t("runtimes.rateLimits.resetShort");
    if (view.limited) return t("runtimes.rateLimits.limited");
    if (view.remaining === undefined) return null;
    return t("runtimes.rateLimits.remainingShort", {
      pct: Math.round(view.remaining),
    });
  };

  const verdict = (
    view: RateLimitWindowView,
  ): { text: string; tone: RateLimitTone } | null => {
    if (view.hasReset || view.limited) return null;
    if (
      view.aheadOfPace !== undefined &&
      view.runsOutInMinutes !== undefined
    ) {
      return {
        text: t("runtimes.rateLimits.verdictAhead", {
          pct: view.aheadOfPace,
          duration: duration(view.runsOutInMinutes),
        }),
        tone: view.tone === "critical" ? "critical" : "warning",
      };
    }
    if (view.used !== undefined && view.elapsedPercent !== undefined) {
      return {
        text: t("runtimes.rateLimits.verdictOnPace"),
        tone: "normal",
      };
    }
    return null;
  };

  return {
    t,
    windowLabel,
    reset,
    usage,
    usageShort,
    verdict,
    creditBalance,
  };
}

function planLabel(plan: string): string {
  const words = plan.replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

export function RateLimitMeterBar({
  view,
  muted = false,
  compact = false,
}: {
  view: RateLimitWindowView;
  muted?: boolean;
  compact?: boolean;
}) {
  const remaining = view.hasReset
    ? 100
    : view.limited
      ? 0
      : Math.min(Math.max(view.remaining ?? 0, 0), 100);
  const showPace =
    view.remainingTimePercent !== undefined &&
    !view.limited &&
    !view.hasReset &&
    !muted;

  return (
    <View
      className={cn(
        "relative w-full rounded-full bg-foreground/10",
        compact ? "h-1.5" : "h-2",
      )}
    >
      <View
        className={cn(
          "absolute inset-y-0 left-0 rounded-full",
          view.hasReset
            ? "bg-muted-foreground/25"
            : muted
              ? "bg-muted-foreground/35"
              : FILL_TONE[view.tone],
        )}
        style={{ width: `${remaining}%` }}
      />
      {showPace ? (
        <View
          className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded-full bg-foreground/50"
          style={{
            left: `${Math.min(Math.max(view.remainingTimePercent!, 0), 100)}%`,
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Detail-page card showing all model pools, pace ticks, reset countdowns, and
 * active credits balance.
 */
export function RuntimeRateLimitSection({ runtime }: { runtime: AgentRuntime }) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const supported = runtimeReportsRateLimits(runtime.provider);
  const { data, isLoading } = useQuery(
    runtimeRateLimitsOptions(wsId, runtime.id, { enabled: supported }),
  );
  const text = useRateLimitText();
  const timeAgo = useTimeAgo();
  const palette = useThemePalette();
  const now = useMinuteTick();

  const rateLimits = data?.rate_limits ?? null;
  const views = useMemo(
    () =>
      rateLimits
        ? orderRateLimitWindowViews(
            rateLimits.windows.map((w) =>
              describeRateLimitWindow(w, rateLimits.observed_at, now),
            ),
          )
        : [],
    [rateLimits, now],
  );
  const credits = rateLimits?.credits;
  const showCredits = hasActiveRateLimitCredits(credits);

  if (!supported && !rateLimits) return null;

  return (
    <View className="mt-4 rounded-lg border border-border overflow-hidden">
      <View className="flex-row items-center justify-between border-b border-border px-3 py-2">
        <Text className="text-caption font-semibold text-foreground">
          {text.t("runtimes.rateLimits.title")}
        </Text>
        {rateLimits?.observed_at ? (
          <Text className="text-micro text-muted-foreground tabular-nums">
            {text.t("runtimes.rateLimits.updated", {
              ago: timeAgo(rateLimits.observed_at),
            })}
          </Text>
        ) : null}
      </View>

      {isLoading ? (
        <View className="py-5 items-center justify-center">
          <ActivityIndicator size="small" />
        </View>
      ) : !rateLimits || (views.length === 0 && !showCredits) ? (
        <View className="items-center px-4 py-5 gap-1.5">
          <Ionicons
            name="speedometer-outline"
            size={20}
            color={palette.mutedForeground}
          />
          <Text className="text-caption font-medium text-foreground text-center">
            {text.t("runtimes.rateLimits.emptyTitle")}
          </Text>
          <Text className="text-micro text-muted-foreground text-center">
            {text.t("runtimes.rateLimits.emptyHint")}
          </Text>
        </View>
      ) : (
        <View className="divide-y divide-border">
          {planLabel(rateLimits.plan_type) ? (
            <View className="flex-row items-center gap-2 px-3 py-2 bg-secondary/30">
              <View className="rounded bg-muted px-1.5 py-0.5">
                <Text className="text-micro font-medium text-foreground">
                  {planLabel(rateLimits.plan_type)}
                </Text>
              </View>
              <Text
                className="flex-1 text-micro text-muted-foreground"
                numberOfLines={1}
              >
                {text.t("runtimes.rateLimits.caption")}
              </Text>
            </View>
          ) : null}

          {views.map((view, idx) => {
            const label = text.windowLabel(view.window);
            const usage = text.usage(view);
            const reset = text.reset(view);
            const verdict = text.verdict(view);
            return (
              <View
                key={`${view.window.kind}-${view.window.label ?? idx}`}
                className="px-3 py-2.5 gap-1.5"
              >
                <View className="flex-row items-baseline justify-between gap-2">
                  <Text
                    className="flex-1 text-caption font-medium text-foreground"
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                  <Text
                    className={cn(
                      "text-caption font-semibold tabular-nums",
                      TEXT_TONE[view.tone],
                    )}
                  >
                    {usage ?? "—"}
                  </Text>
                </View>

                <RateLimitMeterBar view={view} />

                <View className="flex-row items-center justify-between gap-2">
                  {verdict ? (
                    <Text
                      className={cn(
                        "flex-1 text-micro",
                        verdict.tone === "normal"
                          ? "text-muted-foreground"
                          : TEXT_TONE[verdict.tone],
                      )}
                      numberOfLines={1}
                    >
                      {verdict.text}
                    </Text>
                  ) : (
                    <View className="flex-1" />
                  )}
                  {reset ? (
                    <Text className="text-micro text-muted-foreground tabular-nums">
                      {reset}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })}

          {showCredits && credits ? (
            <View className="flex-row items-center justify-between px-3 py-2.5">
              <Text className="text-caption font-medium text-foreground">
                {text.t("runtimes.rateLimits.credits")}
              </Text>
              <Text className="text-caption font-semibold text-foreground tabular-nums">
                {credits.unlimited
                  ? text.t("runtimes.rateLimits.creditsUnlimited")
                  : text.t("runtimes.rateLimits.creditsBalance", {
                      balance: text.creditBalance(credits.balance),
                    })}
              </Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

/**
 * Compact per-row quota summary for `more/runtimes.tsx` — up to two stacked
 * mini bars plus tightest remaining % (or calm "Partial limit" when one pool
 * is capped while another remains healthy).
 */
export function RuntimeRateLimitCompactBar({
  rateLimits,
}: {
  rateLimits: RuntimeRateLimits | null | undefined;
}) {
  const text = useRateLimitText();
  const now = useMinuteTick();

  const summary = useMemo(() => {
    if (!rateLimits) return undefined;
    const views = orderRateLimitWindowViews(
      rateLimits.windows.map((w) =>
        describeRateLimitWindow(w, rateLimits.observed_at, now),
      ),
    );
    return summarizeRateLimitViews(views);
  }, [rateLimits, now]);

  if (!summary) return null;

  const { tightest } = summary;
  const share = tightest.limited ? 0 : tightest.remaining;
  const label =
    summary.kind === "partial_limit"
      ? text.t("runtimes.rateLimits.partialLimit")
      : tightest.hasReset
        ? text.t("runtimes.rateLimits.resetShort")
        : share !== undefined
          ? `${Math.round(share)}%`
          : null;

  if (!label) return null;

  return (
    <View className="flex-row items-center gap-1.5 shrink-0">
      <View className="w-9 gap-0.5">
        {summary.barViews.map((view, idx) => {
          const rem = view.hasReset
            ? 100
            : view.limited
              ? 0
              : Math.min(Math.max(view.remaining ?? 0, 0), 100);
          return (
            <View
              key={`${view.window.kind}-${view.window.label ?? idx}`}
              className={cn(
                "w-full overflow-hidden rounded-full bg-foreground/10",
                idx === 0 ? "h-1" : "h-0.5",
              )}
            >
              <View
                className={cn(
                  "h-full rounded-full",
                  view.hasReset ? "bg-muted-foreground/25" : FILL_TONE[view.tone],
                )}
                style={{ width: `${rem}%` }}
              />
            </View>
          );
        })}
      </View>
      <Text
        className={cn(
          "text-micro font-medium tabular-nums",
          summary.tone === "normal"
            ? "text-muted-foreground"
            : TEXT_TONE[summary.tone],
        )}
      >
        {label}
      </Text>
    </View>
  );
}
