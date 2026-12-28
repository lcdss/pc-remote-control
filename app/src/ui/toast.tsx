import { Text, View } from "nsh";
import { message } from "../messages";

export function Toast() {
  return (
    <View class="pointer-events-none absolute inset-x-4 bottom-0 mb-[calc(env(safe-area-inset-bottom)+24px)] items-center">
      <If when={message()}>
        {(message) => (
          <View
            role={message().isError ? "alert" : "status"}
            class={`max-w-[480px] rounded-(--radius) border bg-card px-4 py-3 ${message().isError ? "border-error" : "border-line"}`}
          >
            <Text class={message().isError ? "text-error" : "text-foreground"}>{message().text}</Text>
          </View>
        )}
      </If>
    </View>
  );
}
