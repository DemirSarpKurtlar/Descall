/** Game tile (draft A): the coloured square with the game's icon (card, "/oyun" list, picker). */
import { Grid, Circle, TextAa, CircleHelp } from "../../ui/Icon";

export function GameTile({ kind, size = "m" }) {
  const cls = kind === "c4" ? " c" : kind === "words" ? " w" : kind === "quiz" ? " q" : "";
  const Ico = kind === "c4" ? Circle : kind === "words" ? TextAa : kind === "quiz" ? CircleHelp : Grid;
  const bold = kind === "xox" || kind === "c4";
  return (
    <span className={`cgm-tile${cls} is-${size}`} aria-hidden="true">
      <Ico weight={bold ? "bold" : "regular"} />
    </span>
  );
}
