export type SystemAction = "poweroff" | "reboot" | "suspend";
export interface PlayerInfo {
  id: string;
  name: string;
  busName: string;
  volume?: number;
  status: "playing" | "paused" | "stopped";
  fullscreen: boolean;
  canPlay: boolean;
  canPause: boolean;
  canStop: boolean;
  canGoNext: boolean;
  canGoPrevious: boolean;
  canSetFullscreen: boolean;
  canSetPlaybackRate: boolean;
  canRaise: boolean;
  canControl: boolean;
  canQuit: boolean;
  title: string;
  url?: string;
  artUrl?: string;
  artists?: string[];
  length?: number;
}

export type PlayerAction =
  | "play"
  | "pause"
  | "next"
  | "previous"
  | "quit"
  | "volume"
  | "fullscreen";

export type PlayerCommand =
  | {
      type: Omit<PlayerAction, "volume">;
    }
  | {
      type: "volume";
      data: { volume: number };
    };

export interface SystemSchedule {
  action: SystemAction;
  date: string;
}

export function isVolumeCommand(
  command: PlayerCommand
): command is { type: "volume"; data: { volume: number } } {
  return command.type === "volume";
}
