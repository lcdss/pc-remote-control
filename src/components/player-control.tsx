import type { PlayerCommand, PlayerInfo } from "../types";
import { isUrl } from "../utils";
import { IconButton, VolumeControl } from "./ui";

export interface PlayerControlProps {
  info: PlayerInfo;
}

function isVolumeCommand(command: PlayerCommand): command is { type: "volume"; data: { volume: number } } {
  return command.type === "volume";
}

export function PlayerControl({ info }: PlayerControlProps) {
  const artists = info.artists?.filter((artist) => artist.trim().length > 0) ?? [];

  async function executeAction(command: PlayerCommand) {
    await fetch(`http://localhost:1111/media-player/${info.id}/${command.type}`, {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isVolumeCommand(command) ? command.data : {}),
    });
  }

  return (
    <div className="rounded-sm border-2 border-rose-700 border-solid p-2">
      <div className="flex">
        {info.artUrl && isUrl(info.artUrl) && <img className="max-h-57 pr-3" src={info.artUrl} alt="" />}
        <div className="w-full">
          <div className="relative">
            <h3 className="mt-0 w-full text-center">
              {info.id}
              {artists.length > 0 ? ` - ${artists.join(", ")}` : ""}
              {info.title ? ` - ${info.title}` : ""}
            </h3>
            {(info.canQuit || info.canSetFullscreen) && (
              <div className="absolute top--1 right--1 flex w-15 justify-end">
                {info.canSetFullscreen && (
                  <IconButton
                    size="h-5 w-5"
                    icon={
                      info.fullscreen
                        ? "i-material-symbols:fullscreen-exit-rounded"
                        : "i-material-symbols:fullscreen-rounded"
                    }
                    onClick={() => executeAction({ type: "fullscreen" })}
                  />
                )}
                {info.canQuit && (
                  <IconButton
                    size="h-6 w-6"
                    icon="i-material-symbols:close-rounded"
                    onClick={() => executeAction({ type: "quit" })}
                  />
                )}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-center py-5">
              <IconButton
                className="mr-3"
                size="h-10 w-10"
                disabled={!info.canGoPrevious}
                icon="i-material-symbols:skip-previous-rounded"
                onClick={() => executeAction({ type: "previous" })}
              />
              {info.status === "paused" && info.canPlay && (
                <IconButton
                  size="h-16 w-16"
                  icon="i-material-symbols:play-circle-rounded"
                  onClick={() => executeAction({ type: "play" })}
                />
              )}
              {info.status === "playing" && info.canPause && (
                <IconButton
                  size="h-16 w-16"
                  icon="i-material-symbols:pause-circle-rounded"
                  onClick={() => executeAction({ type: "pause" })}
                />
              )}
              <IconButton
                className="ml-3"
                size="h-10 w-10"
                disabled={!info.canGoNext}
                icon="i-material-symbols:skip-next-rounded"
                onClick={() => executeAction({ type: "next" })}
              />
            </div>
            {info.volume !== undefined && (
              <VolumeControl
                value={info.volume}
                onChange={(value) => executeAction({ type: "volume", data: { volume: value } })}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
