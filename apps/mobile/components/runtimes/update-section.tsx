/**
 * Version & daemon-update section for a local runtime's detail page
 * (iteration-83, upgraded iter333) — port of web
 * `packages/views/runtimes/components/update-section.tsx` for the phone.
 *
 * Shows the current CLI version, Desktop-managed marker, an update-available
 * offer with an Update action, active-update recovery on mount
 * (`GET /api/runtimes/:id/update`), queued/scheduled busy-daemon updates,
 * cancellation (`POST /api/runtimes/:id/update/:updateId/cancel`), and
 * polling (10s while scheduled, 2s while pending/running) until settled.
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { RuntimeUpdate, RuntimeUpdateStatus } from "@multica/core/types";
import { api } from "@/data/api";
import { ApiError } from "@/data/api-error";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import {
  fetchGithubLatestVersion,
  isNewer,
  parseReleaseVersion,
} from "@/lib/cli-version";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

const POLL_ACTIVE_MS = 2_000;
const POLL_SCHEDULED_MS = 10_000;
const CLEAR_STATUS_MS = 5_000;

type ShownStatus =
  | "pending"
  | "scheduled"
  | "running"
  | "completed"
  | "failed"
  | "timeout";

const STATUS_TONE: Record<ShownStatus, string> = {
  pending: "text-muted-foreground",
  scheduled: "text-muted-foreground",
  running: "text-info",
  completed: "text-success",
  failed: "text-destructive",
  timeout: "text-warning",
};

const UNFINISHED: ReadonlySet<RuntimeUpdateStatus> = new Set([
  "pending",
  "scheduled",
  "running",
]);

type UpdateNote =
  | "expired"
  | "busy"
  | "another_update"
  | "cancel_failed"
  | "cancel_conflict"
  | "initiate_failed";

function neutralFailure(update: RuntimeUpdate): UpdateNote | null {
  if (update.status === "expired") return "expired";
  if (update.status !== "failed") return null;
  const error = update.error ?? "";
  if (error.includes("agent work is starting or still active")) return "busy";
  if (
    error.includes("already queued or in progress") ||
    error.includes("already in progress")
  ) {
    return "another_update";
  }
  return null;
}

function sameReleaseVersion(a: string, b: string): boolean {
  const pa = parseReleaseVersion(a);
  const pb = parseReleaseVersion(b);
  return !!pa && !!pb && pa.every((part, i) => part === pb[i]);
}

const NOTE_KEY: Record<UpdateNote, string> = {
  expired: "runtimes.update.expired_note",
  busy: "runtimes.update.busy_note",
  another_update: "runtimes.update.another_update_note",
  cancel_failed: "runtimes.update.cancel_failed",
  cancel_conflict: "runtimes.update.cancel_conflict",
  initiate_failed: "runtimes.update.initiate_failed",
};

interface UpdateSectionProps {
  /** Null for a read-only viewer who cannot use a runtime as the command channel. */
  runtimeId: string | null;
  currentVersion: string | null;
  isOnline: boolean;
  /**
   * Non-null when the daemon process was spawned by a managed launcher
   * (e.g. "desktop" for the Electron app).
   */
  launchedBy?: string | null;
}

