/**
 * Client capability tokens this app advertises in `X-Client-Capabilities`.
 *
 * The header is the server's only way to know whether a client can render a
 * shape it introduced later. Each token gates one such shape; they are
 * comma-joined on the wire and the server splits on commas, so every feature
 * needs its OWN token — sharing one would claim support for a shape the client
 * cannot draw.
 */

/**
 * Declares that this client renders `guest` member rows (MUL-9420).
 *
 * Same literal as `protocol.AppCapabilityWorkspaceGuestsV1`
 * (`server/pkg/protocol/messages.go:126`), which
 * `clientRendersGuestRole` (`server/internal/handler/workspace.go:733`) gates
 * the member and invitation lists on. Without it the server **omits guest rows
 * entirely**, because a client built before guests has no `guest` entry in its
 * role table and would crash on one.
 *
 * Mobile sent no capability header at all before iteration 309, so on the live
 * deployment (`workspace_guests: true`) a guest was invisible on the phone:
 * absent from the members list, absent from the invitation list, and therefore
 * unmanageable. The token is safe to send now because `MemberRole` covers
 * `guest` and the row schemas keep the server's value verbatim
 * (`apps/mobile/data/schemas.ts`, `guest-role.test.ts`).
 */
export const WORKSPACE_GUESTS_CAPABILITY = "workspace-guests-v1";

/** Every capability this build advertises, in a stable order. */
export const CLIENT_CAPABILITIES = [WORKSPACE_GUESTS_CAPABILITY] as const;

/** The `X-Client-Capabilities` header value: comma-joined, no spaces. */
export function clientCapabilitiesHeader(): string {
  return CLIENT_CAPABILITIES.join(",");
}
