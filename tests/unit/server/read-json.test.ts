import { describe, expect, it } from "vitest";
import { readJson } from "~/server/http";

const post = (body: BodyInit, headers?: HeadersInit) =>
  new Request("http://localhost/api/x", { method: "POST", body, headers, duplex: "half" } as RequestInit);

const stream = (chunks: number, size: number) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < chunks; i++) c.enqueue(new TextEncoder().encode("x".repeat(size)));
      c.close();
    },
  });

describe("readJson", () => {
  it("reads a JSON body under the limit", async () => {
    await expect(readJson(post('{"a":1}'), 100)).resolves.toEqual({ a: 1 });
  });

  it("refuses a body over the limit with 413, before parsing it", async () => {
    await expect(readJson(post(JSON.stringify({ a: "x".repeat(200) })), 100)).rejects.toMatchObject({ status: 413 });
  });

  it("refuses a streamed body with no content-length once it passes the limit", async () => {
    await expect(readJson(post(stream(10, 50)), 100)).rejects.toMatchObject({ status: 413 });
  });

  it("answers 400 for a body that is not JSON", async () => {
    await expect(readJson(post("not json"), 100)).rejects.toMatchObject({ status: 400 });
  });
});
