import { Text, View } from "nsh";
import { monitorsOn } from "./brightness";
import { AllBrightness, MonitorList } from "./monitors";
import { Presets } from "./presets";
import { monitors, sound } from "./remote";
import { isCompact } from "./screen";
import { SoundOutputs } from "./sound";

export function PcTab() {
  return (
    <View class={isCompact() ? "gap-6" : "gap-8"}>
      <Presets />
      <If when={sound()}>{(sound) => <SoundOutputs sound={sound()} />}</If>
      <If when={monitors().length > 0}>
        <View class="gap-2">
          <Text role="header" class="font-semibold text-foreground">
            Monitors
          </Text>
          <If when={monitorsOn().length > 0}>
            <AllBrightness />
          </If>
          <MonitorList />
        </View>
      </If>
    </View>
  );
}
