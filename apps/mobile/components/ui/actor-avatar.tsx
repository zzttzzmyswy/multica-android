/**
 * Mobile ActorAvatar. Mirrors the role of packages/views/common/actor-avatar.tsx
 * (member/agent → avatar URL or initials chip), stripped down for phone use:
 * no hover card, no nested focus management.
 *
 * Behavioral parity rules (apps/mobile/CLAUDE.md):
 *   - Same actor type → same name → same initials. Lookup is shared via
 *     useActorLookup which reads the same MemberWithUser / Agent lists.
 *   - Agents get distinct visual treatment (brand-tinted background) to
 *     match web's "agents render with distinct styling" rule from the
 *     repo-root CLAUDE.md "Agent Assignees" section.
 *
 * Presence dot: opt-in via `showPresence`. Mirrors web's `showStatusDot`
 * (`packages/views/common/actor-avatar.tsx:51`). The prop is opt-in (default
 * false) because the dot mounts `useAgentPresence` — three queries +
 * 30s wall-clock tick — and we don't want every comment-author thumbnail
 * subscribing to that.
 *
 * Profile card: opt-in via `onPressProfile`. Web hangs a hover card off 47
 * call sites (`packages/views/common/actor-avatar.tsx:132-149`); on a phone
 * the equivalent is a tap. The prop is opt-in and takes the handler rather
 * than opening the sheet itself, because ~77 avatars are already wrapped in
 * an outer `Pressable` (assignee pickers, mention rows, multi-select rows) —
 * an unconditional inner press target would shadow those taps. Call sites
 * that own their own gesture leave the prop off; the ones that don't (comment
 * author, board card, list rows) pass `() => open("agent", id)` from
 * `useActorProfileStore`.
 */
import { memo } from "react";
import { Pressable, Image, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useActorLookup, getInitials } from "@/data/use-actor-name";
import {
  useActorDisplayContext,
  type ActorLookupValue,
  type WorkspacePresenceValue,
} from "@/data/actor-display-context";
import { actorNameText } from "@/components/ui/actor-name";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useAgentPresence } from "@/lib/use-agent-presence";
import { PresenceDot } from "@/components/ui/presence-dot";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

// `system` actors are server-side automation (state changes triggered by the
// platform itself, not a member or an agent). InboxItem.actor_type carries
// this third value (packages/core/types/inbox.ts:28). `squad` is a third
// assignee polymorph (packages/core/types/issue.ts IssueAssigneeType) — when
// a squad has an avatar_url we render it; otherwise fall back to a generic
// group glyph so squad-assigned issues from web never render blank.
interface Props {
  type: "member" | "agent" | "system" | "squad" | null | undefined;
  id: string | null | undefined;
  size?: number;
  /**
   * Overlay a 3-state presence dot at the bottom-right corner. No-op for
   * non-agent actors. Opt-in to keep useAgentPresence — and its three
   * subscriptions — off thumbnails that don't need it.
   */
  showPresence?: boolean;
  /**
   * Wrap the avatar in its own press target that opens the actor's profile
   * sheet. Only pass this where the avatar is NOT already inside a control
   * that owns the tap — see the file header. No-op for `system` actors, which
   * have no profile card.
   */
  onPressProfile?: () => void;
}

export const ActorAvatar = memo(function ActorAvatar(props: Props) {
  const shared = useActorDisplayContext();
  if (shared) {
    return (
      <ActorAvatarView
        {...props}
        lookup={shared.lookup}
        sharedPresence={shared.presence}
      />
    );
  }
  return <ActorAvatarStandalone {...props} />;
});

function ActorAvatarStandalone(props: Props) {
  const lookup = useActorLookup();
  return <ActorAvatarView {...props} lookup={lookup} sharedPresence={null} />;
}

function ActorAvatarView({
  type,
  id,
  size = 32,
  showPresence,
  onPressProfile,
  lookup,
  sharedPresence,
}: Props & {
  lookup: ActorLookupValue;
  sharedPresence: WorkspacePresenceValue | null;
}) {
  const { t } = useTranslation();
  const { resolveActorName } = lookup;
  const avatar = <BareAvatar type={type} id={id} size={size} lookup={lookup} />;

  const dotted =
    showPresence && type === "agent" && id ? (
      sharedPresence ? (
        <SharedAgentAvatarWithPresence
          id={id}
          size={size}
          presence={sharedPresence}
        >
          {avatar}
        </SharedAgentAvatarWithPresence>
      ) : (
        <AgentAvatarWithPresence id={id} size={size}>
          {avatar}
        </AgentAvatarWithPresence>
      )
    ) : (
      avatar
    );

  if (!onPressProfile) return dotted;

  // `useActorLookup`'s getName only knows member/agent/squad — `system` has no
  // profile card at all, so it never reaches here (call sites pass no
  // handler), and the label falls back to the generic key if it somehow does.
  const profileLabel =
    id && type && type !== "system"
      ? (() => {
          // An unsettled directory must not put 「Unknown」 into the
          // accessibility tree either — a screen reader announces it with the
          // same confidence as a name. Fall back to the generic title until
          // the directory answers.
          const name = actorNameText(resolveActorName(type, id));
          return name ? t("profileCard.openAria", { name }) : t("profileCard.title");
        })()
      : t("profileCard.title");

  return (
    <Pressable
      onPress={onPressProfile}
      accessibilityRole="button"
      accessibilityLabel={profileLabel}
      hitSlop={6}
      className="active:opacity-60"
    >
      {dotted}
    </Pressable>
  );
}

