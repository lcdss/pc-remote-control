export type SystemAction = "poweroff" | "reboot" | "suspend" | "turnon";

export interface PlayerInfo {
  id: string;
  name: string;
  busName: string;
  volume?: number;
  status: "playing" | "paused" | "stopped";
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
