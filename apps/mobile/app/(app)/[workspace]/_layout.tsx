import { useEffect } from "react";
import type { ComponentProps } from "react";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useWorkspaceStore } from "@/data/workspace-store";
import { resolveWorkspaceGate } from "@/lib/workspace-gate";
import { RealtimeProvider } from "@/data/realtime/realtime-provider";
import { UpdateProvider } from "@/components/update/update-provider";
import { useInboxRealtime } from "@/data/realtime/use-inbox-realtime";
import { useIssuesRealtime } from "@/data/realtime/use-issues-realtime";
import { useMyIssuesRealtime } from "@/data/realtime/use-my-issues-realtime";
import { useChatSessionsRealtime } from "@/data/realtime/use-chat-sessions-realtime";
import { useProjectsRealtime } from "@/data/realtime/use-projects-realtime";
import { usePinsRealtime } from "@/data/realtime/use-pins-realtime";
import { useDocsRealtime } from "@/data/realtime/use-docs-realtime";
import { usePresenceRealtime } from "@/data/realtime/use-presence-realtime";
import { useConnectedAppsRealtime } from "@/data/realtime/use-connected-apps-realtime";
import { useWorkspaceRealtime } from "@/data/realtime/use-workspace-realtime";
import { useMobileNotifications } from "@/data/realtime/use-mobile-notifications";
import { useWorkspacePresencePrefetch } from "@/lib/use-workspace-presence-prefetch";
import { ModalCloseButton } from "@/components/ui/modal-close-button";
import { HeaderSearchButton } from "@/components/ui/header-search-button";
import { ActorProfileSheet } from "@/components/actor/actor-profile-sheet";
import { ActorDisplayProvider } from "@/data/actor-display-context";
import { useNewIssueDraftWorkspace } from "@/data/stores/new-issue-draft-store";
import { useNewProjectDraftResetOnWorkspaceChange } from "@/data/stores/new-project-draft-store";
import { useChatSessionPickerResetOnWorkspaceChange } from "@/data/stores/chat-session-picker-store";
import { useCommentCollapseStore } from "@/data/stores/comment-collapse-store";
import { useMobileHandoffExpandStore } from "@/data/stores/handoff-expand-store";
import { useMobileRunningAgentReplyStore } from "@/data/stores/running-agent-reply-store";
import { useTranslation } from "@/lib/i18n/react";

// Expo Router workspace-level ErrorBoundary: offers Retry and Back to Inbox
// while root providers remain mounted.
export { WorkspaceErrorBoundary as ErrorBoundary } from "@/components/workspace-error-boundary";

/**
 * Shared Stack.Screen options for every iOS formSheet-presented sheet route.
 *
 * Why these specific values:
 *   - `presentation: "formSheet"` instantiates iOS
 *     UISheetPresentationController — native grabber, stacked-card backdrop,
 *     drag-to-dismiss spring physics, detents.
 *   - `sheetAllowedDetents: [0.6, 0.95]` — explicit numeric detents. The
 *     ergonomic `"fitToContents"` is broken on iOS 26 + Expo 55
 *     (expo/expo#42904 padding inconsistency, expo/expo#42965 zero-size).
 *     Predictable two-snap presentation across every picker-row sheet >
 *     shrink-wrap; this is the right default for sheets that sit next to
 *     other sheets in the same chip row (issue / project AttributeRow) so
 *     the user gets the same gesture regardless of which chip they tap.
 *     Isolated sheets that have no neighbour to be consistent with (e.g.
 *     the workspace `menu` sheet) override this with `"fitToContents"`
 *     to avoid the large blank area below their content.
 *   - `sheetGrabberVisible: true` — surfaces the iOS native drag handle
 *     so users discover the gesture.
 *   - `contentStyle.height: "100%"` — safety net against the same
 *     zero-size class of bugs above; ensures the sheet body fills the
 *     allotted detent.
 *   - `headerShown: false` — every sheet body draws its own header (title
 *     + optional right action). The native Stack header would double up.
 */
