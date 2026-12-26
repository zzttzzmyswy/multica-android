import { describe, expect, it } from "vitest";
import {
  docContentTooLong,
  isDocNotFound,
  isDocRevisionConflict,
} from "./errors";

describe("docs error classifiers", () => {
  it("classifies 404 not found", () => {
    expect(isDocNotFound({ status: 404 })).toBe(true);
    expect(isDocNotFound({ status: 500 })).toBe(false);
    expect(isDocNotFound(null)).toBe(false);
  });

  it("classifies 409 revision_conflict and doc_merge_conflict only", () => {
    expect(
      isDocRevisionConflict({ status: 409, body: { code: "revision_conflict" } }),
    ).toBe(true);
    expect(
      isDocRevisionConflict({
        status: 409,
        body: { code: "doc_merge_conflict" },
      }),
    ).toBe(true);
    expect(
      isDocRevisionConflict({ status: 409, body: { code: "other_conflict" } }),
    ).toBe(false);
    expect(
      isDocRevisionConflict({ status: 500, body: { code: "revision_conflict" } }),
    ).toBe(false);
  });

  it("extracts character limits from 413 field_too_long", () => {
    expect(
      docContentTooLong({
        status: 413,
        body: { code: "field_too_long", max_chars: 200000, actual_chars: 210000 },
      }),
    ).toEqual({ max: 200000, actual: 210000 });
    expect(
      docContentTooLong({
        status: 413,
        body: { code: "field_too_long", max_chars: 200000 },
      }),
    ).toEqual({ max: 200000 });
    expect(docContentTooLong({ status: 413, body: { code: "other" } })).toBeNull();
  });
});
