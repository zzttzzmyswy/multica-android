import { describe, expect, it } from "vitest";
import { ApiError } from "@/data/api-error";
import {
  ATTACHMENT_PRESIGN_UNSUPPORTED_CODE,
  delayAbortable,
  directUploadFallsBack,
  filterPresignPutHeaders,
  isCompleteUploadRetryable,
  resolveUploadSizeBytes,
  validatePresignUploadResponse,
} from "./direct-upload";

describe("directUploadFallsBack", () => {
  it("falls back only on 404, 405, or 501 with attachment_presign_unsupported", () => {
    expect(directUploadFallsBack(404, undefined)).toBe(true);
    expect(directUploadFallsBack(405, { message: "method not allowed" })).toBe(true);
    expect(
      directUploadFallsBack(501, { code: ATTACHMENT_PRESIGN_UNSUPPORTED_CODE }),
    ).toBe(true);
  });

  it("never falls back on 401/403/400/5xx or 501 without the stable code", () => {
    expect(directUploadFallsBack(400, { code: ATTACHMENT_PRESIGN_UNSUPPORTED_CODE })).toBe(false);
    expect(directUploadFallsBack(401, undefined)).toBe(false);
    expect(directUploadFallsBack(403, undefined)).toBe(false);
    expect(directUploadFallsBack(500, { code: ATTACHMENT_PRESIGN_UNSUPPORTED_CODE })).toBe(false);
    expect(directUploadFallsBack(502, undefined)).toBe(false);
    expect(directUploadFallsBack(503, undefined)).toBe(false);
    expect(directUploadFallsBack(501, undefined)).toBe(false);
    expect(directUploadFallsBack(501, { code: "other_error" })).toBe(false);
  });
});

describe("filterPresignPutHeaders", () => {
  it("strips Content-Length, Host, Authorization, Cookie, and X-Workspace-Slug case-insensitively", () => {
    const filtered = filterPresignPutHeaders({
      "Content-Type": "image/png",
      "Content-Length": "4096",
      "content-length": "4096",
      Host: "bucket.s3.amazonaws.com",
      host: "bucket.s3.amazonaws.com",
      Authorization: "Bearer secret",
      cookie: "session=abc",
      "X-Workspace-Slug": "acme",
      "x-amz-acl": "private",
    });
    expect(filtered).toEqual({
      "Content-Type": "image/png",
      "x-amz-acl": "private",
    });
  });
});

describe("validatePresignUploadResponse", () => {
  it("accepts a valid PUT presign response", () => {
    const res = validatePresignUploadResponse({
      attachment_id: "att-1",
      upload_url: "https://storage.example.com/obj?X-Amz-Signature=secret123",
      method: "put",
      headers: { "Content-Type": "application/pdf" },
      expires_in: 300,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.attachment_id).toBe("att-1");
    }
  });

  it("rejects malformed responses without leaking upload_url in error message or issues", () => {
    const secretUrl =
      "https://storage.example.com/bucket/key?X-Amz-Signature=TOP_SECRET_CREDENTIAL";
    const res = validatePresignUploadResponse({
      attachment_id: "",
      upload_url: secretUrl,
      method: "PUT",
      headers: "not-a-map",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.message).not.toContain(secretUrl);
      expect(res.message).not.toContain("TOP_SECRET_CREDENTIAL");
      expect(JSON.stringify(res.issues)).not.toContain("TOP_SECRET_CREDENTIAL");
      expect(res.issues.length).toBeGreaterThan(0);
    }
  });

  it("rejects relative upload_url and non-PUT methods", () => {
    const rel = validatePresignUploadResponse({
      attachment_id: "att-1",
      upload_url: "/api/upload-file",
      method: "PUT",
      headers: {},
    });
    expect(rel.ok).toBe(false);

    const post = validatePresignUploadResponse({
      attachment_id: "att-1",
      upload_url: "https://storage.example.com/obj?sig=secret",
      method: "POST",
      headers: {},
    });
    expect(post.ok).toBe(false);
    if (!post.ok) {
      expect(post.message).toContain("POST");
      expect(post.message).not.toContain("sig=secret");
    }
  });
});

describe("resolveUploadSizeBytes", () => {
  it("prefers explicit non-negative asset size including zero", () => {
    expect(resolveUploadSizeBytes(1024, () => 9999)).toBe(1024);
    expect(resolveUploadSizeBytes(0, () => 9999)).toBe(0);
  });

  it("falls back to probe when asset size is absent or invalid, else returns null", () => {
    expect(resolveUploadSizeBytes(undefined, () => 2048)).toBe(2048);
    expect(resolveUploadSizeBytes(-1, () => 512)).toBe(512);
    expect(resolveUploadSizeBytes(undefined, () => null)).toBeNull();
    expect(
      resolveUploadSizeBytes(undefined, () => {
        throw new Error("content:// unreadable");
      }),
    ).toBeNull();
  });
});

describe("isCompleteUploadRetryable", () => {
  it("retries network errors, status 0 ApiError, and 5xx; never retries 4xx", () => {
    expect(isCompleteUploadRetryable(new TypeError("network"))).toBe(true);
    expect(isCompleteUploadRetryable(new ApiError("Network", 0, undefined))).toBe(true);
    expect(isCompleteUploadRetryable(new ApiError("Bad Gateway", 502, undefined))).toBe(true);
    expect(isCompleteUploadRetryable(new ApiError("Bad Request", 400, undefined))).toBe(false);
    expect(isCompleteUploadRetryable(new ApiError("Not Found", 404, undefined))).toBe(false);
    expect(isCompleteUploadRetryable(new ApiError("Gone", 410, undefined))).toBe(false);
  });
});

describe("delayAbortable", () => {
  it("rejects immediately with AbortError when signal aborts", async () => {
    const controller = new AbortController();
    const pending = delayAbortable(5000, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
