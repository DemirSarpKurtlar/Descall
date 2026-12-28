"use strict";

/**
 * Require first in tests that expect the first set rotation period (not a test file itself).
 * The rotation counts real 21-day periods from 7 Dec 2026 (lib/shop2/rotation.js ANCHOR_DAY), so
 * tests written for period 1 broke on 28 Dec 2026, when period 2 began. The clock starts inside
 * period 1 and keeps running, so undo windows and timeouts behave as usual.
 */

const RealDate = Date;
const offset = RealDate.UTC(2026, 11, 22, 12) - RealDate.now();

global.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + offset);
  }

  static now() {
    return RealDate.now() + offset;
  }
};
