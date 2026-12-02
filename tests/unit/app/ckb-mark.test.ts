import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CkbAmount, CkbMark } from "~/components/app/ckb-mark";

describe("CkbMark", () => {
  it("is the official Nervos token mark, unmodified, named CKB for screen readers", () => {
    const html = renderToStaticMarkup(createElement(CkbMark));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="CKB"');
    // The two polygons of nervosnetwork/ckb-explorer-frontend public/images/tokens/ckb_token.svg (MIT), not redrawn.
    expect(html).toContain('points="0,0 0,206.3 53.2,206.3 53.2,93.9 93.9,93.9"');
    expect(html).toContain('points="154.5,0 154.5,112.4 113.8,112.4 207.7,206.3 207.7,0"');
    // Black, as published (the brand guide: do not recolour); on a light disc so it shows on the dark UI.
    expect(html).toMatch(/fill="#000"/);
  });

  it("puts the mark after an amount, and keeps the unit in the text for copy, search and screen readers", () => {
    const html = renderToStaticMarkup(createElement(CkbAmount, { value: "10" }));
    expect(html).toContain(">10<");
    expect(html).toContain('aria-label="CKB"');
  });
});
