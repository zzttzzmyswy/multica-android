/**
 * Share-link landing page — `multica://join/<code>`, or web's
 * `https://<host>/join?code=<code>` opened on a phone (iteration 305).
 *
 * Web has this page (`apps/web/app/join/page.tsx`); the phone had no route for
 * it at all, so a share link a recipient received was simply dead there. The
 * two behaviours that make it non-trivial:
 *
 *   1. **The preview loads before login.** `GET /api/share-links/{code}` is
 *      public precisely so a visitor on a fresh install can see "you're
 *      invited to X by Y" before being asked to sign in. If the page gated the
 *      preview behind auth, the user would be looking at a sign-in wall with no
 *      idea what they were signing in for.
 *   2. **409 "already a member" is not a failure.** The server answers that for
 *      a double tap on a slow network. Web navigates straight into the
 *      workspace; so does this page (`classifyShareLinkJoinError`).
 *
 * Lives at the ROOT (`app/join/`), not inside `(app)`, and that placement is
 * load-bearing. `(app)/_layout.tsx` redirects anyone without a session to
 * `/login`, which would replace this page before the preview request ever
 * fired — leaving a recipient staring at a sign-in wall with no idea what they
 * were invited to. Web's equivalent (`/join`) is likewise outside its
 * authenticated tree. The page therefore renders the preview with no session,
 * and only the JOIN action needs one: tapping it signed-out routes to
 * `/login` carrying this URL as `next`, so the visitor lands back here after
 * signing in and the join completes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import {
  classifyShareLinkJoinError,
  shareLinkRoleOption,
} from "@multica/core/workspace/share-links";
import type { ShareLinkInfo } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useWorkspaceStore } from "@/data/workspace-store";
import { loadApiBaseUrl } from "@/data/server-config";
import { useTranslation } from "@/lib/i18n/react";
import { resolveJoinNavigation } from "@/lib/share-link-join-nav";

type JoinState =
  | { kind: "idle" }
  | { kind: "joining" }
  | { kind: "joined"; slug: string }
  | { kind: "already_member" }
  | { kind: "member_limit" }
  | { kind: "seats_full" }
  | { kind: "seats_unavailable" }
  | { kind: "failed"; message: string };

export default function ShareLinkJoinScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  // Two route shapes reach this screen, and both are real:
  //
  //   - `multica://join/<code>`   → expo-router's `[code]` path segment
  //   - `multica://join?code=<code>` and web's `/join?code=<code>`
  //                               → a query parameter
  //
  // Both land on the same param key, but the array case is real for a repeated
  // query param, so it is normalized rather than assumed scalar.
  const code = (Array.isArray(params.code) ? params.code[0] : params.code ?? "").trim();

  const { t } = useTranslation();
  const qc = useQueryClient();
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.isLoading);

  const [info, setInfo] = useState<ShareLinkInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(!!code);
  // `null` = the preview loaded (or is still loading). A string is the
  // "cannot open this invitation" sentence.
  const [infoError, setInfoError] = useState<string | null>(null);
  const [state, setState] = useState<JoinState>({ kind: "idle" });
  // Guards against a second tap while the first join is in flight — the same
  // double tap the server answers 409 for, avoided one layer earlier.
  const busyRef = useRef(false);

  useEffect(() => {
    if (!code) {
      setInfoLoading(false);
      setInfoError(t("invite.shareLinkCodeMissing"));
      return;
    }
    let cancelled = false;
    setInfoLoading(true);
    setInfoError(null);

    // Wait for the persisted server override before fetching.
    //
    // `_layout.tsx` restores it in an effect, and React runs CHILD effects
    // before the parent's — so a fetch fired from this screen's own effect
    // goes out against the BUILD-TIME default host, not the server the user
    // configured. Measured on device: the preview 404'd against api.multica.ai
    // for a code that returns 200 from the user's own server. `loadApiBaseUrl`
    // is idempotent and caches, so awaiting it here costs one SecureStore read
    // on the deep-link path and nothing on any later one.
    void (async () => {
      try {
        await loadApiBaseUrl();
      } catch {
        // A SecureStore failure means "no override", which is the same state
        // as a fresh install — proceed against the build default rather than
        // leaving the visitor on a spinner.
      }
      if (cancelled) return;
      try {
        // No auth required, and none sent beyond whatever the session already
        // holds: this endpoint is public and identifies the workspace by code
        // alone.
        const data = await api.getShareLinkInfo(code);
        if (cancelled) return;
        // An empty name is the schema-drift fallback, not a workspace called
        // "". Rendering it would invite the user into nowhere.
        if (!data.workspace_name && !data.workspace_slug) {
          setInfoError(t("invite.shareLinkInvalid"));
          return;
        }
        setInfo(data);
      } catch {
        if (!cancelled) setInfoError(t("invite.shareLinkInvalid"));
      } finally {
        if (!cancelled) setInfoLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // One preview load per code. `t` is intentionally out of the deps: a
    // language switch must not refetch, and the sentence is re-rendered from
    // `t` below anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  /**
   * Navigate into the workspace this link points at.
   *
   * The workspace list is refetched FIRST and the store pointed at the joined
   * workspace before navigating. Skipping either would land on
   * `[workspace]/_layout`'s membership check with a list that does not yet
   * contain the new workspace — the user would see "no access" and get bounced
   * back to the picker, having in fact joined successfully.
   */
  const enterWorkspace = useCallback(
    async (slug: string) => {
      try {
        const list = await qc.fetchQuery({
          ...workspaceListOptions(),
          staleTime: 0,
        });
        const joined = slug ? list.find((w) => w.slug === slug) : undefined;
        if (joined) {
          await setCurrentWorkspace(joined.id, joined.slug);
          router.replace(`/${joined.slug}/inbox`);
          return;
        }
      } catch {
        // Fall through: the join itself succeeded, so a list refetch failure
        // must not be reported as "join failed".
      }
      router.replace("/select-workspace");
    },
    [qc, setCurrentWorkspace],
  );

  const onJoin = useCallback(async () => {
    if (!code || busyRef.current) return;
    // Signed out: send them to sign in and come back here. The preview is
    // already on screen, so they know what they are signing in for — which is
    // the whole reason this page sits outside the auth gate.
    if (!user) {
      router.push({
        pathname: "/login",
        params: { next: `join?code=${encodeURIComponent(code)}` },
      });
      return;
    }
    busyRef.current = true;
    setState({ kind: "joining" });

    // The navigation decision is a pure function (`lib/share-link-join-nav.ts`)
    // so both rules it encodes — refresh the list before navigating, and treat
    // 409 already-a-member as an entry — are pinned by tests rather than by
    // reading this callback.
    const previewSlug = info?.workspace_slug ?? "";
    const settle = (outcome: Parameters<typeof resolveJoinNavigation>[0]["outcome"]) => {
      const nav = resolveJoinNavigation({ outcome, previewSlug });
      if (nav.kind === "enter") {
        setState({ kind: "joined", slug: nav.slug });
        // Give the confirmation a beat to be seen, then move. Web does the
        // same (`setTimeout(..., 1200)`); the phone's toast-less flow needs it
        // more, because there is no browser chrome change to signal success.
        setTimeout(() => {
          void enterWorkspace(nav.slug);
        }, 1200);
        return;
      }
      if (nav.kind === "picker") {
        // Joined, but there is no slug to open: land on the picker, which now
        // lists the workspace, instead of building a dead `//inbox` route.
        setState({ kind: "joined", slug: "" });
        void enterWorkspace("");
        return;
      }
      setState(nav.state as JoinState);
    };

    try {
      const result = await api.joinByShareLink(code);
      settle({ kind: "ok", workspaceSlug: result.workspace_slug });
    } catch (err) {
      const outcome = classifyShareLinkJoinError(err);
      // A generic refusal with no server sentence still needs one on screen.
      settle(
        outcome.kind === "failed"
          ? { ...outcome, message: outcome.message || t("invite.shareLinkJoinFailed") }
          : outcome,
      );
    } finally {
      busyRef.current = false;
    }
  }, [code, enterWorkspace, info, t, user]);

  const goHome = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/select-workspace");
  }, []);

  const workspaceName = info?.workspace_name ?? "";
  const inviter = info?.creator_name?.trim() ?? "";
  const knownRole = shareLinkRoleOption(info?.role);
  const roleLabel = knownRole
    ? knownRole === "admin"
      ? t("invite.shareLinkRoleAdmin")
      : t("invite.shareLinkRoleMember")
    : // An unknown role is printed as the server sent it: calling a guest link
      // "member" would misstate what the user is agreeing to.
      (info?.role ?? "");

  const joining = state.kind === "joining";
  const card = useMemo(() => {
    if (state.kind === "joined") {
      return (
        <>
          <Ionicons name="checkmark-circle" size={40} className="text-primary" />
          <Text className="text-title font-semibold text-foreground text-center">
            {t("invite.shareLinkJoinedTitle")}
          </Text>
          <Text className="text-body text-muted-foreground text-center">
            {t("invite.shareLinkJoinedRedirecting")}
          </Text>
        </>
      );
    }
    // A full workspace is recoverable without a new link: a seat can free up
    // (an invitation revoked, a member removed), so the join stays one tap
    // away instead of sending the visitor home.
    if (state.kind === "member_limit") {
      return (
        <>
          <Ionicons name="people-outline" size={40} className="text-muted-foreground" />
          <Text className="text-title font-semibold text-foreground text-center">
            {t("invite.shareLinkFullTitle", { workspace: workspaceName })}
          </Text>
          <Text className="text-body text-muted-foreground text-center">
            {t("invite.shareLinkFullDescription")}
          </Text>
          <Button variant="outline" onPress={onJoin} disabled={joining}>
            <Text>{t("invite.shareLinkRetry")}</Text>
          </Button>
        </>
      );
    }
    if (state.kind === "seats_full") {
      return (
        <>
          <Ionicons name="alert-circle-outline" size={40} className="text-destructive" />
          <Text className="text-body text-muted-foreground text-center">
            {t("invite.shareLinkSeatsFull")}
          </Text>
          <Button variant="outline" onPress={goHome}>
            <Text>{t("invite.shareLinkGoHome")}</Text>
          </Button>
        </>
      );
    }
    if (state.kind === "seats_unavailable") {
      return (
        <>
          <Ionicons name="time-outline" size={40} className="text-muted-foreground" />
          <Text className="text-body text-muted-foreground text-center">
            {t("invite.shareLinkSeatsUnavailable")}
          </Text>
          <Button variant="outline" onPress={onJoin} disabled={joining}>
            <Text>{t("invite.shareLinkRetry")}</Text>
          </Button>
        </>
      );
    }

    return (
      <>
        <View className="h-14 w-14 items-center justify-center rounded-full bg-primary/10">
          <Ionicons name="people" size={26} className="text-primary" />
        </View>
        <View className="items-center gap-1">
          <Text className="text-title-lg font-semibold text-foreground text-center">
            {t("invite.shareLinkTitle", { workspace: workspaceName })}
          </Text>
          {inviter ? (
            <Text className="text-body text-muted-foreground text-center">
              {t("invite.shareLinkInvitedBy", { name: inviter })}
            </Text>
          ) : null}
        </View>
        {roleLabel ? (
          <View className="flex-row items-center gap-2">
            <Text className="text-body text-muted-foreground">
              {t("invite.shareLinkJoinAs")}
            </Text>
            <View className="rounded-full border border-border px-2 py-0.5">
              <Text className="text-micro font-medium text-foreground">{roleLabel}</Text>
            </View>
          </View>
        ) : null}
        {state.kind === "failed" ? (
          <Text className="text-body text-destructive text-center">
            {state.message}
          </Text>
        ) : null}
        {!user && !authLoading ? (
          <Text className="text-body text-muted-foreground text-center">
            {t("invite.shareLinkLoginRequired")}
          </Text>
        ) : null}
        <Button onPress={onJoin} disabled={joining || authLoading}>
          <Text>
            {joining
              ? t("invite.shareLinkJoining")
              : user
                ? t("invite.shareLinkJoin")
                : t("invite.shareLinkLoginToJoin")}
          </Text>
        </Button>
      </>
    );
  }, [
    state,
    workspaceName,
    inviter,
    roleLabel,
    joining,
    onJoin,
    goHome,
    t,
    user,
    authLoading,
  ]);

  return (
    <SafeAreaView className="flex-1 bg-background">
      <View className="flex-row items-center px-2 py-1">
        <Pressable
          onPress={goHome}
          className="h-9 w-9 items-center justify-center rounded-full active:bg-secondary"
          accessibilityRole="button"
          accessibilityLabel={t("invite.back")}
        >
          <Ionicons name="arrow-back" size={20} className="text-foreground" />
        </Pressable>
      </View>

      <ScrollView contentContainerClassName="flex-grow justify-center px-6 py-10">
        <Card className="w-full items-center gap-4 py-10">
          {infoLoading ? (
            <View className="items-center gap-4 py-4">
              <ActivityIndicator />
              <Text className="text-body text-muted-foreground">
                {t("invite.shareLinkLoading")}
              </Text>
            </View>
          ) : infoError || !info ? (
            <>
              <Ionicons name="close-circle-outline" size={40} className="text-destructive" />
              <Text className="text-title font-semibold text-foreground text-center">
                {t("invite.shareLinkErrorTitle")}
              </Text>
              <Text className="text-body text-muted-foreground text-center">
                {infoError ?? t("invite.shareLinkInvalid")}
              </Text>
              <Button variant="outline" onPress={goHome}>
                <Text>{t("invite.shareLinkGoHome")}</Text>
              </Button>
            </>
          ) : (
            card
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