// Pure avatar render — no presence subscription, no workspace lookup. Kept
// separate so non-agent avatars and `showPresence=false` agent avatars do
// zero presence work.
function BareAvatar({
  type,
  id,
  size,
  lookup,
}: {
  type: Props["type"];
  id: Props["id"];
  size: number;
  lookup: ActorLookupValue;
}) {
  const { getAvatarUrl, resolveActorName } = lookup;
  const palette = useThemePalette();
  // Ionicons takes a hex string, not a className — go through THEME so the
  // glyph follows light/dark instead of locking to a single hardcoded zinc.
  const iconColor =
    palette.mutedForeground;

  // Squad gets a soft-square tile (matches web actor-avatar.tsx:42 which uses
  // rounded-md) so a group never reads as a single person at a glance.
  // Everyone else stays round.
  const radius = type === "squad" ? Math.round(size * 0.22) : size / 2;

  // URL lookup runs BEFORE the squad/system icon fallbacks so a squad with
  // an avatar_url renders its image instead of the generic group glyph.
  // Squad.avatar_url exists (packages/core/types/squad.ts) and useActorLookup
  // already returns it — the previous early-return for type==="squad" meant
  // that value was silently dropped.
  // Only treat a URL as renderable if it actually looks like one — RN <Image>
  // can crash native-side on malformed sources (empty string, plain "foo",
  // etc.). Cheap regex; falsy / bad input falls through to the icon fallback.
  const rawUrl = type && type !== "system" ? getAvatarUrl(type, id) : null;
  const emoji = rawUrl?.startsWith("emoji:")
    ? rawUrl.slice("emoji:".length).trim() || null
    : null;
  const url =
    !emoji && rawUrl && /^(https?:|data:|file:|asset:)/.test(rawUrl)
      ? rawUrl
      : null;

  if (emoji) {
    return (
      <View
        style={{ width: size, height: size, borderRadius: radius }}
        className="items-center justify-center bg-muted"
      >
        <Text
          accessibilityLabel={
            type === "system" ? "" : actorNameText(resolveActorName(type, id))
          }
          style={{ fontSize: Math.round(size * 0.58), lineHeight: size }}
        >
          {emoji}
        </Text>
      </View>
    );
  }

  if (url) {
    return (
      <Image
        source={{ uri: url }}
        style={{ width: size, height: size, borderRadius: radius }}
        className="bg-muted"
      />
    );
  }

  if (type === "system") {
    return (
      <View
        style={{ width: size, height: size, borderRadius: radius }}
        className="items-center justify-center bg-muted"
      >
        <Ionicons name="cog" size={Math.round(size * 0.55)} color={iconColor} />
      </View>
    );
  }

  if (type === "squad") {
    return (
      <View
        style={{ width: size, height: size, borderRadius: radius }}
        className="items-center justify-center bg-muted"
      >
        <Ionicons name="people" size={Math.round(size * 0.55)} color={iconColor} />
      </View>
    );
  }

  // Initials are derived from the resolved name, so they inherit its read
  // state: `getInitials("Unknown")` is "U", and a grey disc stamped "U" on
  // every row of a cold start is the same false claim as the word itself, in
  // a smaller font. Until the directory answers the disc stays empty — it is
  // still a stable, tappable placeholder, it just asserts nothing.
  const name = actorNameText(resolveActorName(type, id));
  const isAgent = type === "agent";
  return (
    <View
      style={{ width: size, height: size, borderRadius: radius }}
      className={cn(
        "items-center justify-center",
        isAgent ? "bg-brand/15" : "bg-muted",
      )}
    >
      {name ? (
        <Text
          className={cn(
            "text-caption font-medium",
            isAgent ? "text-brand" : "text-muted-foreground",
          )}
        >
          {getInitials(name)}
        </Text>
      ) : null}
    </View>
  );
}

// O(1) presence dot reader using the workspace-shared presence map — avoids
// mounting 3 TanStack Query observers + a 30s setInterval per comment avatar.
function SharedAgentAvatarWithPresence({
  id,
  size,
  presence,
  children,
}: {
  id: string;
  size: number;
  presence: WorkspacePresenceValue;
  children: React.ReactNode;
}) {
  const detail = presence.loading ? null : presence.byAgent.get(id);
  const dotSize = size >= 24 ? 8 : 6;

  return (
    <View style={{ width: size, height: size }} className="relative">
      {children}
      {detail ? (
        <View
          style={{ position: "absolute", bottom: -1, right: -1 }}
          pointerEvents="none"
        >
          <PresenceDot availability={detail.availability} size={dotSize} />
        </View>
      ) : null}
    </View>
  );
}

// Wraps an agent avatar in a `relative` container with a corner dot. The
// dot is suppressed while presence is still loading so the avatar never
// flashes a speculative "offline" gray before the queries resolve.
function AgentAvatarWithPresence({
  id,
  size,
  children,
}: {
  id: string;
  size: number;
  children: React.ReactNode;
}) {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const detail = useAgentPresence(wsId, id);
  // Match web's size threshold (packages/views/common/actor-avatar.tsx:194).
  const dotSize = size >= 24 ? 8 : 6;

  return (
    <View
      style={{ width: size, height: size }}
      className="relative"
    >
      {children}
      {detail !== "loading" && (
        <View
          style={{ position: "absolute", bottom: -1, right: -1 }}
          pointerEvents="none"
        >
          <PresenceDot availability={detail.availability} size={dotSize} />
        </View>
      )}
    </View>
  );
}
