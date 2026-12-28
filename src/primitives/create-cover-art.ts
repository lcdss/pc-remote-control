import { createEffect, createMemo, createSignal } from "solid-js";
import { loadCoverArt } from "../api";
import type { PlayerInfo } from "../types";

/** An address for the player's cover, or null while there is none. */
export function createCoverArt(player: () => PlayerInfo) {
  const [loaded, setLoaded] = createSignal<string | null>(null);
  const local = createMemo(() => {
    const { name, artId } = player();

    return artId ? `${name} ${artId}` : null;
  });

  createEffect(
    () => local(),
    (image) => {
      if (!image) {
        return;
      }

      let url: string | null = null;
      let isCurrent = true;
      const [name] = image.split(" ");

      loadCoverArt(name)
        .then((blob) => {
          if (isCurrent) {
            url = URL.createObjectURL(blob);
            setLoaded(url);
          }
        })
        // The player goes without art, which isn't worth a message
        .catch(console.error);

      return () => {
        isCurrent = false;
        setLoaded(null);

        if (url) {
          URL.revokeObjectURL(url);
        }
      };
    },
  );

  return () => player().artUrl ?? loaded();
}
