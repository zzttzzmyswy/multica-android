import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  arrayBufferToBase64,
  buildDocxPreviewDocument,
  DOCX_FRAME_CSP,
  isSafeDocxExternalHref,
  parseDocxPreviewMessage,
} from "./docx-preview-doc";

describe("docx-preview-doc", () => {
  it("enforces strict frame CSP, scriptless sandbox, and offline local bundles", () => {
    expect(DOCX_FRAME_CSP).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    );

    const html = buildDocxPreviewDocument("UEsDBAoAAAAAA", { dark: false });
    expect(html).toContain(DOCX_FRAME_CSP);
    expect(html).toContain('sandbox="allow-same-origin"');
    expect(html).not.toContain("allow-scripts");
    expect(html).toContain('<script src="jszip.min.js"></script>');
    expect(html).toContain('<script src="docx-preview.min.js"></script>');
    expect(html).toContain("renderAltChunks: false");
    expect(html).toContain("renderComments: false");
    expect(html).toContain("renderChanges: false");
    expect(html).toContain("useBase64URL: true");
    expect(html).toContain("breakPages: true");
    expect(html).toContain("ignoreLastRenderedPageBreak: false");
    // No external CDN URLs.
    expect(html).not.toMatch(/https?:\/\/(?:cdn|unpkg|jsdelivr)/i);
  });

  it("parses bridge messages and enforces safe external link allowlist", () => {
    expect(
      parseDocxPreviewMessage(
        JSON.stringify({ type: "ready", width: 816, height: 1056, pageCount: 3 }),
      ),
    ).toEqual({ type: "ready", width: 816, height: 1056, pageCount: 3 });

    expect(
      parseDocxPreviewMessage(
        JSON.stringify({ type: "error", message: "corrupt" }),
      ),
    ).toEqual({ type: "error", message: "corrupt" });

    expect(
      parseDocxPreviewMessage(
        JSON.stringify({ type: "link", href: "https://multica.ai/docs" }),
      ),
    ).toEqual({ type: "link", href: "https://multica.ai/docs" });

    expect(
      parseDocxPreviewMessage(
        JSON.stringify({ type: "link", href: "mailto:hi@multica.ai" }),
      ),
    ).toEqual({ type: "link", href: "mailto:hi@multica.ai" });

    // Unsafe schemes must be dropped.
    expect(
      parseDocxPreviewMessage(
        JSON.stringify({ type: "link", href: "javascript:alert(1)" }),
      ),
    ).toBeNull();
    expect(
      parseDocxPreviewMessage(
        JSON.stringify({ type: "link", href: "file:///etc/passwd" }),
      ),
    ).toBeNull();
    expect(isSafeDocxExternalHref("data:text/html,hi")).toBe(false);
    expect(parseDocxPreviewMessage("not-json")).toBeNull();
  });

  it("encodes ArrayBuffer to base64 accurately", () => {
    const bytes = new TextEncoder().encode("PK\x03\x04hello-docx");
    const b64 = arrayBufferToBase64(bytes.buffer);
    expect(Buffer.from(b64, "base64").toString("utf8")).toBe(
      "PK\x03\x04hello-docx",
    );
  });

  it("registers with-docx-asset.js plugin in app.config.ts for offline Android builds", () => {
    const appConfig = readFileSync(
      path.resolve(__dirname, "../../app.config.ts"),
      "utf8",
    );
    const plugin = readFileSync(
      path.resolve(__dirname, "../../plugins/with-docx-asset.js"),
      "utf8",
    );
    expect(appConfig).toContain("./plugins/with-docx-asset.js");
    expect(plugin).toContain("jszip.min.js");
    expect(plugin).toContain("docx-preview.min.js");
  });
});
