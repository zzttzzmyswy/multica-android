import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ATTACHMENT_PRESIGN_UNSUPPORTED_CODE } from "@/lib/direct-upload";

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

vi.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    exists = false;
    size = 0;
    constructor(uri: string) {
      this.uri = uri;
    }
  },
  Paths: { document: { uri: "file:///doc" } },
}));

vi.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: vi.fn(),
  uploadAsync: vi.fn(),
  FileSystemUploadType: { BINARY_CONTENT: 0 },
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

type ApiModule = typeof import("./api");
let apiModule: ApiModule;
let api: ApiModule["api"];

const SECRET_SIGNED_URL =
  "https://bucket.example.com/staging/att-1?X-Amz-Signature=SUPER_SECRET_SIG";

const SAMPLE_ATTACHMENT = {
  id: "att-1",
  workspace_id: "ws-1",
  issue_id: null,
  comment_id: null,
  chat_session_id: "chat-1",
  chat_message_id: null,
  uploader_type: "member",
  uploader_id: "u-1",
  filename: "report.pdf",
  url: "mc://file/att-1",
  download_url: "/api/attachments/att-1/download",
  markdown_url: "mc://file/att-1",
  content_type: "application/pdf",
  size_bytes: 1234,
  created_at: "2026-12-30T00:00:00Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeAll(async () => {
  apiModule = await import("./api");
  api = apiModule.api;
});

beforeEach(() => {
  vi.restoreAllMocks();
  api.setToken("secret-api-token");
  api.setDirectUploadPutTransport(null);
  api.setDirectUploadSizeProbe(null);
});

afterEach(() => {
  api.setDirectUploadPutTransport(null);
  api.setDirectUploadSizeProbe(null);
  vi.useRealTimers();
});

