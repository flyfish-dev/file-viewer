import { afterEach, describe, expect, it, vi } from "vitest";
import { PresentationParts } from "../packages/renderers/pptx/src/engine/support/package-parts";
import { createRenderContext } from "../packages/renderers/pptx/src/engine/support/render-context";
import { processSingleSlide } from "../packages/renderers/pptx/src/engine/support/vendor";
import {
  guide,
  roundedRectangleFixture,
} from "./fixtures/pptx-rounded-rectangle.mjs";

async function renderPath(width: number, height: number, adjustment = "") {
  vi.stubGlobal("self", { postMessage() {} });
  const parts = new PresentationParts(
    roundedRectangleFixture([{ width, height, adjustment, x: 0, y: 0 }]),
  );
  await parts.slideOrder();
  const deck = await createRenderContext(parts);
  const { html } = await processSingleSlide(deck, "ppt/slides/slide1.xml", 0);
  return /<path\b[^>]*\bd='([^']+)'/.exec(html)?.[1];
}

afterEach(() => vi.unstubAllGlobals());

describe("PPTX DrawingML roundRect", () => {
  it("keeps the rounded ends of a 400 × 12 progress bar at radius 6", async () => {
    expect(await renderPath(400, 12, guide("adj", 50000))).toBe(
      "M6,0 H394 A6,6 0 0 1 400,6 V6 A6,6 0 0 1 394,12 H6 A6,6 0 0 1 0,6 V6 A6,6 0 0 1 6,0 Z",
    );
  });

  it("uses the default radius on the short side of a tall container", async () => {
    const path = await renderPath(60, 180);
    expect(path).toMatch(
      /^M10\.0002,0 H49\.9998 A10\.0002,10\.0002 0 0 1 60,10\.0002 /,
    );
    expect(path).toContain(",180");
  });

  it("selects adj by name, not by its position among the guides", async () => {
    const path = await renderPath(
      320,
      48,
      guide("other", 30000) + guide("adj", 10000),
    );
    expect(path).toMatch(/^M4\.8,0 H315\.2 A4\.8,4\.8 /);
  });

  it.each([-1, 0])(
    "draws square corners when adj is %s",
    async (adjustment) => {
      expect(await renderPath(120, 24, guide("adj", adjustment))).toBe(
        "M0,0 H120 V24 H0 Z",
      );
    },
  );

  it("clamps adj to half the short side", async () => {
    expect(await renderPath(120, 24, guide("adj", 80000))).toMatch(
      /^M12,0 H108 A12,12 /,
    );
  });
});
