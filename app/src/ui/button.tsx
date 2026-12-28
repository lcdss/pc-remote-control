import { Text, type Tokens, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon, type IconName } from "./icon";

const RING = "focus-visible:ring-[3px] focus-visible:ring-ring";

interface ButtonProps {
  label: string;
  icon?: IconName;
  variant?: "primary" | "plain" | "quiet";
  isDisabled?: boolean;
  onPress: () => void;
}

export function Button(props: ButtonProps) {
  const isPrimary = () => props.variant === "primary" && !props.isDisabled;
  const textColor = () => {
    if (props.isDisabled) {
      return "text-muted-foreground";
    }

    return isPrimary() ? "text-ink" : "text-foreground";
  };

  return (
    <BaseButton
      onPress={props.onPress}
      disabled={props.isDisabled ?? false}
      class={`min-h-12 flex-row items-center justify-center gap-2 rounded-(--radius) px-4 py-2 transition-transform active:scale-[0.98] ${RING}`}
      classList={{
        "border border-line bg-card": props.isDisabled,
        "bg-signal hover:bg-signal-hover": isPrimary(),
        "bg-key hover:bg-key-hover": (props.variant ?? "plain") === "plain",
        "hover:bg-key-hover": props.variant === "quiet",
      }}
    >
      <If when={props.icon}>{(icon) => <Icon name={icon()} color={isPrimary() ? "ink" : "foreground"} />}</If>
      <Text class={`text-center font-semibold ${textColor()}`}>{props.label}</Text>
    </BaseButton>
  );
}

interface KeyProps {
  icon?: IconName;
  label: string;
  variant?: "plain" | "play" | "quiet";
  size?: number;
  class?: string;
  /** Next to the icon, or under it. Without it the key only has an accessible name. */
  text?: string;
  /** On a second line. */
  detail?: string;
  isStacked?: boolean;
  /** Marks something that is on, like mute. */
  isOn?: boolean;
  iconColor?: keyof Tokens;
  isDisabled?: boolean;
  onPress: () => void;
}

/** A key on a remote. */
export function Key(props: KeyProps) {
  const variant = () => props.variant ?? "plain";
  const color = () => {
    if (props.isDisabled) {
      return "disabled";
    }

    return variant() === "play" || props.isOn ? "ink" : "foreground";
  };

  return (
    <BaseButton
      onPress={props.onPress}
      disabled={props.isDisabled ?? false}
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.isOn }}
      class={`min-h-11 min-w-11 items-center justify-center rounded-(--radius) ${props.isStacked ? "gap-0.5" : "flex-row gap-2"} ${RING} ${props.class ?? ""}`}
      classList={{
        "bg-key hover:bg-key-hover active:bg-key-hover": variant() === "plain" && !props.isOn,
        "border-2 border-selected-line bg-blush": props.isOn,
        "bg-signal hover:bg-signal-hover active:bg-signal-hover": variant() === "play",
        "hover:bg-key-hover active:bg-key-hover": variant() === "quiet",
      }}
    >
      <If when={props.icon}>
        {(icon) => <Icon name={icon()} size={props.size} color={props.iconColor ?? color()} />}
      </If>
      <If when={props.text}>
        <View class="shrink">
          <Text class={`truncate text-[13px] font-semibold text-${color()}`}>{props.text}</Text>
          <If when={props.detail}>
            <Text class={`text-[13px] font-semibold text-${color()}`}>{props.detail}</Text>
          </If>
        </View>
      </If>
    </BaseButton>
  );
}