const SHEET_OPTIONS: ComponentProps<typeof Stack.Screen>["options"] = {
  presentation: "formSheet",
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.6, 0.95],
  sheetCornerRadius: 20,
  contentStyle: { flex: 1 },
  headerShown: false,
};

/**
 * Cold-start deep-link anchor. Expo Router otherwise treats whatever
 * route resolves the URL as the root of the stack — if the user opens a
 * notification that targets `issue/[id]/picker/status` directly, they
 * land on the formSheet with NO parent under it, no way to go back to
 * the tabs. `anchor: "(tabs)"` tells the router to mount the tab UI as
 * the implicit underlying screen so back/swipe-dismiss returns the user
 * to a sensible base state.
 */
export const unstable_settings = { anchor: "(tabs)" } as const;

/**
 * Mounts every per-feature realtime subscription. Lives inside
 * RealtimeProvider so the WSClient context is available, and stays alive
 * for the whole workspace session — the inbox unread count must keep
 * refreshing even while the user is on an issue page or settings, not
 * just when the inbox tab is foregrounded.
 *
 * Add new realtime feature hooks here as they land (issue, chat, etc).
 */
function RealtimeSubscriptions() {
  useInboxRealtime();
  useIssuesRealtime();
  useMyIssuesRealtime();
  useChatSessionsRealtime();
  useProjectsRealtime();
  usePinsRealtime();
  useDocsRealtime();
  // Presence: warm the three queries up front so avatars don't flash a
  // dotless first render, and listen for daemon/agent/task events to keep
  // the runtime + snapshot caches fresh. See use-presence-realtime.ts for
  // the deliberately-skipped high-frequency events.
  useWorkspacePresencePrefetch();
  usePresenceRealtime();
  useConnectedAppsRealtime();
  useWorkspaceRealtime();
  useMobileNotifications();
  return null;
}

/**
 * Workspace context layout. Reads the slug from the URL (the route is the
 * source of truth — see apps/mobile/CLAUDE.md "Behavioral parity"), validates
 * membership against the workspaces list, then syncs id+slug into the
 * Zustand store so ApiClient.fetch can read the slug synchronously when
 * injecting the X-Workspace-Slug header.
 *
 * If the slug doesn't match any workspace the user belongs to, redirect to
 * /select-workspace (covers stale persisted slugs after the user lost
 * membership, deep links to wrong slugs, etc.).
 */
