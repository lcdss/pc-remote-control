import { onBackButtonPress } from "@tauri-apps/api/app";
import { createEffect, createMemo } from "solid-js";
import { isTauriMobile } from "../utils";

/** Handles Android's Back button while there is something to go back from. Otherwise Android leaves the app. */
export function createBackButton(goBack: () => (() => void) | null) {
  const canGoBack = createMemo(() => goBack() !== null);

  createEffect(
    () => canGoBack(),
    (canGoBack) => {
      if (!isTauriMobile || !canGoBack) {
        return;
      }

      const registration = onBackButtonPress(() => goBack()?.());
      registration.catch(console.error);

      return () => void registration.then((listener) => listener.unregister()).catch(console.error);
    },
  );
}
