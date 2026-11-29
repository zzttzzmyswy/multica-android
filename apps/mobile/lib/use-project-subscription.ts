/**
 * Subscribe / unsubscribe flow for the project detail screen (iteration 303).
 *
 * Split out of the screen for the same reason `use-project-archive.tsx` is:
 * the confirmation, the failure sentence and the "what state am I even in"
 * question are rules, and the screen is just where the menu entry shows them.
 *
 * ## What this hook refuses to do
 *
 * It will not offer an action it cannot name the target state of. If the
 * subscription read has not answered, `toggle` is a no-op and the menu entry
 * never renders at all (`projectSubscriptionActionKey` returns `null`) — so
 * reaching `toggle` with an unknown state means a caller ignored the menu rule,
 * and `desiredProjectSubscription` throws rather than guessing. Guessing here
 * writes a state the user may already be in while telling them the opposite
 * happened.
 *
 * ## Why there is no confirmation dialog on the way IN
 *
 * Subscribing is additive and reversible, and its whole cost is more
 * notifications. Web subscribes on the tap with no dialog; asking would make
 * the common direction feel dangerous and train people to dismiss the one that
 * matters. Unsubscribing is silent too — it removes notifications, and the
 * member can re-subscribe from the same menu entry, which has by then flipped
 * to 「订阅全部任务」.
 *
 * ## Failure carries the server's own words
 *
 * `toast_subscription_failed` (「更新订阅失败」) is web's fallback for a toast
 * with no detail. A phone alert has room for a second line, and the server's
 * message distinguishes the failures the user can act on — an agent credential
 * (403), a project they can no longer see (404) — from a flaky network. So the
 * fixed line is the TITLE and the server's message is the body, falling back to
 * the generic sentence only when the server said nothing.
 */
import { useCallback } from "react";
import { Alert } from "react-native";
import { useQuery } from "@tanstack/react-query";
import type { Project } from "@multica/core/types";
import { projectSubscriptionOptions } from "@/data/queries/projects";
import { useSetProjectSubscription } from "@/data/mutations/projects";
import { useWorkspaceStore } from "@/data/workspace-store";
import {
  desiredProjectSubscription,
  projectSubscriptionState,
  type ProjectSubscriptionState,
} from "@/lib/project-subscription-known";
import { useTranslation } from "@/lib/i18n/react";

export interface ProjectSubscriptionFlow {
  /** Tri-state — see `lib/project-subscription-known.ts`. Never a bare boolean. */
  state: ProjectSubscriptionState;
  /** True while a write is in flight; the menu entry is disabled meanwhile. */
  pending: boolean;
  /** Flip the subscription to its opposite. No-ops when the state is unknown. */
  toggle: () => void;
}

export function useProjectSubscriptionFlow(
  project: Pick<Project, "id"> | null | undefined,
): ProjectSubscriptionFlow {
  const { t } = useTranslation();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const query = useQuery(
    projectSubscriptionOptions(wsId, project?.id ?? "", {
      enabled: !!project,
    }),
  );
  const setSubscription = useSetProjectSubscription();

  const state = projectSubscriptionState({
    isSuccess: query.isSuccess,
    isError: query.isError,
    isPending: query.isPending,
    data: query.data,
  });

  const toggle = useCallback(() => {
    if (!project || !state.known) return;
    // The sheet stays open while the write is in flight (the action sheet's
    // handler runs after it dismisses), so a second tap can arrive before
    // `isPending` flushes — React Query marks pending in a microtask. The
    // target state is derived from the same read either way, so a duplicate
    // would not flip twice; refuse it instead of stacking two alerts.
    if (setSubscription.isPending) return;
    const subscribed = desiredProjectSubscription(state);
    setSubscription.mutate(
      { projectId: project.id, subscribed },
      {
        // Only the positive direction gets a confirmation: "已订阅" is news, and
        // it is the sentence that explains what the member will now receive.
        // A silent unsubscribe is self-evident — the entry flips back to
        // 「订阅全部任务」 in the same frame — and web is silent there too.
        onSuccess: (res) => {
          if (res.subscribed) {
            Alert.alert(t("project.subscriptionToastSubscribed"));
          }
        },
        onError: (err) => {
          const detail =
            err instanceof Error && err.message.trim()
              ? err.message
              : t("project.subscriptionToastFailed");
          Alert.alert(t("project.subscriptionToastFailed"), detail);
        },
      },
    );
  }, [project, setSubscription, state, t]);
  return { state, pending: setSubscription.isPending, toggle };
}
