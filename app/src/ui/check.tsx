import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon } from "./icon";

export function Check(props: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <BaseButton
      role="checkbox"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.isOn }}
      onPress={() => props.onChange(!props.isOn)}
      class="min-h-11 flex-row items-center gap-3 rounded-(--radius) focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      <View
        class={`size-6 items-center justify-center rounded-[4px] border-2 ${props.isOn ? "border-signal bg-signal" : "border-field-line"}`}
      >
        <If when={props.isOn}>
          <Icon name="check" size={18} color="ink" />
        </If>
      </View>
      <Text class="font-semibold text-foreground">{props.label}</Text>
    </BaseButton>
  );
}
