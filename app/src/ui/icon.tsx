import { Image, type Tokens, token } from "nsh";
import add from "../../assets/icons/add.svg";
import brightness from "../../assets/icons/brightness-6.svg";
import close from "../../assets/icons/close.svg";
import contrast from "../../assets/icons/contrast.svg";
import edit from "../../assets/icons/edit.svg";
import musicNote from "../../assets/icons/music-note.svg";
import pause from "../../assets/icons/pause.svg";
import playArrow from "../../assets/icons/play-arrow.svg";
import remove from "../../assets/icons/remove.svg";
import skipNext from "../../assets/icons/skip-next.svg";
import skipPrevious from "../../assets/icons/skip-previous.svg";
import volumeUp from "../../assets/icons/volume-up.svg";

const ICONS = {
  add,
  brightness,
  close,
  contrast,
  edit,
  "music-note": musicNote,
  pause,
  "play-arrow": playArrow,
  remove,
  "skip-next": skipNext,
  "skip-previous": skipPrevious,
  "volume-up": volumeUp,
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
