import { Image, type Tokens, token } from "nsh";
import add from "../../assets/icons/add.svg";
import bedtime from "../../assets/icons/bedtime.svg";
import brightness6 from "../../assets/icons/brightness-6.svg";
import centerFocusWeak from "../../assets/icons/center-focus-weak.svg";
import check from "../../assets/icons/check.svg";
import close from "../../assets/icons/close.svg";
import computer from "../../assets/icons/computer.svg";
import contrast from "../../assets/icons/contrast.svg";
import edit from "../../assets/icons/edit.svg";
import error from "../../assets/icons/error.svg";
import forward30 from "../../assets/icons/forward-30.svg";
import fullscreen from "../../assets/icons/fullscreen.svg";
import fullscreenExit from "../../assets/icons/fullscreen-exit.svg";
import keyboardArrowDown from "../../assets/icons/keyboard-arrow-down.svg";
import lock from "../../assets/icons/lock.svg";
import moreHoriz from "../../assets/icons/more-horiz.svg";
import musicNote from "../../assets/icons/music-note.svg";
import pause from "../../assets/icons/pause.svg";
import playArrow from "../../assets/icons/play-arrow.svg";
import powerSettingsNew from "../../assets/icons/power-settings-new.svg";
import remove from "../../assets/icons/remove.svg";
import replay10 from "../../assets/icons/replay-10.svg";
import restartAlt from "../../assets/icons/restart-alt.svg";
import skipNext from "../../assets/icons/skip-next.svg";
import skipPrevious from "../../assets/icons/skip-previous.svg";
import speed from "../../assets/icons/speed.svg";
import volumeDown from "../../assets/icons/volume-down.svg";
import volumeOff from "../../assets/icons/volume-off.svg";
import volumeUp from "../../assets/icons/volume-up.svg";
import wifiOff from "../../assets/icons/wifi-off.svg";

const ICONS = {
  add,
  bedtime,
  "brightness-6": brightness6,
  "center-focus-weak": centerFocusWeak,
  check,
  close,
  computer,
  contrast,
  edit,
  error,
  "forward-30": forward30,
  fullscreen,
  "fullscreen-exit": fullscreenExit,
  "keyboard-arrow-down": keyboardArrowDown,
  lock,
  "more-horiz": moreHoriz,
  "music-note": musicNote,
  pause,
  "play-arrow": playArrow,
  "power-settings-new": powerSettingsNew,
  remove,
  "replay-10": replay10,
  "restart-alt": restartAlt,
  "skip-next": skipNext,
  "skip-previous": skipPrevious,
  speed,
  "volume-down": volumeDown,
  "volume-off": volumeOff,
  "volume-up": volumeUp,
  "wifi-off": wifiOff,
};

export type IconName = keyof typeof ICONS;

interface IconProps {
  name: IconName;
  size?: number;
  color?: keyof Tokens;
}

export function Icon(props: IconProps) {
  return (
    <Image
      src={ICONS[props.name]}
      style={{
        width: props.size ?? 20,
        height: props.size ?? 20,
        tintColor: String(token(props.color ?? "foreground")),
      }}
    />
  );
}
