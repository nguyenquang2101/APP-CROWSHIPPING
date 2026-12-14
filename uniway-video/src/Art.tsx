import React from "react";
import { useCurrentFrame } from "remotion";
import {
  abs,
  amber,
  blue,
  forest,
  jade,
  lime,
  ink,
  mint,
  teal,
  paper,
  Matrix,
  ease,
  line,
  pop,
} from "./kit";

const repeat = (n: number, fn: (i: number) => React.ReactNode) =>
  Array.from({ length: n }, (_, i) => fn(i));
export function Box({ w = 245 }: { w?: number }) {
  return (
    <div style={{ position: "relative", width: w, height: w * 0.9 }}>
      <svg width="100%" height="100%" viewBox="0 0 220 198">
        <path fill="#F5AF53" d="M9 49l119-33 84 28v112l-119 34-84-32Z" />
        <path fill="#CE7035" d="M9 49l84 31v110L9 158Z" />
        <path fill="#FFE0A6" d="M9 49l119-33 84 28L93 80Z" />
        <path fill="#FFF5CC" d="M56 36l28-8 85 28-29 9Z" />
        <path fill="#FFE8B8" d="M140 65l29-9v36l-29 8Z" />
        <path stroke="#814225" strokeWidth="4" fill="none" d="M23 126l11-6 11 14m-11-12v28m-12-2 24 9" />
        <g transform="translate(107 114) skewY(-16)">
          <rect width="85" height="52" rx="5" fill="#fff" />
          <path d="M10 10h33M10 19h22m-22 9h13" stroke={forest} strokeWidth="5" />
        </g>
        <path fill={teal} d="M21 74l61 22v18L21 92Z" />
        <path stroke={lime} d="M29 81l45 16" strokeWidth="3" />
      </svg>
      <div style={{ ...abs(w * 0.685, w * 0.499), transform: "skewY(-16deg)" }}>
        <Matrix size={w * 0.165} />
      </div>
    </div>
  );
}

export function Lockers({
  door = 0,
  done = false,
  small = false,
  label = "CẦU DIỄN",
}: {
  door?: number;
  done?: boolean;
  small?: boolean;
  label?: string;
}) {
  const f = useCurrentFrame();
  return (
    <svg width="100%" height="100%" viewBox="0 0 560 470">
      <ellipse cx="284" cy="429" rx="258" ry="30" fill="#144A351C" />
      <path fill="#0C5544" d="M90 56l41-20h378v358l-41 23L90 56" />
      <path fill="#74AB97" d="M45 45l45-21h374l45 12-46 24Z" />
      <rect x="45" y="45" width="420" height="381" rx="10" fill={forest} />
      <rect x="54" y="55" width="402" height="50" rx="5" fill={jade} />
      <circle cx="80" cy="79" r="9" fill={lime} />
      <text x="100" y="87" fontSize="22" fontWeight="800" fill="white">
        UniWay
      </text>
      <text x="437" y="87" textAnchor="end" fontSize="22" fontWeight="700" fill="white">
        {label}
      </text>
      {repeat(16, (i) => {
        const x = 55 + (i % 4) * 101,
          y = 114 + Math.floor(i / 4) * 75;
        const active = i === 6;
        return (
          <g key={i} transform={"translate(" + x + " " + y + ")"}>
            <rect width="96" height="70" fill="#102A29" rx="4" />
            {i === 5 ? (
              <>
                <rect x="8" y="7" width="80" height="55" rx="5" fill="#0F6958" />
                <path d="M30 16h36v31H30Z" fill="white" />
                <path stroke={ink} strokeDasharray="6 2 2 3" strokeWidth="18" d="M36 31h24" />
                <path
                  stroke={lime}
                  strokeWidth="4"
                  d={"M21 " + (17 + line(Math.abs((f % 32) - 16), 0, 16) * 27) + "h54"}
                />
              </>
            ) : (
              <g
                transform={
                  "matrix(" +
                  (active ? 1 - door * 0.91 : 1) +
                  " " +
                  (active ? -door * 0.25 : 0) +
                  " 0 1 0 0)"
                }
              >
                <rect
                  width="96"
                  height="70"
                  fill={active ? (done ? lime : "#fec566") : i % 3 ? "#E8F5EF" : "#CEE9DC"}
                  rx="4"
                />
                <rect x="12" y="10" width="27" height="9" rx="3" fill="#427F70" opacity=".53" />
                <rect x="78" y="28" width="7" height="19" rx="3" fill="#33685B" />
                {active && (
                  <text x="44" y="49" fontSize="24" fontWeight="800" fill={forest} textAnchor="middle">
                    {done ? "✓" : "07"}
                  </text>
                )}
              </g>
            )}
          </g>
        );
      })}
      {done && (
        <g fill="none" stroke={lime} strokeWidth="5" opacity={1 - (f % 35) / 35}>
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              transform={
                "translate(" + (i * 14 + (f % 35) * 0.65) + " " + (-i * 12 - (f % 35) * 0.45) + ")"
              }
              d="M455 66q30 0 30 30"
            />
          ))}
        </g>
      )}
    </svg>
  );
}

