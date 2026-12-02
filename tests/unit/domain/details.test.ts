import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "~/server/domain/config";
import { EMPTY_DETAILS, publicDetails, readDetails, validDetails, validSettings } from "~/server/domain/details";

const NOW = Date.UTC(2026, 11, 2);
const HOUR = 3_600_000;

describe("validDetails", () => {
  it("gives defaults for an empty form", () => {
    expect(validDetails({}, NOW)).toEqual(EMPTY_DETAILS);
    expect(EMPTY_DETAILS).toMatchObject({ visibility: "public", sensitive: false, closesAt: null, maxBatchesPerWorker: null, tags: [], languages: [] });
  });

  it("trims text, drops empty and duplicate tags and languages, and keeps at most 5", () => {
    const d = validDetails({ summary: "  Rate answers  ", tags: [" rlhf ", "rlhf", "", "a", "b", "c", "d", "e"], languages: ["English", " english ", "Vietnamese"] }, NOW);
    expect(d.summary).toBe("Rate answers");
    expect(d.tags).toEqual(["rlhf", "a", "b", "c", "d"]);
    expect(d.languages).toEqual(["English", "Vietnamese"]);
  });

  it("accepts only https links", () => {
    expect(validDetails({ website: "https://texlabs.org" }, NOW).website).toBe("https://texlabs.org/");
    expect(() => validDetails({ website: "http://texlabs.org" }, NOW)).toThrow(/https/);
    expect(() => validDetails({ guidelinesUrl: "javascript:alert(1)" }, NOW)).toThrow(/https/);
  });

  it("takes a close date between an hour and a year ahead", () => {
    expect(validDetails({ closesAt: NOW + 2 * HOUR }, NOW).closesAt).toBe(NOW + 2 * HOUR);
    expect(() => validDetails({ closesAt: NOW + 10 * 60_000 }, NOW)).toThrow(/at least an hour/);
    expect(() => validDetails({ closesAt: NOW + 400 * 24 * HOUR }, NOW)).toThrow(/within a year/);
  });

  it("takes a batch cap of 1 to 1000, and a known category and visibility", () => {
    expect(validDetails({ maxBatchesPerWorker: 3 }, NOW).maxBatchesPerWorker).toBe(3);
    expect(() => validDetails({ maxBatchesPerWorker: 0 }, NOW)).toThrow(/1 to 1000/);
    expect(() => validDetails({ category: "lottery" as never }, NOW)).toThrow(/category/);
    expect(validDetails({ visibility: "unlisted" }, NOW).visibility).toBe("unlisted");
  });

  it("refuses text that is too long", () => {
    expect(() => validDetails({ summary: "x".repeat(161) }, NOW)).toThrow(/160/);
    expect(() => validDetails({ internalNote: "x".repeat(501) }, NOW)).toThrow(/500/);
  });
});

describe("readDetails and publicDetails", () => {
  it("reads defaults for a project made before the field existed, and hides the internal note from workers", () => {
    expect(readDetails(null)).toEqual(EMPTY_DETAILS);
    const d = { ...EMPTY_DETAILS, internalNote: "PO 42", organization: "Open Lab" };
    expect(publicDetails(d)).not.toHaveProperty("internalNote");
    expect(publicDetails(d).organization).toBe("Open Lab");
  });
});

describe("validSettings", () => {
  it("lets the requester set the pass mark, the minimum accuracy and the time per batch, within bounds", () => {
    const s = validSettings({ qualificationPass: 9, minAccuracy: 0.85, batchMinutes: 60 });
    expect(s).toMatchObject({ qualificationPass: 9, minAccuracy: 0.85, batchTtlMs: 60 * 60_000 });
    expect(validSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(() => validSettings({ qualificationPass: 5 })).toThrow(/6 to 10/);
    expect(() => validSettings({ minAccuracy: 0.95 })).toThrow(/60% to 90%/);
    expect(() => validSettings({ batchMinutes: 5 })).toThrow(/15 to 120/);
  });
});
