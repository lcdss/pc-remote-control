const isTauri = "__TAURI_INTERNALS__" in window;
const isMobile = navigator.maxTouchPoints > 0;

export const isTauriMobile = isTauri && isMobile;
export const isTauriDesktop = isTauri && !isMobile;

export function isUrl(value: string) {
  return /^https?:\/\//.test(value);
}
