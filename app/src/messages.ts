import { signal } from "nsh";

interface Message {
  text: string;
  isError: boolean;
}

const VISIBLE_FOR = 3_200;
const ERROR_VISIBLE_FOR = 6_000;

export const message = signal<Message | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

function display(next: Message, duration: number) {
  clearTimeout(timer);
  message.set(next);
  timer = setTimeout(() => message.set(null), duration);
}

export function clearMessage() {
  message.set(null);
}

export function showMessage(text: string) {
  display({ text, isError: false }, VISIBLE_FOR);
}

export function showError(text: string) {
  display({ text, isError: true }, ERROR_VISIBLE_FOR);
}
