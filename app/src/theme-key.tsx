import { Text, View } from "nsh";
import { changeTheme, THEMES, theme } from "./theme";
import { Choices, Key, openSheet } from "./ui";

export function ThemeKey() {
  return (
    <Key
      icon="contrast"
      label="Theme"
      variant="quiet"
      class="size-12"
      onPress={() => openSheet("Theme", () => <ThemeSheet />)}
    />
  );
}

function ThemeSheet() {
  return (
    <View class="gap-2">
      <Choices label="Theme" options={THEMES} value={theme()} onChange={changeTheme} />
      <Text class="text-[13px] text-muted-foreground">System matches this device's light or dark setting.</Text>
    </View>
  );
}
