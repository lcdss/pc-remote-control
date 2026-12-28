export type SystemAction = "poweroff" | "reboot" | "suspend";
export interface PlayerInfo {
  /** The display name, which several players can share. */
  id: string;
  /** Unique among the running players. */
  name: string;
  busName: string;
  title: string;
  volume?: number;
  status?: "playing" | "paused" | "stopped";
  url?: string;
  /** Art on the web. */
  artUrl?: string;
  /** Art only the PC can load. Changes with the image. */
  artId?: string;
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
      type: Exclude<PlayerAction, "volume" | "position" | "playback-rate">;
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

export interface MonitorInput {
  code: number;
  name: string;
}

export interface Monitor {
  id: string;
  name: string;
  brightness: number;
  power: boolean;
  /** Null when the monitor reports an input outside its own list. */
  input: number | null;
  inputs: MonitorInput[];
}

/** Anything left out stays as it is. */
export interface MonitorChange {
  brightness?: number;
  input?: number;
  power?: boolean;
}

export interface PresetContent {
  name: string;
  /** By monitor id. */
  monitors: Record<string, MonitorChange>;
  sound: SoundChange;
}

/** Anything left out stays as it is. */
export interface SoundChange {
  output?: string;
  volume?: number;
}

export interface Preset extends PresetContent {
  id: string;
}

export interface Device {
  id: number;
  name: string | null;
  /** Null for the PC itself. */
  address: string | null;
  connectedAt: number;
}

export interface Sound {
  volume: number;
  muted: boolean;
  /** The name of the output in use. */
  output: string;
  outputs: { name: string; description: string }[];
}

export interface SystemSchedule {
  action: SystemAction;
  /** Text in the PC's time zone, or milliseconds since the Unix epoch. */
  date?: string | number;
  /** The title of the track that has to end first. */
  track?: string;
  /** The unique name of the player playing it. */
  player?: string;
}

/** Tells that a scheduled action won't happen. */
export interface Notice {
  action: SystemAction;
  track: string;
  reason: "skipped" | "stopped" | "closed";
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
