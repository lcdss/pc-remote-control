import { cleanup, signal } from "nsh";
import { loadCoverArt } from "./commands";
import type { Player } from "./types";
import { watch } from "./watch";

/** An address for the player's cover, or null while there is none. */
export function createCoverArt(player: () => Player) {
  const loaded = signal<string | null>(null);

  watch(
    () => (player().artId ? `${player().name} ${player().artId}` : null),
    (image) => {
      if (!image) {
        return;
      }

      let url: string | null = null;
      let isCurrent = true;

      loadCoverArt(player().name)
        .then((blob) => {
          if (isCurrent) {
            url = URL.createObjectURL(blob);
            loaded.set(url);
          }
        })
        // The player goes without art, which isn't worth a message
        .catch(console.error);

      cleanup(() => {
        isCurrent = false;
        loaded.set(null);

        if (url) {
          URL.revokeObjectURL(url);
        }
      });
    },
  );

  return () => player().artUrl ?? loaded();
}
