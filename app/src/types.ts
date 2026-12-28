export type SystemAction = "poweroff" | "reboot" | "suspend";

export interface Player {
  /** The display name, which several players can share. */
  id: string;
  /** Unique among the running players. */
  name: string;
  title: string;
  artists?: string[];
  volume?: number;
  status?: "playing" | "paused" | "stopped";
  url?: string;
  /** Art on the web. */
  artUrl?: string;
  /** Art only the PC can load. Changes with the image. */
  artId?: string;
  length?: number;
  position?: number;
  playbackRate?: number;
  fullscreen: boolean;
  canPlay: boolean;
  canPause: boolean;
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

/** Anything left out stays as it is. */
export interface SoundChange {
  output?: string;
  volume?: number;
}

export interface PresetContent {
  name: string;
  /** By monitor id. */
  monitors: Record<string, MonitorChange>;
  sound: SoundChange;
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

/** The code to type on a new device. */
export interface PairingCode {
  code: string;
  /** The device that asked. Null when it was asked for on the PC. */
  from: string | null;
  /** In milliseconds. Zero once the code doesn't work anymore. */
  expiresIn: number;
}

export interface Sound {
  volume: number;
  muted: boolean;
  /** The name of the output in use. */
  output: string;
  outputs: { name: string; description: string }[];
}

export interface Schedule {
  action: SystemAction;
  /** Milliseconds since the Unix epoch. */
  date?: number;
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
