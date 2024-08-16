import Button from "./components/ui/Button";

export default function App() {
  async function sleep() {
    await fetch("http://localhost:1111/system/suspend", {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delay: 100 }),
    });
  }

  async function shutdown() {
    await fetch("http://localhost:1111/system/poweroff", {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delay: 100 }),
    });
  }

  async function restart() {
    await fetch("http://localhost:1111/system/restart", {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delay: 100 }),
    });
  }

  async function playPause() {
    await fetch("http://localhost:1111/media/play-pause");
  }

  async function increaseVolume() {
    await fetch("http://localhost:1111/media/volume/1");
  }

  async function decreaseVolume() {
    await fetch("http://localhost:1111/media/volume/0");
  }

  async function nextTrack() {
    await fetch("http://localhost:1111/media/track/next");
  }

  async function previousTrack() {
    await fetch("http://localhost:1111/media/track/previous");
  }

  return (
    <div className="grid grid-cols-3 gap-2">
      <Button onClick={sleep}>Sleep</Button>
      <Button onClick={shutdown}>Shutdown</Button>
      <Button onClick={restart}>Restart</Button>
      <Button onClick={playPause}>Play/Pause</Button>
      <Button onClick={increaseVolume}>Volume +</Button>
      <Button onClick={decreaseVolume}>Volume -</Button>
      <Button onClick={nextTrack}>Next Track</Button>
      <Button onClick={previousTrack}>Previous Track</Button>
    </div>
  );
}
