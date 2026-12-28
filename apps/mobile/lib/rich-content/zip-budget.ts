/**
 * Zero-decompression ZIP budget preflight for OOXML containers (`.docx`).
 *
 * Mirrors Web `packages/views/editor/utils/zip-budget.ts` without depending on
 * `fflate`: inspects only the ZIP End-of-Central-Directory (EOCD) and Central
 * Directory headers via `DataView` before any parser inflates a single entry,
 * rejecting zip bombs (entry count, single-entry size, total uncompressed size,
 * and excessive compression ratio) early on Hermes and Node alike.
 */

export const DEFAULT_OFFICE_MAX_ENTRIES = 5_000;
export const DEFAULT_OFFICE_MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;
export const DEFAULT_OFFICE_MAX_ENTRY_BYTES = 32 * 1024 * 1024;
export const DEFAULT_OFFICE_MAX_COMPRESSION_RATIO = 100;
/** Only apply the compression-ratio check to entries whose uncompressed size
 *  is at least 1 MiB so tiny repetitive XML parts don't false-positive. */
export const DEFAULT_RATIO_MIN_UNCOMPRESSED_BYTES = 1 * 1024 * 1024;

export class PreviewBudgetExceededError extends Error {
  constructor(message = "File exceeds safe in-app preview budget") {
    super(message);
    this.name = "PreviewBudgetExceededError";
  }
}

export interface ZipBudgetOptions {
  maxEntries?: number;
  maxTotalBytes?: number;
  maxSingleEntryBytes?: number;
  maxCompressionRatio?: number;
  ratioMinUncompressedBytes?: number;
}

const EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CD_HEADER_SIG = 0x02014b50;
const ZIP64_EXTRA_ID = 0x0001;
const MAX_U16 = 0xffff;
const MAX_U32 = 0xffffffff;

function readUint64AsNumber(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true);
  const high = view.getUint32(offset + 4, true);
  return high * 0x100000000 + low;
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minPos = Math.max(0, byteLength - 22 - 65535);
  for (let pos = byteLength - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) === EOCD_SIG) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === byteLength) {
        return pos;
      }
    }
  }
  return -1;
}

function parseZip64Extra(
  view: DataView,
  extraOffset: number,
  extraLength: number,
  needUncompressed: boolean,
  needCompressed: boolean,
): { uncompressed?: number; compressed?: number } {
  let cursor = extraOffset;
  const end = extraOffset + extraLength;
  while (cursor + 4 <= end) {
    const headerId = view.getUint16(cursor, true);
    const dataSize = view.getUint16(cursor + 2, true);
    cursor += 4;
    if (cursor + dataSize > end) break;
    if (headerId === ZIP64_EXTRA_ID) {
      let fieldCursor = cursor;
      let uncompressed: number | undefined;
      let compressed: number | undefined;
      if (needUncompressed && fieldCursor + 8 <= cursor + dataSize) {
        uncompressed = readUint64AsNumber(view, fieldCursor);
        fieldCursor += 8;
      }
      if (needCompressed && fieldCursor + 8 <= cursor + dataSize) {
        compressed = readUint64AsNumber(view, fieldCursor);
      }
      return { uncompressed, compressed };
    }
    cursor += dataSize;
  }
  return {};
}

export function assertZipUnpackBudget(
  data: ArrayBuffer,
  options: ZipBudgetOptions = {},
): void {
  const maxEntries = options.maxEntries ?? DEFAULT_OFFICE_MAX_ENTRIES;
  const maxTotalBytes =
    options.maxTotalBytes ?? DEFAULT_OFFICE_MAX_UNCOMPRESSED_BYTES;
  const maxSingleEntryBytes =
    options.maxSingleEntryBytes ?? DEFAULT_OFFICE_MAX_ENTRY_BYTES;
  const maxCompressionRatio =
    options.maxCompressionRatio ?? DEFAULT_OFFICE_MAX_COMPRESSION_RATIO;
  const ratioMinBytes =
    options.ratioMinUncompressedBytes ?? DEFAULT_RATIO_MIN_UNCOMPRESSED_BYTES;

  const byteLength = data.byteLength;
  if (byteLength < 22) {
    throw new Error("Invalid ZIP archive");
  }
  const view = new DataView(data);
  const eocdOffset = findEocdOffset(view, byteLength);
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: missing central directory");
  }

  let totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdSize = view.getUint32(eocdOffset + 12, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  // Resolve ZIP64 EOCD when standard fields overflow.
  if (
    totalEntries === MAX_U16 ||
    cdSize === MAX_U32 ||
    cdOffset === MAX_U32
  ) {
    const locatorPos = eocdOffset - 20;
    if (
      locatorPos >= 0 &&
      view.getUint32(locatorPos, true) === ZIP64_LOCATOR_SIG
    ) {
      const zip64EocdOffset = readUint64AsNumber(view, locatorPos + 8);
      if (
        zip64EocdOffset >= 0 &&
        zip64EocdOffset + 56 <= byteLength &&
        view.getUint32(zip64EocdOffset, true) === ZIP64_EOCD_SIG
      ) {
        if (totalEntries === MAX_U16) {
          totalEntries = readUint64AsNumber(view, zip64EocdOffset + 32);
        }
        if (cdSize === MAX_U32) {
          cdSize = readUint64AsNumber(view, zip64EocdOffset + 40);
        }
        if (cdOffset === MAX_U32) {
          cdOffset = readUint64AsNumber(view, zip64EocdOffset + 48);
        }
      }
    }
  }

  if (totalEntries > maxEntries) {
    throw new PreviewBudgetExceededError(
      "ZIP entry count exceeds preview limit",
    );
  }
  if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > byteLength) {
    throw new Error("Invalid ZIP central directory bounds");
  }

  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let seenEntries = 0;
  let totalUncompressed = 0;

  while (cursor + 46 <= cdEnd) {
    const sig = view.getUint32(cursor, true);
    if (sig !== CD_HEADER_SIG) {
      throw new Error("Invalid ZIP central directory header");
    }
    seenEntries += 1;
    if (seenEntries > maxEntries) {
      throw new PreviewBudgetExceededError(
        "ZIP entry count exceeds preview limit",
      );
    }

    let compressedSize = view.getUint32(cursor + 20, true);
    let uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const nextCursor = cursor + 46 + nameLen + extraLen + commentLen;
    if (nextCursor > cdEnd) {
      throw new Error("Truncated ZIP central directory entry");
    }

    if (uncompressedSize === MAX_U32 || compressedSize === MAX_U32) {
      const z64 = parseZip64Extra(
        view,
        cursor + 46 + nameLen,
        extraLen,
        uncompressedSize === MAX_U32,
        compressedSize === MAX_U32,
      );
      if (z64.uncompressed !== undefined) uncompressedSize = z64.uncompressed;
      if (z64.compressed !== undefined) compressedSize = z64.compressed;
    }

    if (uncompressedSize > maxSingleEntryBytes) {
      throw new PreviewBudgetExceededError(
        "ZIP entry size exceeds preview limit",
      );
    }
    if (
      uncompressedSize >= ratioMinBytes &&
      (compressedSize === 0 ||
        uncompressedSize / compressedSize > maxCompressionRatio)
    ) {
      throw new PreviewBudgetExceededError(
        "ZIP compression ratio exceeds preview limit",
      );
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxTotalBytes) {
      throw new PreviewBudgetExceededError(
        "Total uncompressed size exceeds preview limit",
      );
    }

    cursor = nextCursor;
  }
}
