import { Text, View } from "nsh";
import { message } from "../messages";
import { Icon } from "./icon";

/** The class places it. */
export function Toast(props: { class: string }) {

  return (
    <View class={`pointer-events-none absolute inset-x-4 items-center ${props.class}`}>
      <If when={message()}>
        {(message) => (
          <View
            role={message().isError ? "alert" : "status"}
            class={`flex-row items-center gap-3 rounded-(--radius) px-4 py-3 ${message().isError ? "bg-signal" : "bg-foreground"}`}
          >
            <If when={message().isError}>
              <Icon name="error" size={24} color="ink" />
            </If>
            <Text class={`shrink text-sm font-semibold ${message().isError ? "text-ink" : "text-background"}`}>
              {message().text}
            </Text>
          </View>
        )}
      </If>
    </View>
  );
}
