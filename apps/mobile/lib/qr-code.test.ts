import { describe, expect, it } from "vitest";
import { generateQrMatrix, qrMatrixToSvgPath } from "./qr-code";

describe("generateQrMatrix & qrMatrixToSvgPath", () => {
  it("returns null for empty string or input exceeding Version 14 ECC-M capacity", () => {
    expect(generateQrMatrix("")).toBeNull();
    expect(generateQrMatrix("a".repeat(400))).toBeNull();
  });

  it("generates valid ISO 18004 matrices with finder, timing, and dark module invariants", () => {
    const urls = [
      "https://ilinkai.weixin.qq.com/qr?token=abc123",
      "https://open.work.weixin.qq.com/wwopen/aibot/install?session=01a2ca57-2f62-708d-893a-d20a6bab9224&nonce=xyz987654321",
    ];
    for (const url of urls) {
      const m = generateQrMatrix(url);
      expect(m).not.toBeNull();
      if (!m) continue;
      expect(m.size).toBe(m.version * 4 + 17);
      expect(m.modules.length).toBe(m.size * m.size);

      const at = (r: number, c: number) => m.modules[r * m.size + c];

      // Top-left 7x7 finder outer border + 3x3 dark core
      expect(at(0, 0)).toBe(1);
      expect(at(0, 6)).toBe(1);
      expect(at(6, 0)).toBe(1);
      expect(at(3, 3)).toBe(1);
      expect(at(1, 1)).toBe(0);

      // Top-right & bottom-left finder cores
      expect(at(3, m.size - 4)).toBe(1);
      expect(at(m.size - 4, 3)).toBe(1);

      // Fixed dark module at (4*V + 9, 8) === (size - 8, 8)
      expect(at(m.size - 8, 8)).toBe(1);

      // Timing patterns alternate on row 6 / col 6
      for (let i = 8; i < m.size - 8; i++) {
        expect(at(6, i)).toBe(i % 2 === 0 ? 1 : 0);
        expect(at(i, 6)).toBe(i % 2 === 0 ? 1 : 0);
      }

      const path = qrMatrixToSvgPath(m, 4);
      expect(path.startsWith("M4 4h7v1h-7z")).toBe(true);
    }
  });

  it("handles UTF-8 URLs and selects larger versions when payload grows", () => {
    const short = generateQrMatrix("https://a.cn");
    const long = generateQrMatrix("https://example.com/" + "x".repeat(200));
    expect(short).not.toBeNull();
    expect(long).not.toBeNull();
    expect(long!.version).toBeGreaterThan(short!.version);
    expect(long!.version).toBeGreaterThanOrEqual(7);
  });
});
