import { isHTTPError, isNetworkError, isTimeoutError } from "ky";
import { createSignal } from "solid-js";

interface Message {
  text: string;
  isError: boolean;
}

const VISIBLE_FOR = 3_200;
const ERROR_VISIBLE_FOR = 6_000;

const [message, setMessage] = createSignal<Message | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export { message };

function display(next: Message, duration: number) {
  clearTimeout(timer);
  setMessage(next);
  timer = setTimeout(() => setMessage(null), duration);
}

export function showMessage(text: string) {
  display({ text, isError: false }, VISIBLE_FOR);
}

export function showError(text: string) {
  display({ text, isError: true }, ERROR_VISIBLE_FOR);
}

/** Whether the PC never answered, as opposed to refusing. */
export function isUnanswered(error: unknown) {
  return isNetworkError(error) || isTimeoutError(error);
}

function describe(error: unknown) {
  if (isHTTPError(error)) {
    const reason = typeof error.data === "string" && error.data ? error.data : "unknown error";

    // A rejected key already leads to the pairing screen
    return error.response.status === 401 ? null : `That didn't work: ${reason}`;
  }

  return isUnanswered(error) ? "The PC didn't answer" : "That didn't work";
}

/** Shows every failed command that no component handles itself. */
export function watchFailures() {
  window.addEventListener("unhandledrejection", ({ reason }) => {
    const text = describe(reason);

    if (text) {
      showError(text);
    }
  });
}
