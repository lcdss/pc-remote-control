import { Text, View } from "nsh";
import { monitorsOn } from "./brightness";
import { AllBrightness, MonitorList } from "./monitors";
import { POWER, POWER_ACTIONS } from "./power";
import { lockPc, openPower } from "./power-sheet";
import { Presets } from "./presets";
import { monitors, sound } from "./remote";
import { isCompact } from "./screen";
import { SoundOutputs } from "./sound";
import { type IconName, Key } from "./ui";

export function PcTab() {
  return (
    <View class={isCompact() ? "gap-6" : "gap-8"}>
      <PowerKeys />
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

function PowerKeys() {
  const key = (icon: IconName, label: string, onPress: () => void) => (
    <Key icon={icon} label={label} text={label} isStacked size={26} class="min-h-20 flex-1 rounded-none" onPress={onPress} />
  );

  return (
    <View role="group" accessibilityLabel="Power" class="flex-row gap-0.5 overflow-hidden rounded-(--radius)">
      {key("lock", "Lock", lockPc)}
      <Each of={POWER_ACTIONS}>
        {(action) => key(POWER[action()].icon, POWER[action()].label, () => openPower(action()))}
      </Each>
    </View>
  );
}