export function UpdateSection({
  runtimeId,
  currentVersion,
  isOnline,
  launchedBy,
}: UpdateSectionProps) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const isManaged = launchedBy === "desktop";
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [update, setUpdate] = useState<RuntimeUpdate | null>(null);
  const [note, setNote] = useState<UpdateNote | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Fetch GitHub release latest on mount — silent degrade to null (unknown).
  useEffect(() => {
    let active = true;
    void fetchGithubLatestVersion().then((v) => {
      if (active) setLatestVersion(v);
    });
    return () => {
      active = false;
    };
  }, []);

  // Recover any unfinished update for this machine on mount / runtime switch.
  useEffect(() => {
    setUpdate(null);
    setNote(null);
    if (!runtimeId) return;
    let stale = false;
    void api
      .getActiveUpdate(runtimeId)
      .then((active) => {
        if (!stale) setUpdate((prev) => active ?? prev);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [runtimeId]);

  const updateId = update?.id ?? null;
  const polling = !!update && UNFINISHED.has(update.status);
  const queued = update?.status === "scheduled";

  useEffect(() => {
    if (!runtimeId || !updateId || !polling) return;
    const timer = setInterval(
      async () => {
        try {
          const next = await api.getUpdateResult(runtimeId, updateId);
          setUpdate((prev) => (prev?.id === next.id ? next : prev));
        } catch {
          // ignore transient poll errors until settled
        }
      },
      queued ? POLL_SCHEDULED_MS : POLL_ACTIVE_MS,
    );
    return () => clearInterval(timer);
  }, [runtimeId, updateId, polling, queued]);

  // The daemon restarts right after installing, often before its report
  // lands; the runtime reporting the exact target version is proof enough.
  useEffect(() => {
    if (update?.status !== "running" || !currentVersion) return;
    if (sameReleaseVersion(update.target_version, currentVersion)) {
      setUpdate({
        ...update,
        status: "completed",
        output: t("runtimes.update.completed", {
          version: update.target_version,
        }),
      });
    }
  }, [currentVersion, update, t]);

  // Let the re-fetched runtime show the new version after a short pause.
  useEffect(() => {
    if (update?.status !== "completed") return;
    const timer = setTimeout(() => setUpdate(null), CLEAR_STATUS_MS);
    return () => clearTimeout(timer);
  }, [update?.status]);

  const handleUpdate = async () => {
    if (!latestVersion || !runtimeId) return;
    setSubmitting(true);
    setNote(null);
    try {
      setUpdate(await api.initiateUpdate(runtimeId, latestVersion));
    } catch (err) {
      const active =
        err instanceof ApiError && err.status === 409
          ? await api.getActiveUpdate(runtimeId).catch(() => null)
          : null;
      setUpdate(active);
      if (!active) setNote("initiate_failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!runtimeId || !update || !update.id) return;
    setCancelling(true);
    setNote(null);
    try {
      const cancelled = await api.cancelUpdate(runtimeId, update.id);
      setUpdate(cancelled.status === "cancelled" ? null : cancelled);
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409;
      const latest = await api
        .getUpdateResult(runtimeId, update.id)
        .catch(() => null);
      if (latest) setUpdate(latest.status === "cancelled" ? null : latest);
      if (!conflict) setNote("cancel_failed");
      else if (latest?.status === "running") setNote("cancel_conflict");
    } finally {
      setCancelling(false);
    }
  };

  const hasUpdate =
    currentVersion && latestVersion && isNewer(latestVersion, currentVersion);
  const isLocalBuild =
    !!currentVersion && parseReleaseVersion(currentVersion) === null;

  const neutral = update ? neutralFailure(update) : null;
  const status: ShownStatus | null =
    update && !neutral && update.status in STATUS_TONE
      ? (update.status as ShownStatus)
      : null;
  const shownNote = note ?? neutral;
  const isActive = status === "pending" || status === "running";
  const showCancel =
    !!runtimeId &&
    !!update?.id &&
    ((update.cancellable && UNFINISHED.has(update.status)) ||
      update.status === "timeout");

  return (
    <View className="gap-1.5">
      <View className="flex-row items-center gap-2 flex-wrap">
        <Text className="text-caption text-muted-foreground">
          {t("runtimes.update.cli_version_label")}
        </Text>
        <Text className="text-caption font-mono text-foreground">
          {currentVersion ?? t("runtimes.update.version_unknown")}
        </Text>

        {isManaged ? (
          <Badge
            tone="text-muted-foreground"
            accessibilityLabel={t("runtimes.update.managed_by_desktop_title")}
          >
            {t("runtimes.update.managed_by_desktop")}
          </Badge>
        ) : (
          <>
            {isLocalBuild && !status && (
              <Badge
                tone="text-muted-foreground"
                accessibilityLabel={t("runtimes.update.local_build_title")}
              >
                {t("runtimes.update.local_build")}
              </Badge>
            )}

            {!isLocalBuild &&
              !hasUpdate &&
              currentVersion &&
              latestVersion &&
              !status && (
                <Badge tone="text-success">
                  <Ionicons
                    name="checkmark-circle"
                    size={12}
                    color={theme.success}
                  />
                  {t("runtimes.update.latest")}
                </Badge>
              )}

            {hasUpdate && !status && (
              <>
                <Text className="text-caption text-muted-foreground">→</Text>
                <Text className="text-caption font-mono text-info">
                  {latestVersion ?? ""}
                </Text>
                <Text className="text-caption text-muted-foreground">
                  {t("runtimes.update.available")}
                </Text>
              </>
            )}

            {hasUpdate && !runtimeId && (
              <Badge
                tone="text-muted-foreground"
                accessibilityLabel={t("runtimes.update.read_only_title")}
              >
                <Ionicons
                  name="lock-closed"
                  size={12}
                  color={theme.mutedForeground}
                />
                {t("runtimes.update.read_only")}
              </Badge>
            )}

            {hasUpdate && runtimeId && isOnline && !status && (
              <Button
                variant="outline"
                size="sm"
                onPress={() => void handleUpdate()}
                disabled={submitting}
              >
                <Ionicons
                  name="arrow-up-circle-outline"
                  size={14}
                  color={theme.foreground}
                />
                <Text>{t("runtimes.update.action")}</Text>
              </Button>
            )}
          </>
        )}

        {status ? (
          <View className="flex-row items-center gap-1.5">
            {isActive ? (
              <ActivityIndicator size={12} color={theme.mutedForeground} />
            ) : (
              <Ionicons
                name={
                  status === "completed"
                    ? "checkmark-circle"
                    : status === "scheduled"
                      ? "time-outline"
                      : "close-circle"
                }
                size={12}
                color={
                  status === "completed"
                    ? theme.success
                    : status === "scheduled"
                      ? theme.mutedForeground
                      : status === "timeout"
                        ? theme.warning
                        : theme.destructive
                }
              />
            )}
            <Text className={cn("text-caption", STATUS_TONE[status])}>
              {t(`runtimes.update.status.${status}`)}
              {status === "scheduled" && update?.target_version
                ? ` → ${update.target_version}`
                : ""}
            </Text>
          </View>
        ) : null}

        {showCancel ? (
          <Button
            variant="ghost"
            size="sm"
            onPress={() => void handleCancel()}
            disabled={cancelling}
          >
            <Text className="text-caption text-destructive">
              {t("runtimes.update.cancel")}
            </Text>
          </Button>
        ) : null}
      </View>

      {status === "scheduled" ? (
        <Text className="text-caption text-muted-foreground">
          {update?.active_tasks
            ? `${t("runtimes.update.scheduled_tasks", {
                running: update.active_tasks,
              })} · `
            : ""}
          {t("runtimes.update.note_no_interrupt")}
        </Text>
      ) : null}

      {status === "completed" && update?.output ? (
        <View className="rounded-lg border border-success/30 bg-success/10 px-3 py-2">
          <Text className="text-caption text-success">{update.output}</Text>
        </View>
      ) : null}

      {(status === "failed" || status === "timeout") ? (
        <View className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 gap-1">
          <Text className="text-caption text-destructive">
            {update?.error || t("runtimes.update.unknown_error")}
          </Text>
          {status === "failed" ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onPress={() => void handleUpdate()}
            >
              <Text className="text-caption">{t("runtimes.update.retry")}</Text>
            </Button>
          ) : null}
        </View>
      ) : null}

      {shownNote ? (
        <Text
          className={cn(
            "text-caption",
            shownNote === "initiate_failed"
              ? "text-destructive"
              : "text-muted-foreground",
          )}
        >
          {t(NOTE_KEY[shownNote])}
        </Text>
      ) : null}
    </View>
  );
}

function Badge({
  children,
  tone,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  tone: string;
  accessibilityLabel?: string;
}) {
  return (
    <View
      className="px-1.5 py-px rounded-full bg-secondary flex-row items-center gap-1"
      accessibilityLabel={accessibilityLabel}
    >
      <Text className={cn("text-micro font-medium", tone)}>{children}</Text>
    </View>
  );
}
