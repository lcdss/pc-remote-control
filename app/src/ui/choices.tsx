import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { isShort } from "../screen";
import { Icon, type IconName } from "./icon";

export interface Choice<T> {
  value: T;
  label: string;
  /** Over the label, in a taller key. */
  icon?: IconName;
  /** Under the label, only in a list. */
  detail?: string;
}

interface ChoicesProps<T> {
  /** The name of the group for screen readers. */
  label: string;
  options: Choice<T>[];
  value: T;
  /** They fill as many rows as they need. Otherwise all share one row. */
  columns?: 2 | 3 | "fit";
  onChange: (value: T) => void;
}

const COLUMN = { 2: "grow basis-[45%]", 3: "grow basis-[30%]", fit: "grow basis-[112px]" };

/** Keys that share a body, with one of them chosen. Only the state marks it, because the PC can refuse. */
export function Choices<T>(props: ChoicesProps<T>) {
  const width = () => (props.columns ? COLUMN[props.columns] : "flex-1");
  const height = (option: Choice<T>) => {
    if (!option.icon) {
      return "min-h-12";
    }

    return isShort() ? "min-h-[72px]" : "min-h-[88px]";
  };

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
              class={`items-center justify-center gap-1 px-1 py-2 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring ${width()} ${height(option())}`}
              classList={{
                "bg-blush": isChosen(),
                "bg-key hover:bg-key-hover active:bg-key-hover": !isChosen(),
              }}
            >
              <If when={option().icon}>
                {(icon) => <Icon name={icon()} size={28} color={isChosen() ? "ink" : "foreground"} />}
              </If>
              <Text
                class={`text-center font-semibold leading-[1.25] ${option().icon ? "text-base" : "text-sm"} ${isChosen() ? "text-ink" : "text-foreground"}`}
              >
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
              <View class="flex-1 gap-0.5">
                <Text class={`text-foreground ${isChosen() || option().detail ? "font-semibold" : ""}`}>
                  {option().label}
                </Text>
                <If when={option().detail}>
                  {(detail) => <Text class="text-[13px] text-muted-foreground">{detail()}</Text>}
                </If>
              </View>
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