export function Character({
  role = "student",
  w = 225,
}: {
  role?: "student" | "owner" | "client";
  w?: number;
}) {
  const f = useCurrentFrame(),
    shop = role === "owner",
    client = role === "client",
    shirt = shop ? "#FFBC6A" : client ? "#7C78D8" : blue;
  return (
    <svg width={w} height={w * 1.43} viewBox="0 0 220 318">
      <ellipse cx="105" cy="301" rx="91" ry="11" fill="#13543922" />
      <path d="M82 165L73 284m52-118 11 118" stroke={ink} strokeWidth="35" strokeLinecap="round" />
      <path
        d="M54 278h37l12 17q1 7-8 8H55Zm65 0h36l19 16q3 8-5 8h-50Z"
        fill="white"
        stroke={ink}
        strokeWidth="4"
      />
      <g transform={"translate(0 " + 2 * Math.sin(f / 15) + ")"}>
        {!client && !shop && (
          <rect
            x="20"
            y="105"
            width="70"
            height="94"
            fill="#F6A53F"
            stroke="#A95F23"
            strokeWidth="4"
            rx="22"
          />
        )}
        <path d="M50 188l10-74q3-28 46-28t46 28l5 74Z" fill={shirt} />
        <path
          d="M75 101q-24 28-14 64"
          fill="none"
          stroke={shop ? "white" : client ? "#464795" : "#FFC769"}
          strokeWidth="10"
        />
        <path d="M98 77v19q10 13 22 0V73Z" fill="#D37A52" />
        <path d="M76 76Q49 84 56 44T92 8q47-10 54 32l-1 29-18 9Z" fill="#142F2D" />
        <ellipse cx="114" cy="54" rx="34" ry="36" fill="#FFC08D" />
        <path d="M78 53l-2-26 21-15q49-5 53 27-18 0-24-12-9 20-48 26Z" fill="#142F2D" />
        {!shop && <circle cx="69" cy="32" r="22" fill="#142F2D" />}
        <circle cx="81" cy="60" r="10" fill="#F7AB80" />
        <circle cx="116" cy="53" r="3.3" fill={ink} />
        <circle cx="138" cy="51" r="3.2" fill={ink} />
        <path d="M120 69q8 6 14-2" stroke="#873E32" strokeWidth="3" strokeLinecap="round" fill="none" />
        {shop && <path d="M77 106h62v82H77Z" fill={jade} />}
        <path
          d="M144 116l13 37 18-21"
          stroke={shirt}
          strokeWidth="26"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {client || shop ? (
          <g>
            <path fill="#F4AC52" d="M92 115h98v68H92z" />
            <path fill="#FFE3A9" d="M134 115h14v29h-14z" />
            <path d="M93 167h30" stroke="#AC5A0D" strokeWidth="5" />
          </g>
        ) : (
          <g transform={"rotate(" + (11 + Math.sin(f / 14) * 4) + " 176 128)"}>
            <rect x="158" y="84" width="37" height="66" rx="6" fill="#183E38" />
            <rect x="163" y="89" width="27" height="55" rx="3" fill={mint} />
            <circle cx="177" cy="98" r="4" fill={jade} />
          </g>
        )}
        <path
          d="M61 118l6 51 52 7"
          fill="none"
          stroke={shirt}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="29"
        />
        <g fill="#FFC08D">
          <circle cx="128" cy="175" r="13" />
          <circle cx="183" cy="139" r="11" />
        </g>
      </g>
    </svg>
  );
}

