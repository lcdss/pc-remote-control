import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";

interface ChoicesProps<T extends string> {
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

/** Keys that share a body, with one of them chosen. */
export function Choices<T extends string>(props: ChoicesProps<T>) {
  const keys = Object.keys(props.options) as T[];

  return (
    <View role="radiogroup" class="flex-row gap-0.5 overflow-hidden rounded-(--radius)">
      <Each of={keys}>
        {(key) => (
          <BaseButton
            role="radio"
            accessibilityState={{ checked: props.value === key() }}
            onPress={() => props.onChange(key())}
            class="min-h-11 flex-1 items-center justify-center px-2 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
            classList={{
              "bg-blush": props.value === key(),
              "bg-key hover:bg-key-hover active:bg-key-hover": props.value !== key(),
            }}
          >
            <Text class={`text-[13px] font-semibold ${props.value === key() ? "text-ink" : "text-foreground"}`}>
              {props.options[key()]}
            </Text>
          </BaseButton>
        )}
      </Each>
    </View>
  );
}
