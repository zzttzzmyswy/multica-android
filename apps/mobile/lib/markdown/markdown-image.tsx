/**
 * Block-level image with real aspect ratio + tap-to-lightbox.
 *
 *   - Aspect ratio detection uses RN's `Image.getSize` (cross-platform,
 *     network-friendly). While dimensions resolve we lay out at 16:9 as
 *     a placeholder — same width-100% so the surrounding flow is stable
 *     and only the height shifts once the real ratio lands.
 *   - Rendering uses `expo-image` for on-disk caching + smooth fade-in
 *     transition.
 *   - Tap dispatches into the global LightboxProvider for fullscreen
 *     viewing with pinch-zoom + swipe-down-to-dismiss.
 *
 * URI resolution: markdown content authored in Multica stores image
 * references using the internal `mc://file/<id>` scheme rather than
 * baking signed HTTPS URLs into the content (signed URLs expire). iOS
 * doesn't understand `mc://`, so we look the URI up in the supplied
 * `attachments` list and swap it for the matching `download_url` before
 * passing to any image API. Unmatched URIs fall through unchanged —
 * external https links and well-known schemes load directly; an
 * unknown reference fails the getSize callback and we fall back to a
 * 16:9 placeholder slot.
 *
 * Cancellation: a content re-render that swaps the URI must not let the
 * previous getSize callback overwrite state — guard with a `cancelled`
 * flag in the cleanup path.
 */
import { memo, useCallback, useMemo, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { Image as ExpoImage, type ImageLoadEventData } from "expo-image";
import type { Attachment } from "@multica/core/types";
import { matchAttachmentByURL } from "@multica/core/attachments/image-sequence";
import { resolveAttachmentUrl } from "@/lib/attachment-url";
import { LruCache } from "@/lib/lru-cache";
import { useLightbox } from "./lightbox-provider";
import { useImageSequenceGetter } from "./image-sequence";

// Cache resolved aspect ratios so FlashList cell recycles and revisited issues
// paint at the real aspect ratio immediately without a 16:9 -> real height jump
// or a duplicate `RNImage.getSize` fetch on top of expo-image.
const ASPECT_CACHE = new LruCache<string, number>(256);

interface Props {
  uri: string;
  alt?: string;
  attachments?: Attachment[];
}

export const MarkdownImage = memo(function MarkdownImage({
  uri,
  attachments,
}: Props) {
  const { open } = useLightbox();
  const getSequence = useImageSequenceGetter();

  const resolvedUri = useMemo(() => {
    // mc://file/<id> → look up the matching attachment's loadable URL.
    // No match (external link, html https URL, or unresolved mc://) falls
    // through to the original uri.
    //
    // `matchAttachmentByURL` + this URL pick are the ones the shared sequence
    // builder uses, so the URI a tap reports is byte-identical to the one
    // `ImageSequenceProvider` put in the array — otherwise the lightbox could
    // not find its position and would silently drop back to a single image.
    const match = matchAttachmentByURL(uri, attachments);
    const candidate: string | null | undefined = match
      ? match.download_url || match.markdown_url || match.url
      : uri;
    // The backend may return a server-relative `download_url` (e.g.
    // `/api/attachments/{id}/download`) when no CloudFront signer is
    // configured — see MUL-2976. RN's image loader has no document
    // origin to resolve against, so prepend `EXPO_PUBLIC_API_URL` for
    // server-relative paths and let absolute URLs / external links pass
    // through unchanged.
    return resolveAttachmentUrl(candidate) ?? uri;
  }, [uri, attachments]);

  const cachedAspect = ASPECT_CACHE.get(resolvedUri);
  const [measured, setMeasured] = useState<{ uri: string; ratio: number } | null>(
    null,
  );
  const aspect =
    cachedAspect ??
    (measured && measured.uri === resolvedUri ? measured.ratio : null);

  const handleLoad = useCallback(
    (e: ImageLoadEventData) => {
      const w = e.source?.width;
      const h = e.source?.height;
      if (!w || !h) return;
      const ratio = w / h;
      ASPECT_CACHE.set(resolvedUri, ratio);
      if (Math.abs((aspect ?? 0) - ratio) > 0.01) {
        setMeasured({ uri: resolvedUri, ratio });
      }
    },
    [resolvedUri, aspect],
  );

  const handlePress = useCallback(() => {
    open(resolvedUri, getSequence());
  }, [open, resolvedUri, getSequence]);

  const { width: windowWidth } = useWindowDimensions();
  const source = useMemo(() => ({ uri: resolvedUri }), [resolvedUri]);
  // Explicit bounded pixel width + height lets Android's Glide/expo-image
  // downsample high-resolution PNG attachments (e.g. 3000×2000 charts) to
  // screen width BEFORE decoding into RGBA bitmaps, cutting per-image RAM ~8×
  // and preventing 130–150ms decode/upload stalls while scrolling.
  const imageStyle = useMemo(() => {
    const ratio = aspect ?? 16 / 9;
    const targetWidth = Math.max(180, Math.round(windowWidth - 64));
    const targetHeight = Math.max(
      80,
      Math.min(Math.round(targetWidth / ratio), 900),
    );
    return {
      width: targetWidth,
      maxWidth: "100%" as const,
      height: targetHeight,
      alignSelf: "center" as const,
    };
  }, [aspect, windowWidth]);

  return (
    <Pressable onPress={handlePress}>
      <View className="rounded-lg overflow-hidden bg-muted">
        <ExpoImage
          source={source}
          // recyclingKey keeps FlashList-cell reuse from flashing the
          // previous cell's image while the new one decodes (expo-image
          // docs: "highly recommended when used in a list").
          recyclingKey={resolvedUri}
          style={imageStyle}
          contentFit="contain"
          allowDownscaling
          cachePolicy="memory-disk"
          transition={0}
          onLoad={handleLoad}
        />
      </View>
    </Pressable>
  );
});
