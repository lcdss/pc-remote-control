import { useEffect, useState } from "react";
import { executeMediaPlayerAction } from "../api";
import type { PlayerInfo } from "../types";
import { isUrl } from "../utils";
import { IconButton, PlaybackRateControl, PositionControl, VolumeControl } from "./ui";

/** The server only reports the position when it changes unexpectedly. */
function usePosition(info: PlayerInfo) {
  const { status, position = 0, playbackRate = 1, length = 0 } = info;
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    setElapsed(0);

    if (info.status !== "playing") {
      return;
    }

    const timer = setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 1000);

    return () => clearInterval(timer);
  }, [info]);

  return status === "playing" ? Math.min(position + elapsed * playbackRate, length) : position;
}

interface PlayerControlProps {
  info: PlayerInfo;
}

export function PlayerControl({ info }: PlayerControlProps) {
  const position = usePosition(info);
  const artists = info.artists?.filter((artist) => artist.trim().length > 0) ?? [];

  return (
    <div className="rounded-sm border border-solid border-rose-700 p-2">
      <div className="flex">
        {info.artUrl && isUrl(info.artUrl) && (
          <img className="h-100 max-h-64 max-w-1/3 object-cover" src={info.artUrl} alt="" />
        )}
        <div className="w-full pl-3">
          <div className="relative">
            <h6 className="mt-0 mb-0">{info.id}</h6>
            {info.artists && info.artists.length > 0 && <h6 className="mt-0 mb-0 text-center">{artists.join(", ")}</h6>}
            {info.title && <h3 className="mt-0 mb-0 text-center">{info.title}</h3>}
            {(info.canQuit || info.canSetFullscreen || info.canRaise) && (
              <div className="absolute top-0 right-0 flex">
                {info.canSetFullscreen && (
                  <IconButton
                    title="Fullscreen"
                    size="h-5 w-5"
                    icon={
                      info.fullscreen
                        ? "i-material-symbols:fullscreen-exit-rounded"
                        : "i-material-symbols:fullscreen-rounded"
                    }
                    onClick={() => executeMediaPlayerAction({ command: { type: "fullscreen" }, id: info.name })}
                  />
                )}
                {info.canRaise && (
                  <IconButton
                    title="Raise"
                    size="h-5 w-5"
                    icon="i-material-symbols:center-focus-weak-rounded"
                    onClick={() => executeMediaPlayerAction({ command: { type: "raise" }, id: info.name })}
                  />
                )}
                {info.canQuit && (
                  <IconButton
                    title="Quit"
                    size="h-6 w-6"
                    icon="i-material-symbols:close-rounded"
                    onClick={() => executeMediaPlayerAction({ command: { type: "quit" }, id: info.name })}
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
                onClick={() => executeMediaPlayerAction({ command: { type: "previous" }, id: info.name })}
              />
              {info.status === "paused" && info.canPlay && (
                <IconButton
                  size="h-16 w-16"
                  icon="i-material-symbols:play-circle-rounded"
                  onClick={() => executeMediaPlayerAction({ command: { type: "play" }, id: info.name })}
                />
              )}
              {info.status === "playing" && info.canPause && (
                <IconButton
                  size="h-16 w-16"
                  icon="i-material-symbols:pause-circle-rounded"
                  onClick={() => executeMediaPlayerAction({ command: { type: "pause" }, id: info.name })}
                />
              )}
              <IconButton
                className="ml-3"
                size="h-10 w-10"
                disabled={!info.canGoNext}
                icon="i-material-symbols:skip-next-rounded"
                onClick={() => executeMediaPlayerAction({ command: { type: "next" }, id: info.name })}
              />
            </div>
            {info.canControl && info.hasVolume && info.volume !== undefined && (
              <VolumeControl
                value={info.volume}
                onChange={(value) =>
                  executeMediaPlayerAction({ command: { type: "volume", data: { volume: value } }, id: info.name })
                }
              />
            )}
            {info.canControl && info.hasPosition && info.position !== undefined && info.length !== undefined && (
              <PositionControl
                className="my-3"
                value={position}
                max={info.length}
                onChange={(value) =>
                  executeMediaPlayerAction({ command: { type: "position", data: { position: value } }, id: info.name })
                }
              />
            )}
            {info.canControl && info.canSetPlaybackRate && info.playbackRate !== undefined && (
              <PlaybackRateControl
                value={info.playbackRate}
                min={0.5}
                max={3.0}
                onChange={(value) =>
                  executeMediaPlayerAction({ command: { type: "playback-rate", data: { rate: value } }, id: info.name })
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
