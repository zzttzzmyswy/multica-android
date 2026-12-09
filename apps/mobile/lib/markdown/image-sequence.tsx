/**
 * Screen-scoped image sequence for the lightbox (MUL-5752).
 *
 * A screen that can show several images (an issue: description + every
 * comment; a chat session: every message) mounts this once with its blocks in
 * render order. Every `MarkdownImage` below it then opens the lightbox
 * positioned inside that sequence instead of on its own, so a swipe walks to
 * the next image and the viewer can say "3 / 7".
 *
 * Mirrors the web/desktop `ImageSequenceProvider`
 * (packages/views/editor/image-sequence-context.tsx) — same product contract,
 * different presentation. The ordering itself is NOT re-derived here: both
 * clients call `collectImageSequence` from @multica/core so an issue's images
 * are counted the same way on every client (mobile parity rule: mirror the
 * shared logic, own the UI).
 *
 * The URIs are resolved the same way `MarkdownImage` resolves the one it
 * renders — same attachment match, same `resolveAttachmentUrl` pass — so the
 * URI a tap reports is the one the sequence holds.
 *
 * Each entry carries the filename and record behind that URI too, because the
 * viewer's header renders both (see `lightbox-image.ts`). Holding bare URIs
 * here is what made the image kind the one attachment a user could view
 * full-screen and never save.
 */
import { createContext, use, useCallback, useRef, type ReactNode } from "react";
import {
  collectImageSequence,
  type ImageSequenceBlock,
} from "@multica/core/attachments/image-sequence";
import { resolveAttachmentUrl } from "@/lib/attachment-url";
import { toLightboxImages, type LightboxImage } from "./lightbox-image";

const EMPTY_IMAGES: readonly LightboxImage[] = Object.freeze([]);
type ImageSequenceGetter = () => readonly LightboxImage[];
const DEFAULT_GETTER: ImageSequenceGetter = () => EMPTY_IMAGES;

const ImageSequenceGetterContext =
  createContext<ImageSequenceGetter>(DEFAULT_GETTER);

/**
 * Lazy accessor for the surrounding screen's image sequence. Calling this hook
 * never triggers `collectImageSequence` during render and never re-renders
 * consumers when `blocks` updates — the sequence is computed once on demand
 * (when the reader taps an image to open the lightbox) and cached until
 * `blocks` changes.
 */
export function useImageSequenceGetter(): ImageSequenceGetter {
  return use(ImageSequenceGetterContext);
}

/**
 * Images for the surrounding screen, in render order, with the filename and
 * record each needs. Empty when no provider is mounted — the lightbox then
 * shows the tapped image alone.
 */
export function useImageSequence(): readonly LightboxImage[] {
  return use(ImageSequenceGetterContext)();
}

export function ImageSequenceProvider({
  blocks,
  children,
}: {
  blocks: readonly (ImageSequenceBlock | null | undefined)[];
  children: ReactNode;
}) {
  const blocksRef = useRef(blocks);
  const cacheRef = useRef<{
    blocks: readonly (ImageSequenceBlock | null | undefined)[];
    images: readonly LightboxImage[];
  } | null>(null);
  blocksRef.current = blocks;

  const getSequence = useCallback<ImageSequenceGetter>(() => {
    const current = blocksRef.current;
    if (cacheRef.current && cacheRef.current.blocks === current) {
      return cacheRef.current.images;
    }
    const images = toLightboxImages(
      collectImageSequence(current),
      resolveAttachmentUrl,
    );
    cacheRef.current = { blocks: current, images };
    return images;
  }, []);

  return (
    <ImageSequenceGetterContext.Provider value={getSequence}>
      {children}
    </ImageSequenceGetterContext.Provider>
  );
}