describe("ApiClient.uploadFile direct presign → PUT → complete flow", () => {
  it("completes presign → PUT (header isolated) → complete and forwards chatSessionId", async () => {
    const putSpy = vi.fn().mockResolvedValue({ status: 200 });
    api.setDirectUploadPutTransport(putSpy);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          attachment_id: "att-1",
          upload_url: SECRET_SIGNED_URL,
          method: "PUT",
          headers: {
            "Content-Type": "application/pdf",
            "Content-Length": "1234",
            Host: "bucket.example.com",
            Authorization: "Bearer should-be-stripped",
            "x-amz-meta-test": "1",
          },
          expires_in: 300,
        }),
      )
      .mockResolvedValueOnce(jsonResponse(SAMPLE_ATTACHMENT));

    const result = await api.uploadFile(
      {
        uri: "file:///tmp/report.pdf",
        name: "report.pdf",
        type: "application/pdf",
        size: 1234,
      },
      { chatSessionId: "chat-1" },
    );

    expect(result.id).toBe("att-1");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://api.test/api/attachments/presign-upload",
    );
    const presignBody = JSON.parse(
      String((fetchSpy.mock.calls[0]?.[1] as RequestInit).body),
    );
    expect(presignBody).toEqual({
      filename: "report.pdf",
      content_type: "application/pdf",
      size_bytes: 1234,
      chat_session_id: "chat-1",
    });

    expect(putSpy).toHaveBeenCalledTimes(1);
    const putArgs = putSpy.mock.calls[0]?.[0];
    expect(putArgs.uploadUrl).toBe(SECRET_SIGNED_URL);
    expect(putArgs.fileUri).toBe("file:///tmp/report.pdf");
    expect(putArgs.headers).toEqual({
      "Content-Type": "application/pdf",
      "x-amz-meta-test": "1",
    });
    expect(putArgs.headers["Authorization"]).toBeUndefined();
    expect(putArgs.headers["Content-Length"]).toBeUndefined();
    expect(putArgs.headers["Host"]).toBeUndefined();
    expect(putArgs.headers["X-Workspace-Slug"]).toBeUndefined();

    expect(String(fetchSpy.mock.calls[1]?.[0])).toBe(
      "https://api.test/api/attachments/att-1/complete-upload",
    );
  });

  it("falls back to multipart on 404, 405, and 501 attachment_presign_unsupported (including 0-byte files)", async () => {
    const putSpy = vi.fn();
    api.setDirectUploadPutTransport(putSpy);

    for (const [status, body] of [
      [404, { message: "not found" }],
      [405, { message: "method not allowed" }],
      [501, { code: ATTACHMENT_PRESIGN_UNSUPPORTED_CODE, message: "zero-byte" }],
    ] as const) {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(jsonResponse(body, status))
        .mockResolvedValueOnce(jsonResponse(SAMPLE_ATTACHMENT));

      const res = await api.uploadFile(
        {
          uri: "file:///tmp/empty.txt",
          name: "empty.txt",
          type: "text/plain",
          size: 0,
        },
        { chatSessionId: "chat-1" },
      );

      expect(res.id).toBe("att-1");
      expect(putSpy).not.toHaveBeenCalled();
      expect(String(fetchSpy.mock.calls[1]?.[0])).toBe(
        "https://api.test/api/upload-file",
      );
      const formData = (fetchSpy.mock.calls[1]?.[1] as RequestInit)
        .body as FormData;
      expect(formData.get("chat_session_id")).toBe("chat-1");
      fetchSpy.mockRestore();
    }
  });

  it("falls back directly to multipart when file size cannot be determined for virtual URI", async () => {
    const putSpy = vi.fn();
    api.setDirectUploadPutTransport(putSpy);
    api.setDirectUploadSizeProbe(() => null);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(SAMPLE_ATTACHMENT));

    const res = await api.uploadFile({
      uri: "content://media/external/file/99",
      name: "photo.jpg",
      type: "image/jpeg",
    });

    expect(res.id).toBe("att-1");
    expect(putSpy).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(
      "https://api.test/api/upload-file",
    );
  });

  it("never falls back on 401, 403, 500, or 501 without unsupported code", async () => {
    const putSpy = vi.fn();
    api.setDirectUploadPutTransport(putSpy);

    for (const [status, body] of [
      [401, { message: "unauthorized" }],
      [403, { message: "forbidden" }],
      [500, { message: "internal error" }],
      [501, { code: "different_error", message: "other" }],
    ] as const) {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(jsonResponse(body, status));

      await expect(
        api.uploadFile({
          uri: "file:///tmp/a.bin",
          name: "a.bin",
          type: "application/octet-stream",
          size: 100,
        }),
      ).rejects.toMatchObject({ status });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(putSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();
    }
  });

  it("never falls back or leaks signed upload_url when PUT fails or returns non-2xx", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    api.setDirectUploadPutTransport(
      vi.fn().mockRejectedValue(new Error(`Network error for ${SECRET_SIGNED_URL}`)),
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        attachment_id: "att-1",
        upload_url: SECRET_SIGNED_URL,
        method: "PUT",
        headers: {},
      }),
    );

    let thrown: unknown;
    try {
      await api.uploadFile({
        uri: "file:///tmp/a.bin",
        name: "a.bin",
        type: "application/octet-stream",
        size: 100,
      });
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).not.toContain("SUPER_SECRET_SIG");
    expect((thrown as Error).message).not.toContain(SECRET_SIGNED_URL);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const allLogs = JSON.stringify([
      ...errSpy.mock.calls,
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
    ]);
    expect(allLogs).not.toContain("SUPER_SECRET_SIG");
    expect(allLogs).not.toContain(SECRET_SIGNED_URL);

    // Non-2xx PUT status also does not leak URL or fall back to multipart.
    api.setDirectUploadPutTransport(vi.fn().mockResolvedValue({ status: 403 }));
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        attachment_id: "att-1",
        upload_url: SECRET_SIGNED_URL,
        method: "PUT",
        headers: {},
      }),
    );

    await expect(
      api.uploadFile({
        uri: "file:///tmp/a.bin",
        name: "a.bin",
        type: "application/octet-stream",
        size: 100,
      }),
    ).rejects.toThrow("Upload to storage failed: 403");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("retries complete-upload on 5xx and network errors up to 3 times, never retries 4xx", async () => {
    vi.useFakeTimers();
    api.setDirectUploadPutTransport(vi.fn().mockResolvedValue({ status: 200 }));

    // 503 → network failure → 200 succeeds on attempt 3 without restarting presign/PUT.
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          attachment_id: "att-1",
          upload_url: SECRET_SIGNED_URL,
          method: "PUT",
          headers: {},
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ message: "unavailable" }, 503))
      .mockRejectedValueOnce(new TypeError("socket hang up"))
      .mockResolvedValueOnce(jsonResponse(SAMPLE_ATTACHMENT));

    const promise = api.uploadFile({
      uri: "file:///tmp/a.bin",
      name: "a.bin",
      type: "application/octet-stream",
      size: 100,
    });
    await vi.runAllTimersAsync();
    const res = await promise;
    expect(res.id).toBe("att-1");
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    // 4xx on complete-upload fails immediately without retry and without multipart fallback.
    fetchSpy.mockReset();
    fetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          attachment_id: "att-2",
          upload_url: SECRET_SIGNED_URL,
          method: "PUT",
          headers: {},
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ message: "session expired" }, 410));

    await expect(
      api.uploadFile({
        uri: "file:///tmp/a.bin",
        name: "a.bin",
        type: "application/octet-stream",
        size: 100,
      }),
    ).rejects.toMatchObject({ status: 410 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