export default function WorkspaceLayout() {
  const { workspace: slug } = useLocalSearchParams<{ workspace: string }>();
  const { data: workspaces, isLoading } = useQuery(workspaceListOptions());
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);
  const currentWorkspaceId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { t } = useTranslation();

  const matched = workspaces?.find((w) => w.slug === slug);

  useEffect(() => {
    if (matched) {
      setCurrentWorkspace(matched.id, matched.slug);
      // Warm comment-fold preferences once at workspace entry so opening a
      // long issue already has collapse state hydrated (no post-mount fold
      // shift while reading).
      void useCommentCollapseStore.getState().hydrate(matched.id);
      void useMobileHandoffExpandStore.getState().hydratePreference();
      void useMobileRunningAgentReplyStore.getState().hydratePreference();
    }
  }, [matched, setCurrentWorkspace]);

  // Wipe cross-route Zustand draft stores whenever the active workspace
  // changes — a draft picked under workspace A (assignee id, draft
  // session id, etc.) is invalid in workspace B and must not leak.
  // The issue draft is the exception to plain wiping: it swaps to the new
  // workspace's OWN saved draft (web persists `multica_issue_draft` per
  // workspace too), so dismissing the form no longer throws work away.
  useNewIssueDraftWorkspace(matched?.id ?? null);
  useNewProjectDraftResetOnWorkspaceChange(matched?.id ?? null);
  useChatSessionPickerResetOnWorkspaceChange(matched?.id ?? null);

  // Wait for the workspaces list before deciding membership — otherwise a
  // valid deep link would briefly redirect away on cold start — and wait for
  // the store to carry the matched id, which the effect above writes one
  // commit later. Rendering children in that commit hands them a null
  // workspace id, and every screen gating only on its query's `isLoading`
  // paints its not-found branch (see lib/workspace-gate.ts).
  const gate = resolveWorkspaceGate({
    isLoading,
    matchedId: matched?.id ?? null,
    currentWorkspaceId,
  });
  if (gate === "loading") return null;

  if (gate === "redirect") return <Redirect href="/select-workspace" />;

  // Tabs hide their own header; pushed screens (issue/[id]) get a native
  // iOS Stack header with the standard back button + swipe-to-dismiss.
  return (
    <UpdateProvider>
      <RealtimeProvider>
        <ActorDisplayProvider>
        <RealtimeSubscriptions />
        {/* One actor profile sheet for the whole workspace tree. Mounting it
            per avatar would put ~77 modals in the tree; see
            data/stores/actor-profile-store.ts for the full reasoning. */}
        <ActorProfileSheet />
        <Stack
          // Global search entry, as the navigator's DEFAULT `headerRight`.
          //
          // This is the mobile counterpart of web hanging `SearchTrigger` +
          // `SearchCommand` on one shared dashboard layout
          // (`apps/web/app/[workspaceSlug]/(dashboard)/layout.tsx`): one
          // declaration, every route under it covered. Before this, the entry
          // existed on exactly two screens (Inbox / My Issues, via
          // `components/ui/app-header-actions.tsx`) out of 113 workspace
          // screens, so the panel was effectively unreachable.
          //
          // A navigator default — rather than repeating the button per screen
          // — is what makes the coverage hold by construction. Screens that
          // declare their own `headerRight` replace this one wholesale (React
          // Navigation merges options key-by-key, see `useDescriptors.js`),
          // so each of them composes `HeaderSearchGroup` instead of
          // reimplementing the entry. The formSheet/modal routes need nothing:
          // sheets are `headerShown: false`, and the modal composition forms
          // (`new-issue`, `*/edit`, `project/new`) already declare their own
          // commit button, which is deliberately the only header action there.
          screenOptions={{ headerRight: () => <HeaderSearchButton /> }}
        >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="issue/[id]"
          options={{
            title: t("screen.issue"),
            headerBackTitle: t("common.back"),
          }}
        />
        {/* Inbox notification without an issue behind it (failed / unconfirmed
            quick-create, plain notifications) — see inbox-item/[id].tsx. */}
        <Stack.Screen
          name="inbox-item/[id]"
          options={{
            title: t("inbox.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="project/[id]"
          options={{
            title: t("screen.project"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="project/[id]/edit"
          options={{
            title: t("screen.editProject"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="issue/[id]/edit"
          options={{
            title: t("screen.editIssue"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="project/new"
          options={{
            title: t("screen.newProject"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        {/* Issue-detail formSheet pickers. All share the same sheet config:
            explicit numeric detents to dodge expo/expo#42904+#42965 (the
            `fitToContents` zero-size / padding bugs on iOS 26 + Expo 55),
            iOS native grabber, and contentStyle.height=100% as a safety
            net against the same zero-size class of bugs. */}
        <Stack.Screen
          name="issue/[id]/picker/status"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="issue/[id]/picker/priority"
          options={SHEET_OPTIONS}
        />
        {/* Search-enabled pickers. `headerShown: true` here buys the iOS
            native nav header + UISearchController; Android renders neither
            the header nor `headerSearchBarOptions`, so the body draws its
            own title + search field there. `usePickerSearch` reads the same
            fact via its `nativeHeader` option to decide which side owns the
            search box — the two must agree, or the list is unfilterable on
            one platform (MYS-1968). */}
        <Stack.Screen
          name="issue/[id]/picker/assignee"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("screen.assignee"),
          }}
        />
        <Stack.Screen
          name="issue/[id]/picker/label"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="mention-picker"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("screen.mention"),
          }}
        />
        <Stack.Screen
          name="issue/[id]/picker/project"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="issue/[id]/picker/due-date"
          options={SHEET_OPTIONS}
        />
        {/* Issue-tree relation pickers (MYS-493): "add sub-issue" and "set
            parent issue" both present a searchable issue list. Body-rendered
            title + search input (SHEET_OPTIONS — no native header), so the
            picker's search-first flow works on Android too (native
            UISearchController is iOS-only). */}
        <Stack.Screen
          name="issue/[id]/picker/child"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="issue/[id]/picker/parent"
          options={SHEET_OPTIONS}
        />
        {/* "Mark as duplicate" (MUL-7349) — the same searchable issue list as
            the two above, seeded with candidates and filtered to issues that
            can serve as an original. */}
        <Stack.Screen
          name="issue/[id]/picker/duplicate"
          options={SHEET_OPTIONS}
        />
        {/* Blocked-by relations (v0.13). Two picker routes because the two
            directions write to DIFFERENT issues: "add prerequisite" PUTs on
            this issue, "add dependent" PUTs on the dependent. */}
        <Stack.Screen
          name="issue/[id]/picker/blocker"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="issue/[id]/picker/blocking"
          options={SHEET_OPTIONS}
        />
        {/* Calendar-day edit for an existing issue's start_date — same
            spinner + Done/Clear header as the due-date sheet (MYS-493). */}
        <Stack.Screen
          name="issue/[id]/picker/start-date"
          options={SHEET_OPTIONS}
        />
        {/* Sub-issue stage (iteration 173): orders a child against its
            siblings, so the row only offers it when the issue has a parent.
            Same sheet config as every other attribute picker. */}
        <Stack.Screen
          name="issue/[id]/picker/stage"
          options={SHEET_OPTIONS}
        />
        {/* Workspace custom-property pickers (MYS-334): single-property value
            editor + add-property list. Both share the standard sheet config. */}
        <Stack.Screen
          name="issue/[id]/picker/property"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="issue/[id]/picker/properties"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen name="issue/[id]/runs" options={SHEET_OPTIONS} />
        <Stack.Screen
          name="issue/[id]/run/[taskId]"
          options={{
            title: t("runs.transcript.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        {/* The issue's wakeup rules (MYS-2023) — pushed from the header badge
            and rendering the same section the issue header shows inline. */}
        <Stack.Screen name="issue/[id]/wakeups" options={SHEET_OPTIONS} />
        {/* Confirm surface for "create a sub-issue from this comment"
            (MYS-2137). A modal rather than a formSheet, unlike every picker
            above it: the surface carries a READ-ONLY context block AND a form
            with a keyboard, and the two together do not fit a 60% detent —
            `SHEET_OPTIONS` would put the create button under the keyboard on
            the first tap. Web reaches the same goal with a two-pane modal;
            see components/issue/source-context-create-body.tsx for the shape
            tradeoff. */}
        <Stack.Screen
          name="issue/[id]/comment/[commentId]/create-sub-issue"
          options={{
            title: t("sourceContext.createTitle"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        {/* Full emoji picker for a comment reaction. Pushed from the "+"
            button inside the comment long-press tapback row — see
            components/issue/comment-context-menu.tsx. */}
        <Stack.Screen
          name="issue/[id]/comment/[commentId]/emoji-picker"
          options={SHEET_OPTIONS}
        />
        {/* Full emoji picker for an ISSUE-level reaction (iteration 179) —
            same sheet, no commentId: the reaction lands on the issue. */}
        <Stack.Screen
          name="issue/[id]/emoji-picker"
          options={SHEET_OPTIONS}
        />
        {/* Project-detail formSheet pickers. */}
        <Stack.Screen
          name="project/[id]/picker/status"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="project/[id]/picker/priority"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="project/[id]/picker/lead"
          options={SHEET_OPTIONS}
        />
        {/* Project workflow picker (MUL-7420, MYS-2690). A route rather than a
            dropdown for the same reason the properties above are routes: the
            choice needs three lines per item (name, status/handoff counts, who
            else uses it) and a thumb-scrollable list. */}
        <Stack.Screen
          name="project/[id]/picker/workflow"
          options={SHEET_OPTIONS}
        />
        {/* Project access — visibility + member management (MUL-8472,
            MYS-2915). Opens at 0.9, unlike the other property pickers: this
            sheet's footer carries the only way to commit a change (「保存」 /
            「完成」), and at 0.6 the two visibility rows alone pushed it past
            the fold — measured on the Pixel 5, the button sat below the
            visible area and a drag was the only way to reach it. A confirm
            control must not need discovering. */}
        <Stack.Screen
          name="project/[id]/picker/access"
          options={{ ...SHEET_OPTIONS, sheetAllowedDetents: [0.9, 0.95] }}
        />
        {/* Project start/due date calendar sheets (MYS-1021): same
            spinner + Done/Clear header as the issue date sheets, writing
            project.start_date / project.due_date. */}
        <Stack.Screen
          name="project/[id]/picker/start-date"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="project/[id]/picker/due-date"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="project/[id]/add-resource"
          options={SHEET_OPTIONS}
        />
        {/* New-issue draft formSheet pickers — stacked on top of the
            new-issue.tsx Stack.Screen (which is itself a `modal`).
            Expo Router 55 / RN Screens 4 support a formSheet pushed on top
            of a modal in the same Stack. */}
        <Stack.Screen
          name="new-issue-picker/status"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-issue-picker/priority"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-issue-picker/assignee"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("screen.assignee"),
          }}
        />
        <Stack.Screen
          name="new-issue-picker/labels"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("attr.labels"),
          }}
        />
        <Stack.Screen
          name="new-issue-picker/agent"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("newIssue.agentSelectAgent"),
          }}
        />
        <Stack.Screen
          name="new-issue-picker/project"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-issue-picker/due-date"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-issue-picker/start-date"
          options={SHEET_OPTIONS}
        />
        {/* Sub-issue stage on the draft — reachable only while the form has a
            parent (the attribute row gates the chip), same sheet pattern. */}
        <Stack.Screen
          name="new-issue-picker/stage"
          options={SHEET_OPTIONS}
        />
        {/* Workspace custom properties on the draft (MYS-2245) — same sheet
            pattern as the standard pickers above. `properties` is the "add a
            property" list; `property` is the value editor for one of them. */}
        <Stack.Screen
          name="new-issue-picker/properties"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("newIssue.propertiesAdd"),
          }}
        />
        <Stack.Screen
          name="new-issue-picker/property"
          options={SHEET_OPTIONS}
        />
        {/* New-project draft formSheet pickers — same pattern as
            new-issue-picker/*. Stacked on top of `project/new` (a modal). */}
        <Stack.Screen
          name="new-project-picker/status"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-project-picker/priority"
          options={SHEET_OPTIONS}
        />
        {/* Lead + the two dates, matching web's create-project pills. */}
        <Stack.Screen
          name="new-project-picker/lead"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-project-picker/start-date"
          options={SHEET_OPTIONS}
        />
        <Stack.Screen
          name="new-project-picker/due-date"
          options={SHEET_OPTIONS}
        />
        {/* Shared filter sheet for My Issues and the workspace Issues page —
            chooses the right view-store via `?scope=my|all` URL param. */}
        <Stack.Screen name="issues-filter" options={SHEET_OPTIONS} />
        {/* Multi-select dimension picker pushed from the filter panel
            (`?dim=assignee|creator|project|label` + `?scope=`). Registered
            with the stock SHEET_OPTIONS; the body draws its own title+Done
            header like the parent panel. */}
        <Stack.Screen name="issues-filter-picker" options={SHEET_OPTIONS} />
        {/* Custom date-range picker for the filter panel's date section
            (`?scope=` mirrors the other filter routes). */}
        <Stack.Screen name="issues-filter-date" options={SHEET_OPTIONS} />
        {/* Chat session-switch sheet. */}
        <Stack.Screen name="chat-sessions" options={SHEET_OPTIONS} />
        {/* Chat composer project-context picker — same search-first project
            sheet as the issue/new-issue pickers; rebinds the active session's
            project_id. */}
        <Stack.Screen name="chat-project-picker" options={SHEET_OPTIONS} />
        {/* Workspace switcher — reached from the More popover's collapsed
            WorkspaceCard. Two-step (pick → iOS Alert confirm → switch). */}
        <Stack.Screen name="switch-workspace" options={SHEET_OPTIONS} />
        <Stack.Screen
          name="more/issues"
          options={{ title: t("screen.issues"), headerBackTitle: t("common.back") }}
        />
        {/* Every view the user can open, across scopes — the mobile
            counterpart of web's `/:slug/views` directory. */}
        <Stack.Screen
          name="more/all-views"
          options={{ title: t("issueViews.directory.title"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/docs"
          options={{ title: t("screen.docs"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="docs/[id]"
          options={{ title: t("screen.docDetail"), headerBackTitle: t("screen.docs") }}
        />
        <Stack.Screen
          name="docs/[id]/edit"
          options={{
            title: t("docs.edit.title"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="docs/[id]/comments"
          options={{
            title: t("docs.comments.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="docs/[id]/history"
          options={{
            title: t("docs.history.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/autopilots"
          options={{ title: t("screen.autopilots"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/autopilots/[id]"
          options={{
            title: t("screen.autopilots"),
            headerBackTitle: t("screen.autopilots"),
          }}
        />
        <Stack.Screen
          name="more/autopilots/new"
          options={{
            title: t("autopilots.new.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/autopilots/[id]/trigger"
          options={{
            title: t("autopilots.trigger.adding"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/projects"
          options={{ title: t("screen.projects"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/agents"
          options={{ title: t("screen.agents"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/agents/[id]"
          options={{ title: t("screen.agents"), headerBackTitle: t("screen.agents") }}
        />
        <Stack.Screen
          name="more/agents/[id]/edit"
          options={{
            title: t("agents.edit.title"),
            headerBackTitle: t("agents.edit.title"),
          }}
        />
        <Stack.Screen
          name="more/agents/[id]/env"
          options={{
            title: t("agents.env.title"),
            headerBackTitle: t("agents.env.title"),
          }}
        />
        <Stack.Screen
          name="more/agents/[id]/custom-args"
          options={{
            title: t("agents.customArgs.title"),
            headerBackTitle: t("agents.customArgs.title"),
          }}
        />
        <Stack.Screen
          name="more/agents/[id]/integrations"
          options={{
            title: t("agents.integrations.title"),
            headerBackTitle: t("agents.integrations.title"),
          }}
        />
        <Stack.Screen
          name="more/agents/[id]/routing"
          options={{
            title: t("agents.routing.title"),
            headerBackTitle: t("agents.routing.title"),
          }}
        />
        <Stack.Screen
          name="more/agents/[id]/apps"
          options={{
            title: t("screen.apps"),
            headerBackTitle: t("screen.agents"),
          }}
        />
        <Stack.Screen
          name="more/agents/new"
          options={{ title: t("screen.agents"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/agents/new/manual"
          options={{
            title: t("agents.new.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/agents/new/ai"
          options={{
            title: t("agents.new.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/agents/builder/[sessionId]"
          options={{
            title: t("agents.new.ai.sessionTitle"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/members"
          options={{ title: t("screen.members"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/members/[id]"
          options={{ title: t("screen.members"), headerBackTitle: t("screen.members") }}
        />
        <Stack.Screen
          name="more/squads"
          options={{ title: t("screen.squads"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/squads/[id]"
          options={{ title: t("screen.squads"), headerBackTitle: t("screen.squads") }}
        />
        <Stack.Screen
          name="more/squads/new"
          options={{
            title: t("squads.new.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/labels"
          options={{ title: t("screen.labels"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/labels/new"
          options={{
            title: t("labels.new.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/labels/[id]"
          options={{
            title: t("labels.edit.title"),
            headerBackTitle: t("screen.labels"),
          }}
        />
        <Stack.Screen
          name="more/skills"
          options={{ title: t("screen.skills"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/skills/new"
          options={{
            title: t("skills.new.title"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/skills/[id]"
          options={{
            title: t("screen.skills"),
            headerBackTitle: t("screen.skills"),
          }}
        />
        <Stack.Screen
          name="more/mcp-servers"
          options={{ title: t("screen.mcpServers"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/mcp-servers/new"
          options={{
            title: t("mcp.form.createTitle"),
            headerBackTitle: t("screen.mcpServers"),
          }}
        />
        <Stack.Screen
          name="more/mcp-servers/[id]"
          options={{
            title: t("mcp.form.editTitle"),
            headerBackTitle: t("screen.mcpServers"),
          }}
        />
        <Stack.Screen
          name="more/apps"
          options={{
            title: t("screen.apps"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/apps/[slug]"
          options={{
            title: t("screen.apps"),
            headerBackTitle: t("screen.apps"),
          }}
        />
        <Stack.Screen
          name="more/runtimes"
          options={{
            title: t("screen.runtimes"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/usage"
          options={{
            title: t("screen.usage"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/downloads"
          options={{
            title: t("screen.downloads"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/runtimes/[id]"
          options={{
            title: t("screen.runtimes"),
            headerBackTitle: t("screen.runtimes"),
          }}
        />
        <Stack.Screen
          name="more/about"
          options={{
            title: t("screen.about"),
            headerBackTitle: t("common.back"),
          }}
        />
        <Stack.Screen
          name="more/pins"
          options={{ title: t("screen.pinned"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/settings"
          options={{ title: t("screen.settings"), headerBackTitle: t("common.back") }}
        />
        <Stack.Screen
          name="more/settings/profile"
          options={{ title: t("screen.profile"), headerBackTitle: t("screen.settings") }}
        />
        <Stack.Screen
          name="more/settings/workspace"
          options={{ title: t("screen.workspaceSettings"), headerBackTitle: t("screen.settings") }}
        />
        <Stack.Screen
          name="more/settings/notifications"
          options={{ title: t("screen.notifications"), headerBackTitle: t("screen.settings") }}
        />
        <Stack.Screen
          name="more/settings/tokens"
          options={{ title: t("screen.tokens"), headerBackTitle: t("screen.settings") }}
        />
        <Stack.Screen
          name="more/settings/multica-mcp"
          options={{ title: t("screen.multicaMcp"), headerBackTitle: t("screen.settings") }}
        />
        <Stack.Screen
          name="more/settings/security"
          options={{
            title: t("screen.security"),
            headerBackTitle: t("screen.settings"),
          }}
        />
        <Stack.Screen
          name="more/settings/delete-account"
          options={{
            title: t("screen.deleteAccount"),
            headerBackTitle: t("screen.settings"),
          }}
        />
        {/* Appearance → text size and line spacing (iteration 296). Its own
            push screen because a phone cannot show a segmented size control,
            a leading control and a live sample at once. */}
        <Stack.Screen
          name="more/settings/appearance"
          options={{
            title: t("settings.appearance.typeTitle"),
            headerBackTitle: t("screen.settings"),
          }}
        />
        {/* Workflows (iteration 294) — the pipelines, and one pipeline's
            editor. Two entries because the editor is a push screen with its
            own title, not a modal over the list. */}
        <Stack.Screen
          name="more/settings/workflows/index"
          options={{ title: t("settings.workflowsTitle"), headerBackTitle: t("screen.settings") }}
        />
        <Stack.Screen
          name="more/settings/workflows/[id]"
          options={{ title: t("settings.workflowsTitle"), headerBackTitle: t("settings.workflowsTitle") }}
        />
        <Stack.Screen
          name="new-issue"
          options={{
            title: t("screen.newIssue"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="search"
          options={{
            title: t("screen.search"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
            // Opt OUT of the navigator's default headerRight above: this
            // screen IS the search panel, so the default would put a search
            // button in its header that pushes the panel onto itself. The
            // explicit `undefined` is what clears the default — React
            // Navigation merges options with `Object.assign`, so an own
            // `undefined` property overwrites the navigator-level one.
            headerRight: undefined,
          }}
        />
      </Stack>
        </ActorDisplayProvider>
      </RealtimeProvider>
    </UpdateProvider>
  );
}
