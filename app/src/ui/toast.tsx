import { Text, View } from "nsh";
import { message } from "../messages";
import { Icon } from "./icon";

/** Below the header of the page, or over the title of a sheet. */
export function Toast(props: { isInSheet?: boolean }) {
  const place = () => (props.isInSheet ? "mt-3" : "mt-[calc(env(safe-area-inset-top)+68px)]");

  return (
    <View class={`pointer-events-none absolute inset-x-4 top-0 items-center ${place()}`}>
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
