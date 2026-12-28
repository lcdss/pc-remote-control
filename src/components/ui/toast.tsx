import { Show } from "solid-js";
import { message } from "../../messages";
import { Icon } from "./icon";

export function Toast() {
  return (
    <div role="status">
      <Show when={message()}>
        {(message) => (
          <div class={["toast", { "toast-error": message().isError }]} role={message().isError ? "alert" : undefined}>
            <Show when={message().isError}>
              <Icon name="error" />
            </Show>
            <span>{message().text}</span>
          </div>
        )}
      </Show>
    </div>
  );
}
