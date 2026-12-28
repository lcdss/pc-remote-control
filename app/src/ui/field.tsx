import { type InputRef, Text, View } from "nsh";
import { Input, type InputProps } from "nsh/base";
import { isCompact } from "../screen";

interface FieldProps {
  label: string;
  value: string;
  help?: string;
  error?: string;
  placeholder?: string;
  keyboard?: InputProps["keyboardType"];
  maxLength?: number;
  look?: "text" | "mono" | "code";
  autoFocus?: boolean;
  selectTextOnFocus?: boolean;
  inputRef?: (input: InputRef) => void;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

const LOOKS = {
  text: "h-14 text-lg",
  mono: "h-14 font-mono text-lg",
  code: "text-center text-[36px] font-semibold tracking-[0.28em]",
};

export function Field(props: FieldProps) {
  const codeHeight = () => (isCompact() ? "h-[60px]" : "h-[72px]");

  return (
    <View class="gap-2">
      <Text class="font-semibold text-foreground">{props.label}</Text>
      <Input
        ref={(input) => props.inputRef?.(input)}
        value={props.value}
        onChange={(event) => props.onChange(event.value)}
        onSubmit={props.onSubmit}
        accessibilityLabel={props.label}
        placeholder={props.placeholder ?? ""}
        keyboardType={props.keyboard ?? "default"}
        maxLength={props.maxLength ?? 200}
        autoFocus={props.autoFocus ?? false}
        selectTextOnFocus={props.selectTextOnFocus ?? false}
        autoCapitalize="none"
        autoCorrect={false}
        class={`rounded-(--radius) border bg-card px-4 text-foreground placeholder:text-placeholder focus:border-ring ${LOOKS[props.look ?? "text"]} ${props.look === "code" ? codeHeight() : ""} ${props.error ? "border-ring" : "border-field-line"}`}
      />
      <If when={props.help}>
        <Text class="text-[13px] text-muted-foreground">{props.help}</Text>
      </If>
      <If when={props.error}>
        <Text role="alert" class="text-sm text-error">
          {props.error}
        </Text>
      </If>
    </View>
  );
}
