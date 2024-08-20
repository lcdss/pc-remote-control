import { PlayerInfo } from "../types";
import { isUrl } from "../utils";
import { IconButton, VolumeControl } from "./ui";

export interface PlayerControlProps {
  info: PlayerInfo;
}

export function PlayerControl({ info }: PlayerControlProps) {
  async function play() {
    await fetch(`http://localhost:1111/media-player/${info.id}/play`);
  }

  async function pause() {
    await fetch(`http://localhost:1111/media-player/${info.id}/pause`);
  }

  async function next() {
    await fetch(`http://localhost:1111/media-player/${info.id}/next`);
  }

  async function previous() {
    await fetch(`http://localhost:1111/media-player/${info.id}/previous`);
  }

  async function quit() {
    await fetch(`http://localhost:1111/media-player/${info.id}/quit`);
  }

  async function fullscreen() {
    await fetch(`http://localhost:1111/media-player/${info.id}/fullscreen`);
  }

  async function volume(value: number) {
    await fetch(
      `http://localhost:1111/media-player/${info.id}/volume/${value}`
    );
  }

  return (
    <div className="border-rose-700 border-2 border-solid rounded-sm p-2">
      <div className="flex items-center">
        {info.artUrl && isUrl(info.artUrl) && (
          <img className="max-w-40 pr-3" src={info.artUrl} alt="" />
        )}
        <div className="w-full">
          <div className="flex justify-between">
            <h3 className="mt-0">{info.id}</h3>
            <div>
              {info.canQuit && (
                <IconButton
                  icon="i-material-symbols:close-rounded"
                  onClick={quit}
                />
              )}

              {info.canSetFullscreen && (
                <IconButton
                  icon="i-material-symbols:fullscreen-rounded"
                  onClick={fullscreen}
                />
              )}
            </div>
          </div>
          <div>
            <div className="flex justify-center">
              <IconButton
                disabled={info.canGoPrevious}
                icon="i-material-symbols:skip-previous-rounded"
                onClick={previous}
              />
              {info.status === "paused" && info.canPlay && (
                <IconButton
                  icon="i-material-symbols:play-circle-rounded"
                  onClick={play}
                />
              )}
              {info.status === "playing" && info.canPause && (
                <IconButton
                  icon="i-material-symbols:pause-circle-rounded"
                  onClick={pause}
                />
              )}
              <IconButton
                disabled={info.canGoNext}
                icon="i-material-symbols:skip-next-rounded"
                onClick={next}
              />
            </div>
            {info.volume && (
              <VolumeControl
                value={info.volume}
                onChange={(value) => volume(value)}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
