import { Text, View } from "nsh";
import { Input, type InputProps } from "nsh/base";

interface FieldProps {
  label: string;
  value: string;
  help?: string;
  error?: string;
  placeholder?: string;
  keyboard?: InputProps["keyboardType"];
  maxLength?: number;
  isMono?: boolean;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function Field(props: FieldProps) {
  return (
    <View class="gap-1.5">
      <Text class="font-semibold text-foreground">{props.label}</Text>
      <Input
        value={props.value}
        onChange={(event) => props.onChange(event.value)}
        onSubmit={props.onSubmit}
        accessibilityLabel={props.label}
        placeholder={props.placeholder ?? ""}
        keyboardType={props.keyboard ?? "default"}
        maxLength={props.maxLength ?? 200}
        autoFocus={props.autoFocus ?? false}
        autoCapitalize="none"
        autoCorrect={false}
        class={`h-12 rounded-(--radius) border bg-card px-3 text-base text-foreground placeholder:text-placeholder focus:border-ring ${props.isMono ? "font-mono" : ""} ${props.error ? "border-error" : "border-field-line"}`}
      />
      <If when={props.help}>
        <Text class="text-[13px] text-muted-foreground">{props.help}</Text>
      </If>
      <If when={props.error}>
        <Text role="alert" class="text-[13px] text-error">
          {props.error}
        </Text>
      </If>
    </View>
  );
}
