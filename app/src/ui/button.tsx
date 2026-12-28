import { Text } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon, type IconName } from "./icon";

const RING = "focus-visible:ring-[3px] focus-visible:ring-ring";

interface ButtonProps {
  label: string;
  variant?: "primary" | "plain" | "quiet";
  onPress: () => void;
}

export function Button(props: ButtonProps) {
  const isPrimary = () => props.variant === "primary";

  return (
    <BaseButton
      onPress={props.onPress}
      class={`min-h-12 flex-row items-center justify-center gap-2 rounded-(--radius) px-4 py-2 transition-transform active:scale-[0.98] ${RING}`}
      classList={{
        "bg-signal hover:bg-signal-hover": isPrimary(),
        "bg-key hover:bg-key-hover": (props.variant ?? "plain") === "plain",
        "hover:bg-key-hover": props.variant === "quiet",
      }}
    >
      <Text class={`text-center font-semibold ${isPrimary() ? "text-ink" : "text-foreground"}`}>{props.label}</Text>
    </BaseButton>
  );
}

interface KeyProps {
  icon: IconName;
  label: string;
  variant?: "plain" | "play" | "quiet";
  size?: number;
  class?: string;
  isDisabled?: boolean;
  onPress: () => void;
}

/** A button with only an icon, like a key on a remote. */
export function Key(props: KeyProps) {
  const variant = () => props.variant ?? "plain";
  const color = () => {
    if (props.isDisabled) {
      return "disabled";
    }

    return variant() === "play" ? "ink" : "foreground";
  };

  return (
    <BaseButton
      onPress={props.onPress}
      disabled={props.isDisabled ?? false}
      accessibilityLabel={props.label}
      class={`h-11 min-w-11 items-center justify-center rounded-(--radius) ${RING} ${props.class ?? ""}`}
      classList={{
        "bg-key hover:bg-key-hover active:bg-key-hover": variant() === "plain",
        "bg-signal hover:bg-signal-hover active:bg-signal-hover": variant() === "play",
        "hover:bg-key-hover active:bg-key-hover": variant() === "quiet",
      }}
    >
      <Icon name={props.icon} size={props.size} color={color()} />
    </BaseButton>
  );
}
