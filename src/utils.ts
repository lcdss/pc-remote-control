const isTauri = "__TAURI_INTERNALS__" in window;
const isMobile = /Android/.test(navigator.userAgent);

export const isTauriMobile = isTauri && isMobile;
export const isTauriDesktop = isTauri && !isMobile;

export function isUrl(value: string) {
  return /^https?:\/\//.test(value);
}

export function secondsToTime(seconds: number) {
  const date = new Date(0);

  date.setSeconds(seconds);

  const parts = date.toISOString().substring(11, 19).split(":");

  if (parts[0] === "00") {
    parts.shift();
  }

  return parts.map((part, index) => (index === 0 ? Number(part) : part)).join(":");
}
