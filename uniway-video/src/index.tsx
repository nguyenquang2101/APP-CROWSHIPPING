import React from "react";
import {
  AbsoluteFill,
  Composition,
  registerRoot,
  Audio,
  staticFile,
  Sequence,
  useCurrentFrame,
} from "remotion";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "@fontsource/be-vietnam-pro/800.css";
import { forest, ink, paper, teal, jade, lime, mint, abs, row, text, Logo, ease, line } from "./kit";
import { Opening, NetworkScene, Merchant, Student, Arrival, Safety, Benefits } from "./Scenes";
import data from "./timeline.json";
const content = [Opening, NetworkScene, Merchant, Student, Arrival, Safety, Benefits];
const names = ["Hà Nội", "Kết nối", "Gửi hàng", "Di chuyển", "Nhận hàng", "Bảo vệ", "Lợi ích"];
const sceneIndex = (f: number) => data.scenes.findIndex((s) => s.start + s.duration > f);
function PathBar() {
  const f = useCurrentFrame(),
    i = sceneIndex(f),
    s = data.scenes[i],
    dark = i === 1 || i === 5,
    progress = i + line(f, s.start, s.start + s.duration);
  return (
    <div
      style={{
        ...abs(0, 0, 1920, 126),
        opacity: 1 - ease(f, data.total - 134, data.total - 116),
        color: dark ? "white" : forest,
      }}
    >
      <div style={abs(96, 32)}>
        <Logo size={57} light={dark} />
      </div>
      <div
        style={{ ...abs(445, 45, 1320, 5), background: dark ? "#FFFFFF35" : "#B9D1C5", borderRadius: 10 }}
      >
        <div
          style={{
            width: Math.min(100, (progress / 6) * 100) + "%",
            height: 5,
            background: dark ? lime : teal,
          }}
        />
      </div>
      {names.map((n, j) => (
        <div
          key={j}
          style={{
            ...abs(355 + j * 220, 31, 180, 86),
            display: "flex",
            alignItems: "center",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 40,
              background: j <= i ? (dark ? lime : jade) : dark ? forest : paper,
              border: "4px solid " + (j <= i ? (dark ? lime : jade) : dark ? "#75998F" : "#A4BFB3"),
              transform: "scale(" + (i === j ? 1.24 : 0.76) + ")",
              display: "grid",
              placeItems: "center",
            }}
          >
            {j === i ? (
              <div style={{ width: 10, height: 10, borderRadius: 9, background: dark ? forest : lime }} />
            ) : null}
          </div>
          <div
            style={{
              ...text(24, i === j ? 800 : 600, dark ? "white" : forest),
              opacity: j === i ? 1 : 0.8,
            }}
          >
            {n}
          </div>
        </div>
      ))}
    </div>
  );
}
function Caption() {
  const f = useCurrentFrame(),
    cap = data.captions.find((c) => f >= c.start && f < c.end);
  if (!cap) return null;
  return (
    <div
      style={{
        ...abs(0, 909, 1920, 130),
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        opacity: 0.65 + 0.35 * line(f, cap.start, cap.start + 3),
      }}
    >
      <div
        style={{
          ...text(37, 500, "#FFFFFF"),
          letterSpacing: -0.3,
          lineHeight: 1.34,
          padding: "12px 32px 15px",
          background: "rgba(5,29,25,.93)",
          borderRadius: 22,
          whiteSpace: "pre",
          textAlign: "center",
          boxShadow: "0 0 0 1px #FFFFFF15",
        }}
      >
        {cap.text}
      </div>
    </div>
  );
}
function Wipe() {
  const f = useCurrentFrame(),
    scene = data.scenes.slice(1).find((s) => Math.abs(f - s.start) <= 9);
  if (!scene) return null;
  const x = ease(f, scene.start - 9, scene.start + 9);
  return (
    <AbsoluteFill
      style={{
        transform: "translateX(" + (-2400 + 4800 * x) + "px) skewX(-12deg)",
        background: jade,
        left: -160,
        width: 2240,
        borderLeft: "112px solid " + lime,
        borderRight: "90px solid #8cd2a9",
      }}
    />
  );
}
const Film = () => (
  <AbsoluteFill
    style={{ fontFamily: '"Be Vietnam Pro",sans-serif', background: paper, color: ink, overflow: "hidden" }}
  >
    <style>{"*{box-sizing:border-box} svg{flex-shrink:0;} body{margin:0}"}</style>
    <Audio src={staticFile("audio/mix.wav")} />
    {data.scenes.map((scene, i) => {
      const Shot = content[i];
      return (
        <Sequence name={scene.name} key={scene.name} from={scene.start} durationInFrames={scene.duration}>
          <Shot />
        </Sequence>
      );
    })}
    <PathBar />
    <Caption />
    <Wipe />
  </AbsoluteFill>
);
registerRoot(() => (
  <Composition
    id="UniWay"
    component={Film}
    durationInFrames={data.total}
    width={1920}
    height={1080}
    fps={30}
  />
));
