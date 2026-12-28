import type { SystemAction } from "./types";
import type { IconName } from "./ui/icon";

interface PowerAction {
  label: string;
  icon: IconName;
  /** What the phone says once the PC went down. */
  off: string;
}

export const POWER: Record<SystemAction, PowerAction> = {
  poweroff: { label: "Power off", icon: "power-settings-new", off: "The PC is off" },
  reboot: { label: "Reboot", icon: "restart-alt", off: "The PC is rebooting" },
  suspend: { label: "Suspend", icon: "bedtime", off: "The PC is suspended" },
};
