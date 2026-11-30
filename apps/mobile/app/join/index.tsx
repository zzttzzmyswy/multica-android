/**
 * `https://<web-host>/join?code=<code>` — the query-parameter form of the
 * share link, which is what the web page's own URL looks like and therefore
 * what a recipient actually pastes into a phone.
 *
 * Delegates to the same screen as `/join/[code]`; see that file for why there
 * are two route files and one implementation.
 */
import ShareLinkJoinScreen from "@/components/invite/share-link-join-screen";

export default function JoinByQueryRoute() {
  return <ShareLinkJoinScreen />;
}