export function Train({ width = 960, bus = false }: { width?: number; bus?: boolean }) {
  const f = useCurrentFrame(),
    c = bus ? amber : blue;
  return (
    <svg width={width} height={width * (bus ? 0.44 : 0.157)} viewBox={bus ? "0 0 340 150" : "0 0 960 150"}>
      {repeat(bus ? 1 : 3, (i) => (
        <g key={i} transform={"translate(" + i * 310 + " 0)"}>
          <path d="M22 118h275" stroke={ink} strokeWidth="24" />
          {[55, 254].map((k) => (
            <g key={k} transform={"translate(" + k + " 126) rotate(" + f * 5 + ")"}>
              <circle r="21" fill={ink} />
              <circle r="10" fill="#9EBFB0" />
              <path d="M-7 0H7" stroke="white" strokeWidth="3" />
            </g>
          ))}
          <path
            d="M6 40Q6 11 29 11H259Q286 11 298 39L317 84Q335 127 292 127H27Q6 127 6 107Z"
            fill={paper}
            stroke={ink}
            strokeWidth="4"
          />
          <path d="M10 42H295L314 85H10Z" fill={ink} />
          {repeat(6, (j) => (
            <g key={j}>
              <rect x={22 + 42 * j} y="48" width="34" height="31" rx="4" fill="#99DCD3" />
              <path d={"M" + (23 + 42 * j) + " 77l19-28h8l-18 28Z"} fill="#d4f2eb" opacity=".6" />
              {j % 3 !== 0 && (
                <g fill="#225A54">
                  <circle cx={41 + j * 42} cy="64" r="7" />
                  <rect x={29 + j * 42} y="71" width="23" height="8" rx="4" />
                </g>
              )}
            </g>
          ))}
          <path d="M9 91H317L316 109H9Z" fill={c} />
          <path d="M23 26h202" stroke={c} strokeWidth="8" strokeLinecap="round" />
          <path d="M101 42h42v78h-42Z" fill={c} />
          <path d="M108 50h12v31h-12zm18 0h11v31h-11Z" fill={mint} />
          <circle cx="303" cy="100" r="6" fill="#FFEE8D" />
          <path d="M276 49h18l11 29h-29Z" fill="#BBECE8" />
          <rect x="46" y="2" width="86" height="10" rx="5" fill="#4C786B" />
          {i !== 2 && !bus && <rect x="302" y="54" width="16" height="63" rx="6" fill="#295F58" />}
        </g>
      ))}
    </svg>
  );
}

