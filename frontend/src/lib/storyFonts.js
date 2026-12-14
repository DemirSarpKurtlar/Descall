/**
 * Inter for the story canvas (lib/storyRender.js), loaded before the first frame is drawn:
 * a canvas never waits for a web font, so text drawn before the face is ready comes out in the
 * fallback font and stays that way in the video. The app itself ships Inter only up to 700 and
 * the story needs 800 (the big count, names, titles), so the story has its own family name.
 * Latin, Latin Extended (Turkish, German, Spanish, French, Portuguese) and Cyrillic (Russian).
 */
import latin600 from "@fontsource/inter/files/inter-latin-600-normal.woff2?url";
import latin700 from "@fontsource/inter/files/inter-latin-700-normal.woff2?url";
import latin800 from "@fontsource/inter/files/inter-latin-800-normal.woff2?url";
import ext600 from "@fontsource/inter/files/inter-latin-ext-600-normal.woff2?url";
import ext700 from "@fontsource/inter/files/inter-latin-ext-700-normal.woff2?url";
import ext800 from "@fontsource/inter/files/inter-latin-ext-800-normal.woff2?url";
import cyr600 from "@fontsource/inter/files/inter-cyrillic-600-normal.woff2?url";
import cyr700 from "@fontsource/inter/files/inter-cyrillic-700-normal.woff2?url";
import cyr800 from "@fontsource/inter/files/inter-cyrillic-800-normal.woff2?url";

export const STORY_FONT = "DescallStory";
export const STORY_FONT_STACK = `${STORY_FONT}, Inter, "Segoe UI", system-ui, sans-serif`;

const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const EXT = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";
const CYR = "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116";

const FACES = [
  [latin600, "600", LATIN], [latin700, "700", LATIN], [latin800, "800", LATIN],
  [ext600, "600", EXT], [ext700, "700", EXT], [ext800, "800", EXT],
  [cyr600, "600", CYR], [cyr700, "700", CYR], [cyr800, "800", CYR],
];

let ready = null;

/** Resolves once every face is in document.fonts (never rejects: a failed face = fallback font). */
export function loadStoryFonts() {
  if (ready) return ready;
  if (typeof document === "undefined" || typeof FontFace === "undefined" || !document.fonts) {
    ready = Promise.resolve(false);
    return ready;
  }
  ready = Promise.all(FACES.map(async ([url, weight, range]) => {
    try {
      const face = new FontFace(STORY_FONT, `url(${url}) format("woff2")`, { weight, style: "normal", unicodeRange: range, display: "block" });
      await face.load();
      document.fonts.add(face);
      return true;
    } catch {
      return false;
    }
  })).then((r) => r.every(Boolean));
  return ready;
}
