"use strict";

/** Chat game engines by kind (pure, see ./common.js). */

const ENGINES = Object.freeze({
  xox: require("./xox"),
  c4: require("./connect4"),
  words: require("./wordchain"),
  quiz: require("./quiz"),
});

module.exports = { ENGINES, KINDS: Object.freeze(Object.keys(ENGINES)) };