export function City({ m = 0 }: { m?: number }) {
  const f = useCurrentFrame();
  return (
    <svg style={abs(0, 0)} width="1920" height="1080" viewBox="0 0 1920 1080">
      <circle cx="1478" cy="428" r="213" fill="#ffe1a1" />
      <path
        d="M-100 422Q456 170 840 410T2100 300"
        stroke="#D4EBDE"
        strokeWidth="5"
        fill="none"
        strokeDasharray="14 18"
      />
      {[0, 1, 2, 3].map((i) => (
        <g
          key={i}
          transform={"translate(" + (i * 560 + f * 0.47 - 120) + " " + (265 + (i % 2) * 76) + ")"}
          fill="#fff"
        >
          <rect width="175" height="24" rx="12" />
          <circle cx="90" r="34" />
          <circle cx="47" cy="3" r="19" />
        </g>
      ))}
      {[0, 1].map((layer) => (
        <g key={layer} transform={"translate(" + (-(f * (layer + 1) * 0.31) % 125) + " 0)"}>
          {repeat(19, (i) => {
            const h = 136 + (Math.sin(i * 32 + layer * 5) + 1) * 99 - layer * 80;
            return (
              <g key={i} transform={"translate(" + (i * 125 - 75) + " " + (705 - h) + ")"}>
                <rect width="101" height={h + 50} rx="8" fill={layer ? "#9bcbb6" : "#c6e3d4"} />
                <path
                  stroke={layer ? "#CEEADC" : "#E0F0E8"}
                  strokeWidth="52"
                  strokeDasharray="8 19"
                  d={"M47 17v" + (h - 10)}
                />
              </g>
            );
          })}
        </g>
      ))}
      <g transform="translate(1260 384)">
        <path d="M-85 337H370L340 318H-30Z" fill="#58937A" />
        {repeat(3, (i) => (
          <g key={i} transform={"translate(" + i * 31 + " " + (226 - i * 86) + ")"}>
            <rect x={0} y="0" width={278 - i * 62} height="91" fill="#FFE4AE" />
            {repeat(3, (k) => (
              <path
                key={k}
                d="M0 67V34a19 19 0 1 1 38 0v33Z"
                fill="#986344"
                transform={"translate(" + (16 + k * (100 - i * 30)) + " 10)"}
              />
            ))}
            <path
              d={
                "M-18 -19 Q5 -3 26 -22L" +
                (254 - i * 62) +
                " -22Q279 -1 " +
                (297 - i * 62) +
                " -19L" +
                (280 - i * 62) +
                " 6H0Z"
              }
              fill="#AA613D"
            />
          </g>
        ))}
        <path d="M52 45L137 8l86 37Z" fill="#8C5239" />
        <path d="M137 5v-54" stroke={forest} strokeWidth="4" />
        <path d="M139 -48h49l-5 23h-44Z" fill="#C84B3F" />
        <path d="M163-45l7 14-15-9h17l-15 9Z" fill="#FFE38B" />
      </g>
      {repeat(14, (i) => (
        <g key={i} transform={"translate(" + (160 * i - 18) + " " + (680 + Math.cos(i * 3) * 12) + ")"}>
          <path d="M0 0V98" stroke={forest} strokeWidth="12" />
          <ellipse cy="-17" rx="53" ry={69 + (i % 4) * 9} fill={i % 2 ? "#4BA678" : "#3E956F"} />
          <path d="M0 55v-86M0 23l-21-23M0 4l21-26" stroke="#225A46" fill="none" strokeWidth="5" />
        </g>
      ))}
      <path fill="#A2CC9D" d="M0 742H1920V1080H0Z" />
      <path fill="#546663" d="M0 770H1920V1080H0Z" />
      <path
        stroke="#B9CFBE"
        strokeWidth="9"
        strokeDasharray="100 46"
        strokeDashoffset={-f * 3}
        d="M0 876H1920"
      />
      {m > 0 && (
        <g transform={"translate(0 " + 320 * (1 - m) + ")"} opacity={m}>
          {repeat(5, (i) => (
            <path fill="#64897A" key={i} d={"M" + (50 + i * 461) + " 684h130l-40 51v39h-50v-39Z"} />
          ))}
          <rect x="0" y="653" width="1920" height="47" fill="#2F554B" />
          <path d="M0 664H1920" stroke="#B5D8CA" strokeWidth="12" />
        </g>
      )}
    </svg>
  );
}
export function Scooter({ i }: { i: number }) {
  const c = ["#EF9553", teal, "#4D75CA", "#E47550"][i % 4];
  const f = useCurrentFrame();
  return (
    <svg width="210" height="163" viewBox="0 0 210 163">
      {[33, 159].map((x) => (
        <g transform={"translate(" + x + " 133) rotate(" + f * 3 + ")"} key={x}>
          <circle r="27" fill={ink} />
          <circle r="13" fill="silver" />
          <path d="M0-8v16" stroke={ink} strokeWidth="4" />
        </g>
      ))}
      <path
        d="M11 119Q11 72 76 79l37 32h19l-8-54h22l29 57h-27l-8 17H78Z"
        fill={c}
        stroke={ink}
        strokeWidth="5"
      />
      <path d="M49 74h48" stroke={ink} strokeWidth="15" strokeLinecap="round" />
      <path
        d="M81 38l3 38 32 11-8 30h16"
        stroke={ink}
        strokeWidth="17"
        fill="none"
        strokeLinejoin="round"
      />
      <path d="M77 37l-8 39 28 1-5-29 31 16 6-9-34-24Z" fill={c} />
      <circle cx="91" cy="23" r="19" fill="#F9B883" />
      <path d="M70 27Q73-7 101 5l16 11-25 2-4 13Z" fill={c} stroke={ink} strokeWidth="4" />
      <rect x="1" y="28" width="62" height="53" rx="5" fill="#F6AF58" />
      <path stroke="#FFEAAD" strokeWidth="13" d="M34 27v24" />
      <circle cx="143" cy="65" r="8" fill="white" />
    </svg>
  );
}
