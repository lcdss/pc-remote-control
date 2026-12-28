export type SystemAction = "poweroff" | "reboot" | "suspend";
export interface PlayerInfo {
  id: string;
  name: string;
  busName: string;
  title: string;
  volume?: number;
  status?: "playing" | "paused" | "stopped";
  url?: string;
  artUrl?: string;
  artists?: string[];
  length?: number;
  position?: number;
  playbackRate?: number;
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
  hasPosition: boolean;
  hasVolume: boolean;
}

export type PlayerAction =
  | "play"
  | "pause"
  | "next"
  | "previous"
  | "quit"
  | "volume"
  | "fullscreen"
  | "position"
  | "raise"
  | "playback-rate";

export type PlayerCommand =
  | {
      type: Omit<PlayerAction, "volume" | "position" | "playback-rate">;
    }
  | {
      type: "volume";
      data: { volume: number };
    }
  | {
      type: "position";
      data: { position: number };
    }
  | {
      type: "playback-rate";
      data: { rate: number };
    };

export interface SystemSchedule {
  action: SystemAction;
  date?: string;
}

export function isVolumeCommand(command: PlayerCommand): command is { type: "volume"; data: { volume: number } } {
  return command.type === "volume";
}

export function isPositionCommand(command: PlayerCommand): command is { type: "position"; data: { position: number } } {
  return command.type === "position";
}

export function isPlaybackRateCommand(
  command: PlayerCommand,
): command is { type: "playback-rate"; data: { rate: number } } {
  return command.type === "playback-rate";
}
