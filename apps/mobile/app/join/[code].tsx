/**
 * `multica://join/<code>` and `https://<web-host>/join?code=<code>`.
 *
 * Route file only — the screen itself lives in
 * `components/invite/share-link-join-screen.tsx` so both URL shapes can share
 * one implementation:
 *
 *   - `/join/[code]`  — the path form, which is what `multica://join/<code>`
 *                       maps to
 *   - `/join`         — the query form, which is what web's share link uses
 *                       (`https://<host>/join?code=<code>`)
 *
 * expo-router cannot put an optional segment and a sibling index on the same
 * route, so these are two files and one component. Duplicating the screen
 * would let the two halves drift, and the join flow is exactly the kind of
 * code where a drift means "the link worked from the app but not from the
 * browser".
 */
import ShareLinkJoinScreen from "@/components/invite/share-link-join-screen";

export default function JoinByPathRoute() {
  return <ShareLinkJoinScreen />;
}
