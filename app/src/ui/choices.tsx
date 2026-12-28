import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon } from "./icon";

export interface Choice<T> {
  value: T;
  label: string;
}

interface ChoicesProps<T> {
  /** The name of the group for screen readers. */
  label: string;
  options: Choice<T>[];
  value: T;
  /** Two fill as many rows as they need. Otherwise all share one row. */
  columns?: 2;
  onChange: (value: T) => void;
}

/** Keys that share a body, with one of them chosen. Only the state marks it, because the PC can refuse. */
export function Choices<T>(props: ChoicesProps<T>) {
  const width = () => (props.columns === 2 ? "grow basis-[45%]" : "flex-1");

  return (
    <View
      role="radiogroup"
      accessibilityLabel={props.label}
      class="flex-row flex-wrap gap-0.5 overflow-hidden rounded-(--radius)"
    >
      <Each of={props.options} key={(option) => String(option.value)}>
        {(option) => {
          const isChosen = () => props.value === option().value;

          return (
            <BaseButton
              role="radio"
              accessibilityState={{ checked: isChosen() }}
              onPress={() => props.onChange(option().value)}
              class={`min-h-12 items-center justify-center px-1 py-2 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring ${width()}`}
              classList={{
                "bg-blush": isChosen(),
                "bg-key hover:bg-key-hover active:bg-key-hover": !isChosen(),
              }}
            >
              <Text class={`text-center text-sm font-semibold leading-[1.25] ${isChosen() ? "text-ink" : "text-foreground"}`}>
                {option().label}
              </Text>
              <If when={isChosen()}>
                <View class="absolute inset-x-0 bottom-0 h-[3px] bg-selected-line" />
              </If>
            </BaseButton>
          );
        }}
      </Each>
    </View>
  );
}

/** One option per line, for names that can be long. */
export function ListChoices<T>(props: Omit<ChoicesProps<T>, "columns">) {
  return (
    <View role="radiogroup" accessibilityLabel={props.label} class="border-b border-line">
      <Each of={props.options} key={(option) => String(option.value)}>
        {(option) => {
          const isChosen = () => props.value === option().value;

          return (
            <BaseButton
              role="radio"
              accessibilityState={{ checked: isChosen() }}
              onPress={() => props.onChange(option().value)}
              class="min-h-[52px] flex-row items-center gap-2 border-t border-line py-2 pr-2 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
            >
              <Text class={`flex-1 text-foreground ${isChosen() ? "font-semibold" : ""}`}>{option().label}</Text>
              <If when={isChosen()}>
                <Icon name="check" size={24} color="ring" />
              </If>
            </BaseButton>
          );
        }}
      </Each>
    </View>
  );
}
