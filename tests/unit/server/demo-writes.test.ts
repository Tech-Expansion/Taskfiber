import { describe, expect, it } from "vitest";
import { demoMayWrite } from "~/server/http";

describe("demoMayWrite", () => {
  it("lets the shared demo session sign out, start an account of its own, and sign in to the operator view", () => {
    expect(demoMayWrite("/api/session")).toBe(true);
    // The operator view has its own token; a judge who opened the demo must still be able to sign in to it.
    expect(demoMayWrite("/api/admin/session")).toBe(true);
  });

  it("blocks every write that would change the shared demo", () => {
    expect(demoMayWrite("/api/projects/prj_x/close")).toBe(false);
    expect(demoMayWrite("/api/projects/prj_x/topup")).toBe(false);
    expect(demoMayWrite("/api/node")).toBe(false);
    expect(demoMayWrite("/api/sessionx")).toBe(false);
  });
});
