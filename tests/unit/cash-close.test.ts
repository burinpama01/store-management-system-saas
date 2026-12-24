import { describe, expect, it } from "vitest";
import { checkCashClose } from "@/modules/pos/cash-close";

describe("checkCashClose", () => {
  it.each([
    [800, 800, 0, false, false],
    [0.1 + 0.2, 0.3, 0, false, false],
    [799.99, 800, -0.01, true, false],
    [899.99, 800, 99.99, true, false],
    [900, 800, 100, true, true],
    [700, 800, -100, true, true],
  ])("counted %d expected %d", (counted, expected, variance, needsConfirm, needsNote) => {
    expect(checkCashClose(counted, expected)).toEqual({ variance, needsConfirm, needsNote });
  });
});
