import { describe, expect, it } from "vitest";
import {
  assertZipUnpackBudget,
  PreviewBudgetExceededError,
} from "./zip-budget";

/**
 * Builds a minimal valid ZIP container whose Central Directory declares the
 * exact entry counts and compressed / uncompressed sizes we want to test —
 * without allocating multi-megabyte buffers in memory.
 */
function buildSyntheticZip(
  entries: { name: string; compressedSize: number; uncompressedSize: number }[],
): ArrayBuffer {
  const encoder = new TextEncoder();
  const cdChunks: Uint8Array[] = [];
  let cdTotalSize = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const header = new Uint8Array(46 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x02014b50, true); // CD signature
    view.setUint16(4, 20, true); // version made by
    view.setUint16(6, 20, true); // version needed
    view.setUint16(10, 8, true); // deflate
    view.setUint32(20, entry.compressedSize, true);
    view.setUint32(24, entry.uncompressedSize, true);
    view.setUint16(28, nameBytes.length, true);
    header.set(nameBytes, 46);
    cdChunks.push(header);
    cdTotalSize += header.length;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // EOCD signature
  eocdView.setUint16(8, Math.min(entries.length, 0xffff), true);
  eocdView.setUint16(10, Math.min(entries.length, 0xffff), true);
  eocdView.setUint32(12, cdTotalSize, true);
  eocdView.setUint32(16, 0, true); // CD offset = 0

  const out = new Uint8Array(cdTotalSize + 22);
  let cursor = 0;
  for (const chunk of cdChunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  out.set(eocd, cursor);
  return out.buffer;
}

describe("zip-budget zero-decompression preflight", () => {
  it("accepts a normal DOCX-like archive within budget", () => {
    const zip = buildSyntheticZip([
      { name: "[Content_Types].xml", compressedSize: 400, uncompressedSize: 1200 },
      { name: "word/document.xml", compressedSize: 45_000, uncompressedSize: 180_000 },
      { name: "word/media/image1.png", compressedSize: 120_000, uncompressedSize: 120_000 },
    ]);
    expect(() => assertZipUnpackBudget(zip)).not.toThrow();
  });

  it("rejects archives exceeding entry count limit", () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({
      name: `word/file-${i}.xml`,
      compressedSize: 100,
      uncompressedSize: 200,
    }));
    const zip = buildSyntheticZip(entries);
    expect(() => assertZipUnpackBudget(zip, { maxEntries: 10 })).toThrow(
      PreviewBudgetExceededError,
    );
  });

  it("rejects archives with a single oversized entry", () => {
    const zip = buildSyntheticZip([
      {
        name: "word/huge.xml",
        compressedSize: 10 * 1024 * 1024,
        uncompressedSize: 40 * 1024 * 1024,
      },
    ]);
    expect(() => assertZipUnpackBudget(zip)).toThrow(PreviewBudgetExceededError);
  });

  it("rejects archives exceeding total uncompressed byte budget", () => {
    const zip = buildSyntheticZip([
      { name: "word/a.xml", compressedSize: 5 * 1024 * 1024, uncompressedSize: 25 * 1024 * 1024 },
      { name: "word/b.xml", compressedSize: 5 * 1024 * 1024, uncompressedSize: 25 * 1024 * 1024 },
      { name: "word/c.xml", compressedSize: 5 * 1024 * 1024, uncompressedSize: 20 * 1024 * 1024 },
    ]);
    expect(() => assertZipUnpackBudget(zip)).toThrow(PreviewBudgetExceededError);
  });

  it("rejects high compression-ratio zip bombs before decompression", () => {
    // 10 MiB uncompressed from 10 KiB compressed (~1024x ratio)
    const zip = buildSyntheticZip([
      {
        name: "word/bomb.xml",
        compressedSize: 10 * 1024,
        uncompressedSize: 10 * 1024 * 1024,
      },
    ]);
    expect(() => assertZipUnpackBudget(zip)).toThrow(PreviewBudgetExceededError);
  });

  it("throws a non-budget error on corrupt / non-ZIP data", () => {
    const garbage = new Uint8Array([1, 2, 3, 4, 5, 6]).buffer;
    expect(() => assertZipUnpackBudget(garbage)).toThrow("Invalid ZIP");
  });
});
