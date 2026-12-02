import { describe, expect, it } from "vitest";
import { EMPTY_DRAFT, draftToRequest } from "~/components/requester/fields-draft";

describe("draftToRequest", () => {
  it("sends nothing optional for an untouched form, and the default rules", () => {
    expect(draftToRequest(EMPTY_DRAFT)).toEqual({
      details: { summary: "", category: null, tags: [], organization: "", website: "", guidelinesUrl: "", contact: "", internalNote: "", languages: [], sensitive: false, visibility: "public", closesAt: null, maxBatchesPerWorker: null },
      quality: { qualificationPass: 8, minAccuracy: 0.8, batchMinutes: 30 },
    });
  });

  it("splits tags and languages on commas, reads the close date and the batch cap", () => {
    const r = draftToRequest({ ...EMPTY_DRAFT, tags: "rlhf, chatbots ,", languages: "English, Vietnamese", closesOn: "2026-12-20T18:00", maxBatches: "3", category: "ai-evaluation" });
    expect(r.details.tags).toEqual(["rlhf", "chatbots"]);
    expect(r.details.languages).toEqual(["English", "Vietnamese"]);
    expect(r.details.closesAt).toBe(new Date("2026-12-20T18:00").getTime());
    expect(r.details.maxBatchesPerWorker).toBe(3);
    expect(r.details.category).toBe("ai-evaluation");
  });

  it("leaves a cap that is not a whole number to the server to refuse", () => {
    expect(draftToRequest({ ...EMPTY_DRAFT, maxBatches: "2.5" }).details.maxBatchesPerWorker).toBe(2.5);
    expect(draftToRequest({ ...EMPTY_DRAFT, maxBatches: " " }).details.maxBatchesPerWorker).toBeNull();
  });
});
