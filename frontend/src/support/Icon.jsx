// Phosphor icons for the help center, drawn from generated path data
// (scripts/gen-support-icons.mjs) so the site never loads the whole icon package.
import { createElement } from "react";
import { ICONS } from "./icons.generated.js";

export default function Icon({ name, size = 20, className = "", label }) {
  const nodes = ICONS[name];
  if (!nodes) return null;
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": "true", focusable: "false" };
  return (
    <svg className={`sup-ic ${className}`.trim()} width={size} height={size} viewBox="0 0 256 256" fill="currentColor" {...a11y}>
      {nodes.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}
