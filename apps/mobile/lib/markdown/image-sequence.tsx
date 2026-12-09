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
  getBlocks,
  blocksVersion,
  children,
}: {
  blocks?: readonly (ImageSequenceBlock | null | undefined)[];
  /** Lazy block builder so long timelines avoid allocating hundreds of block
   *  objects on every open when the reader never taps an image. */
  getBlocks?: () => readonly (ImageSequenceBlock | null | undefined)[];
  /** Cache invalidation key paired with `getBlocks`. */
  blocksVersion?: unknown;
  children: ReactNode;
}) {
  const blocksRef = useRef(blocks);
  const getBlocksRef = useRef(getBlocks);
  const versionRef = useRef(blocksVersion);
  const cacheRef = useRef<{
    token: unknown;
    images: readonly LightboxImage[];
  } | null>(null);
  blocksRef.current = blocks;
  getBlocksRef.current = getBlocks;
  versionRef.current = blocksVersion;

  const getSequence = useCallback<ImageSequenceGetter>(() => {
    const token = getBlocksRef.current ? versionRef.current : blocksRef.current;
    if (cacheRef.current && cacheRef.current.token === token) {
      return cacheRef.current.images;
    }
    const current = getBlocksRef.current
      ? getBlocksRef.current()
      : (blocksRef.current ?? []);
    const images = toLightboxImages(
      collectImageSequence(current),
      resolveAttachmentUrl,
    );
    cacheRef.current = { token, images };
    return images;
  }, []);

  return (
    <ImageSequenceGetterContext.Provider value={getSequence}>
      {children}
    </ImageSequenceGetterContext.Provider>
  );
}
