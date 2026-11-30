import { ActivityIndicator, View } from "react-native";
import { Redirect, usePathname } from "expo-router";
import { useAuthStore } from "@/data/auth-store";
import { useWorkspaceStore } from "@/data/workspace-store";

/**
 * Entry redirect. AuthInitializer (in _layout.tsx) finishes auth + slug
 * hydration before this renders meaningfully — until then, isLoading is true.
 *
 *   no user            → /login
 *   user, no slug      → /select-workspace
 *   user, slug         → /[slug]/inbox
 *
 * ## Why it must go quiet when the route is not `/` (iteration 305)
 *
 * This route is the Stack's ANCHOR, so it stays mounted underneath whatever a
 * deep link opened. A `<Redirect>` here therefore still fires while the target
 * screen is on top — and navigates AWAY from it.
 *
 * The visible failure: opening `multica://join/<code>` cold, with no session,
 * mounted the share-link landing page (its `GET /api/share-links/<code>` shows
 * in logcat) and then this route's `!user → /login` replaced it. The recipient
 * never saw the invite they were sent. The workspace-scoped groups already
 * guard themselves (`(app)/_layout`, `(auth)/_layout`), so the anchor only
 * needs to decide the bare "/" case.
 */
export default function Index() {
  const user = useAuthStore((s) => s.user);
  const isLoading = useAuthStore((s) => s.isLoading);
  const slug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const pathname = usePathname();

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }

  // A deep link is showing its own screen on top of this anchor. Stay out of the
  // way: rendering `null` leaves the target in place, whereas any `<Redirect>`
  // here would navigate away from it.
  if (pathname && pathname !== "/") return null;

  if (!user) return <Redirect href="/login" />;
  if (!slug) return <Redirect href="/select-workspace" />;
  return <Redirect href={`/${slug}/inbox`} />;
}
