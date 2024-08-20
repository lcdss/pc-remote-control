export function isUrl(value: string) {
  return /^https?:\/\//.test(value);
}
