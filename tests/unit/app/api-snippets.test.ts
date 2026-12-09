import { describe, expect, it } from "vitest";
import { snippet } from "~/components/developers/snippets";
import { GROUPS, type Endpoint } from "~/components/developers/spec";

const ORIGIN = "https://taskfiber.texlabs.org";
const all = GROUPS.flatMap((g) => g.endpoints);
const byId = (id: string) => all.find((e) => e.id === id) as Endpoint;

describe("API reference samples", () => {
  it("has a unique id for every endpoint, an example path under /api, and a documented method", () => {
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
    for (const e of all) {
      expect(e.example.path.startsWith("/api/")).toBe(true);
      expect(["GET", "POST", "PUT", "DELETE"]).toContain(e.method);
    }
  });

  it("writes a JSON POST in cURL with the key, the content type and the body", () => {
    const s = snippet("curl", byId("review-item"), ORIGIN);
    expect(s).toBe(
      `curl -X POST ${ORIGIN}/api/items/itm_q2w8/review \\\n  -H "Authorization: Bearer $TF_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "label": "neutral"\n  }'`,
    );
  });

  it("leaves the key out of a public endpoint, and the method out of a GET", () => {
    expect(snippet("curl", byId("platform"), ORIGIN)).toBe(`curl ${ORIGIN}/api/platform`);
    expect(snippet("node", byId("platform"), ORIGIN)).toBe(`const res = await fetch("${ORIGIN}/api/platform");\nconsole.log(await res.json());`);
    expect(snippet("python", byId("platform"), ORIGIN)).toBe(`import requests\n\nres = requests.get(\n    "${ORIGIN}/api/platform",\n)\nprint(res.json())`);
  });

  it("writes the body as a Python literal (True/False/None) and as JSON for Node", () => {
    const ep: Endpoint = { ...byId("review-item"), example: { path: "/api/x", body: { a: true, b: null, c: [1, "x"] } } };
    const py = snippet("python", ep, ORIGIN);
    expect(py).toContain(`"a": True`);
    expect(py).toContain(`"b": None`);
    expect(py).toContain(`os.environ['TF_KEY']`);
    const node = snippet("node", ep, ORIGIN);
    expect(node).toContain(`method: "POST"`);
    expect(node).toContain(`"Content-Type": "application/json"`);
    expect(node).toContain(`"a": true`);
  });

  it("uploads files as multipart in all three languages", () => {
    const ep = byId("upload-images");
    expect(snippet("curl", ep, ORIGIN)).toContain(`-F "files=@cat.jpg"`);
    expect(snippet("node", ep, ORIGIN)).toContain(`form.append("files", await openAsBlob("cat.jpg"), "cat.jpg")`);
    expect(snippet("python", ep, ORIGIN)).toContain(`files={"files": open("cat.jpg", "rb")}`);
    expect(snippet("curl", ep, ORIGIN)).not.toContain("Content-Type");
  });
});
