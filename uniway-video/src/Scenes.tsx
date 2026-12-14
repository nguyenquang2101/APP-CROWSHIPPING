import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import {
  Smartphone,
  PhoneMissed,
  ShoppingBag,
  PackageCheck,
  TrainFront,
  BusFront,
  ShieldCheck,
  Route,
  ArrowRight,
  MapPin,
  GraduationCap,
  Store,
  Camera,
  TicketCheck,
  Check,
  UserRound,
  ScanLine,
  Box as Cube,
  Bell,
  ClipboardCheck,
  Leaf,
  Smile,
  Navigation,
  Coins,
  Wallet,
  LockKeyhole,
  MessagesSquare,
  PackageOpen,
  Package,
  Network,
  Users,
  ScanEye,
  LocateFixed,
  Layers,
  HandCoins,
  ChevronRight,
  Sparkles,
  Shield,
  UserCheck,
  Clock,
  FileCheck,
  MapPinned,
  Radio,
  LockKeyholeOpen,
  Truck,
  MapPinOff,
  History,
  Scale,
} from "lucide-react";
import {
  forest,
  teal,
  jade,
  muted,
  lime,
  mint,
  amber,
  blue,
  ink,
  paper,
  abs,
  row,
  text,
  pop,
  lift,
  ease,
  line,
  panel,
  In,
  Tick,
  Logo,
  Heading,
  Phone,
  Badge,
  Dot,
  Matrix,
  movement,
} from "./kit";
import { Box, Train, City, Scooter, Lockers, Character } from "./Art";
const repeat = (n: number, cb: (i: number) => React.ReactNode) =>
  Array.from({ length: n }, (_, i) => cb(i));
export function Opening() {
  const f = useCurrentFrame(),
    m = ease(f, 114, 151);
  return (
    <AbsoluteFill style={{ background: "linear-gradient(150deg,#f6f9ef,#d5f2ee)" }}>
      <City m={m} />
      <div
        style={{ ...abs(0, 0, 1920, 550), background: "linear-gradient(170deg,#f5f7f4 16%,#f5f7f400 68%)" }}
      />
      <In at={2} exit={131} style={abs(102, 196, 1040)}>
        <Badge>
          <MapPin size={29} /> Hà Nội · Giờ cao điểm
        </Badge>
        <div style={{ ...text(92, 800), marginTop: 20, lineHeight: 1.19 }}>
          Một cuộc gọi nhỡ.
          <br />
          <span style={{ color: amber }}>Thêm một vòng xe.</span>
        </div>
      </In>
      <In
        at={13}
        exit={123}
        style={{ ...abs(1164, 190, 647), ...panel(39), padding: "30px 35px", ...row(23) }}
      >
        <div style={{ transform: "rotate(" + Math.sin(f * 1.3) * (f < 40 ? 8 : 0) + "deg)" }}>
          <Dot bg="#FFE7D8" color="#BB4018" size={96}>
            <PhoneMissed size={51} />
          </Dot>
        </div>
        <div>
          <div style={text(34)}>Khách chưa nghe máy</div>
          <div style={{ ...text(30, 600, amber), marginTop: 8 }}>Hẹn giao lại</div>
        </div>
      </In>
      <In
        at={27}
        exit={128}
        style={{ ...abs(1138, 365, 693, 195), ...panel(30, "#F8FBF5F5"), overflow: "hidden" }}
      >
        <svg width={693} height={195}>
          <path
            d="M-10 20L739 160 M28 212L315 -19 M103 0L76 210 M478 -20L574 212 M-90 133L780 62 M120 214L445 -32"
            stroke="#dfeae2"
            strokeWidth="16"
            fill="none"
          />
          <path d="M593 -10Q506 48 600 89T610 201" fill="none" stroke="#87CCDD" strokeWidth="37" />
          <path d="M397 38q62-41 110 5t-48 31q-93-11-62-36" fill="#9FDDE0" />
          <path
            d="M69 113H220L298 51H367L464 130H541"
            stroke="#B45309"
            strokeWidth="9"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            strokeDasharray="560"
            strokeDashoffset={560 * (1 - ease(f, 30, 79))}
          />
          <path
            d="M539 145H428L356 88H323L239 151H69"
            stroke="#BB4018"
            strokeWidth="6"
            strokeDasharray="10 11"
            strokeDashoffset={-f * 2}
            fill="none"
            opacity={ease(f, 79, 94)}
          />
          <circle cx={69} cy={113} r={14} fill={jade} />
          <circle cx={541} cy={130} r={14} fill={amber} />
          <text x={35} y={81} fontSize={26} fontWeight={700} fill={forest}>
            Cửa hàng
          </text>
          <text x={348} y={180} fontSize={25} fontWeight={700} fill={forest}>
            Cầu Giấy
          </text>
        </svg>
      </In>
      <div style={{ opacity: 1 - m, ...abs(0, 0) }}>
        {repeat(10, (i) => (
          <div
            key={i}
            style={{
              ...abs(
                i * 211 - 167 + f * 0.8 + 13 * Math.sin(f / 28 + i),
                596 + (i % 2) * 54 + Math.sin(f * 0.17 + i) * 2,
              ),
              transform: "scale(.86)",
            }}
          >
            <Scooter i={i} />
          </div>
        ))}
        {repeat(9, (i) => (
          <div
            key={i}
            style={{
              ...abs(
                i * 269 - 128 + f * 0.54 + 6 * Math.sin(f / 10 + i),
                692 + Math.sin(f * 0.18 + i) * 1.7,
              ),
            }}
          >
            <Scooter i={i + 2} />
            {repeat(4, (k) => {
              const a = ((f + k * 17 + i * 5) % 64) / 64;
              return (
                <div
                  key={k}
                  style={{
                    ...abs(-a * 125, 129 - a * 119, 19 + a * 68, 19 + a * 68),
                    borderRadius: "100%",
                    background: "#DFE3DF",
                    opacity: (1 - a) * 0.64,
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <In at={131} exit={277} style={abs(96, 165, 1350)}>
        <div style={text(79, 800)}>Cùng tuyến đến trường</div>
        <div style={{ ...row(), marginTop: 28 }}>
          {["Metro 2A", "Metro 3", "Xe buýt"].map((t, i) => (
            <Badge key={t} sz={29} bg={[jade, blue, amber][i]} fg="white">
              {i === 2 ? <BusFront /> : <TrainFront />}
              {t}
            </Badge>
          ))}
        </div>
      </In>
      <In at={272} style={abs(100, 165, 1170)}>
        <Logo size={117} />
        <div style={{ ...text(54, 800), marginTop: 18 }}>
          Biến chuyến đi học hằng ngày thành
          <br />
          mạng lưới giao hàng xanh
        </div>
      </In>
      {f > 106 && (
        <>
          <div style={abs(-1160 + (f - 106) * 10.8, 476, 1150)}>
            <Train width={1150} />
          </div>
          <div style={abs(-500 + (f - 106) * 10, 692, 435)}>
            <Train width={432} bus />
          </div>
          <div style={{ ...abs(0, 878, 1920, 202), background: "#D4E5CF" }} />
          <In at={148} style={abs(173, 534)}>
            <Character w={240} />
          </In>
          <In at={162} style={abs(12, 614)}>
            <Character w={180} role="client" />
          </In>
        </>
      )}
    </AbsoluteFill>
  );
}

const nodes = [
  { x: 103, y: 282, title: "Cửa hàng", note: "Kiện nhỏ ≤ 2 kg", icon: Store, at: 8 },
  { x: 1275, y: 282, title: "Tủ & quầy ký gửi", note: "Tủ 24/7 · Quầy PUDO", icon: LockKeyhole, at: 44 },
  { x: 103, y: 574, title: "Sinh viên", note: "Tiện tuyến đi học", icon: GraduationCap, at: 117 },
  { x: 1275, y: 574, title: "Người nhận", note: "Chọn giờ lấy hàng", icon: UserCheck, at: 157 },
];
export function NetworkScene() {
  const f = useCurrentFrame(),
    focus = ease(f, 208, 241);
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 47%, #176b54 0%, #0B3B2E 62%)" }}>
      <Heading hint="5 bên" title="Một mạng lưới giao nhận" dark />
      <svg width={1920} height={1080} style={abs(0, 0)}>
        {[255, 343, 443].map((r) => (
          <circle
            key={r}
            cx={960}
            cy={516}
            r={r + (f % 120) / 5}
            fill="none"
            stroke="#D9F99D"
            strokeOpacity=".13"
            strokeWidth="2"
            strokeDasharray="7 17"
          />
        ))}
        {nodes.map(({ x, y, at }, i) => {
          const x1 = i % 2 ? x : x + 542,
            y1 = y + 87;
          const d = "M" + x1 + " " + y1 + " Q960 " + y1 + " 960 515";
          return (
            <g key={i} opacity={line(f, at, at + 9)}>
              <path d={d} stroke="#56a08d" strokeWidth="7" fill="none" />
              <path
                d={d}
                stroke={lime}
                strokeWidth="7"
                strokeDasharray="12 30"
                strokeLinecap="round"
                strokeDashoffset={-f * 2.4}
                fill="none"
              />
            </g>
          );
        })}
        <g opacity={ease(f, 40, 65)}>
          <path
            d="M375 287V272Q375 246 410 246H1511Q1544 246 1544 278V291"
            fill="none"
            stroke="#FAA847"
            strokeWidth="7"
            strokeDasharray="13 14"
            strokeDashoffset={-f * 2.5}
            strokeLinecap="round"
          />
          <g transform={"translate(" + (414 + 1090 * line((f + 10) % 117, 0, 116)) + " 245)"}>
            <rect x="-15" y="-14" width={30} height={28} rx={4} fill="#FFBB61" />
            <rect x="-4" y="-14" width={8} height={12} fill="#fff1CE" />
          </g>
        </g>
        <path
          d="M1544 448V522 M1544 495H375V589 M375 522H1544"
          fill="none"
          stroke="#FAA847"
          strokeWidth="7"
          strokeDasharray="13 14"
          strokeDashoffset={-f * 2.5}
          strokeLinecap="round"
          opacity={ease(f, 114, 134)}
        />
        <path
          d="M1544 522V590"
          fill="none"
          stroke="#FAA847"
          strokeWidth="7"
          strokeDasharray="13 14"
          strokeDashoffset={-f * 2.5}
          strokeLinecap="round"
          opacity={ease(f, 154, 174)}
        />
        <path
          d="M960 675V767 M375 735Q375 767 424 767H1494 M1810 366Q1870 366 1870 423V713Q1870 766 1811 766H1494"
          fill="none"
          stroke="#F7FEF5"
          strokeWidth="5"
          opacity={ease(f, 230, 285)}
          strokeDasharray="22 8"
          strokeDashoffset={f * 2}
        />
      </svg>
      {nodes.map(({ x, y, at, icon: I, title, note }, i) => (
        <In key={i} at={at} style={{ ...abs(x, y, 542, 174), ...panel(32), ...row(24), paddingLeft: 31 }}>
          <Dot
            bg={["#FFE6BC", "#DEF4EB", "#E5EBFF", "#E4EFCD"][i]}
            color={[amber, jade, blue, jade][i]}
            size={99}
          >
            <I size={55} strokeWidth={1.9} />
          </Dot>
          <div>
            <div style={text(39, 800)}>{title}</div>
            <div style={{ ...text(28, 500, muted), marginTop: 10 }}>{note}</div>
          </div>
        </In>
      ))}
      <In at={1} style={abs(715, 319, 490, 370)}>
        <div
          style={{
            ...abs(20, 0, 450, 350),
            ...panel(65, forest),
            border: "4px solid " + lime,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 20,
            transform: "scale(" + (1 + 0.047 * focus) + ")",
          }}
        >
          <Logo light size={76} />
          <div style={text(34, 700, "white")}>Trung tâm điều phối</div>
          <Badge sz={28} bg={lime}>
            <Sparkles size={31} /> Gemini AI
          </Badge>
          <div style={text(25, 600, mint)}>Ghép tuyến · Giám sát · Đối soát</div>
        </div>
      </In>
      <In
        at={56}
        exit={228}
        style={{ ...abs(0, 801, 1920), textAlign: "center", ...text(31, 600, "#F0FFDF") }}
      >
        Viettel SmartBox　 •　 VNPost Post Smart　 •　 SantaPocket　 •　 Quầy PUDO cổng trường
      </In>
      <In at={226} style={{ ...abs(0, 800, 1920), ...row(72), justifyContent: "center" }}>
        {["Kiện hàng", "Thông tin & 4 ảnh", "Tiền công & phí"].map((s, i) => (
          <div key={s} style={{ ...row(), ...text(32, 700, "white") }}>
            <div
              style={{ height: 8, width: 64, background: ["#FAB447", lime, "white"][i], borderRadius: 7 }}
            />
            {s}
          </div>
        ))}
      </In>
    </AbsoluteFill>
  );
}

function Checkpoint({ n, desc }: { n: number; desc: string }) {
  return (
    <div
      style={{
        ...row(15),
        ...panel(26, forest),
        padding: "19px 24px",
        width: "fit-content",
        ...text(29, 700, "white"),
      }}
    >
      <Camera color={lime} size={35} />
      Ảnh {n}/4 <span style={{ color: mint }}>·</span> {desc}
      <Tick size={38} />
    </div>
  );
}
function KioskArt({
  f,
  deposit = true,
  at,
  label,
}: {
  f: number;
  deposit?: boolean;
  at: number;
  label: string;
}) {
  const a = ease(f, at, at + 30),
    u = deposit ? a : 1 - a;
  const door = ease(f, at - 14, at) * (1 - ease(f, at + 28, at + 41));
  return (
    <div style={{ ...abs(0, 0, 770, 565) }}>
      <div style={abs(196, 0, 575, 495)}>
        <Lockers door={door} done={f >= at + 40} label={label} />
      </div>
      <div
        style={{
          ...abs(9 + 362 * u, 190 - 102 * u, 277),
          opacity: (1 - ease(u, 0.9, 1)) * (at === 339 ? 1 - ease(f, 352, 365) : 1),
          transform: "scale(" + (1 - 0.7 * u) + ") rotate(" + Math.sin(Math.PI * u) * -5 + "deg)",
        }}
      >
        <Box w={273} />
      </div>
      <div
        style={{
          ...abs(275, 137, 183, 182),
          border: "5px solid " + lime,
          background: "#A9FF991C",
          borderRadius: 18,
          opacity: ease(f, at - 29, at - 17) * (1 - ease(f, at - 4, at + 7)),
        }}
      >
        <div
          style={{
            ...abs(0, 159 * ease(f, at - 24, at), 172, 8),
            background: lime,
            boxShadow: "0 0 16px #B1FF90",
          }}
        />
      </div>
    </div>
  );
}
function Dots({ n }: { n: number }) {
  return (
    <div style={row(9)}>
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          style={{ width: 46, height: 8, borderRadius: 8, background: i < n ? jade : "#CAD7D3" }}
        />
      ))}
    </div>
  );
}

export function Merchant() {
  const f = useCurrentFrame(),
    sent = f >= 376;
  return (
    <AbsoluteFill>
      <Heading hint="Bước 1" title="Gửi sách ở ga Cầu Diễn" />
      <In at={3} style={{ ...abs(98, 266, 869, 595), ...panel(), overflow: "hidden" }}>
        <div
          style={{ ...row(18), padding: "20px 32px", background: forest, justifyContent: "space-between" }}
        >
          <Logo size={47} light />
          <span style={text(26, 600, "white")}>Cửa hàng　/　Tạo đơn</span>
        </div>
        <div style={{ padding: "25px 34px" }}>
          <div style={{ ...row(13), ...text(27, 700, muted) }}>
            <MessagesSquare size={28} /> Tin nhắn của khách
          </div>
          <div
            style={{
              ...text(30, 500),
              padding: "19px 24px",
              borderRadius: "9px 26px 26px 26px",
              background: "#E5EDE8",
              marginTop: 14,
              minHeight: 116,
            }}
          >
            {"“Gửi giúp mình cuốn giáo trình 1 kg đến tủ ga Cầu Giấy nhé!”".slice(
              0,
              Math.floor(72 * ease(f, 26, 94)),
            )}
            {f < 88 ? "▏" : ""}
          </div>
          <In at={119} style={{ ...row(), marginTop: 21 }}>
            <Badge bg="#E5EDFF" fg={blue}>
              <Sparkles size={28} />
              Gemini AI
            </Badge>
            <span style={text(27, 700, blue)}>{f < 168 ? "Đang đọc tin nhắn…" : "Đã điền thông tin"}</span>
          </In>
          <div style={{ marginTop: 10 }}>
            {["Giáo trình", "Ga Cầu Diễn", "Ga Cầu Giấy"].map((s, i) => (
              <In
                at={159 + i * 20}
                key={s}
                style={{ ...row(18), height: 64, borderBottom: "2px solid #E3EDE6" }}
              >
                <span style={{ width: 161, ...text(27, 500, muted) }}>
                  {["Kiện hàng", "Tủ gần nhất", "Tủ nhận"][i]}
                </span>
                <span style={text(29)}>{s}</span>
                {i === 0 && (
                  <div style={{ ...row(10), ...text(26, 700, jade), marginLeft: "auto" }}>
                    1 kg / 2 kg
                    <Tick />
                  </div>
                )}
                {i === 1 && <span style={{ marginLeft: "auto", ...text(25, 700, blue) }}>Metro 3</span>}
                {i === 2 && <span style={{ marginLeft: "auto", ...text(25, 700, jade) }}>0đ COD</span>}
              </In>
            ))}
          </div>
        </div>
      </In>
      <In at={14} exit={249} style={abs(1027, 276, 750, 560)}>
        <div style={{ ...abs(35, 22, 699, 500), borderRadius: 270, background: "#DCEFE0" }} />
        <div style={{ ...abs(28, 101), transform: "translateY(" + 6 * Math.sin(f / 21) + "px)" }}>
          <Character w={291} role="owner" />
        </div>
        <div style={abs(246, 59, 470, 412)}>
          <Lockers />
        </div>
        <div style={abs(315, 464)}>
          <Badge sz={28} bg={blue} fg="white">
            <TrainFront size={29} /> Metro 3 <ArrowRight /> Cầu Giấy
          </Badge>
        </div>
      </In>
      <In at={244} style={abs(1042, 259, 790, 590)}>
        <KioskArt f={f} at={336} label="CẦU DIỄN" />
        <In at={254} exit={366} style={abs(30, 33)}>
          <Badge bg="#ffedc8" fg="#844417">
            Tem QR / VOID
          </Badge>
        </In>
        <In at={290} style={abs(52, 503)}>
          <Checkpoint n={1} desc={sent ? "Đã khóa tủ và báo về UniWay" : "AI nhận rõ tem niêm phong"} />
        </In>
      </In>
    </AbsoluteFill>
  );
}

function RouteBoard({ f }: { f: number }) {
  const a = ease(f, 355, 515),
    at = 231 + 1450 * a,
    ss = ["Cầu Diễn", "Lê Đức Thọ", "ĐH Quốc gia", "Chùa Hà", "Cầu Giấy"];
  return (
    <div style={abs(0, 0, 1920, 900)}>
      <Heading hint="Metro 3" title="Hành trình tự cập nhật theo ga" />
      <div style={{ ...abs(1391, 158), ...row(12) }}>
        <Badge sz={27} bg={blue} fg="white">
          <LocateFixed size={30} /> Vùng GPS · 150 m
        </Badge>
      </div>
      <div style={{ ...abs(90, 276, 1740, 589), ...panel(42), overflow: "hidden" }}>
        <svg width="1740" height="510" style={abs(0, 0)}>
          {repeat(20, (i) => (
            <rect
              key={i}
              x={i * 96 - 50 - a * 85}
              y={42 + 68 * (1 + Math.sin(i * 7))}
              rx="9"
              width="82"
              height="210"
              fill={i % 2 ? "#EEF5F2" : "#E0F0EA"}
            />
          ))}
          <path fill="#fff" d="M0 254H1740V490H0Z" />
          <path d="M141 245H1591" stroke="#CEDBEF" strokeWidth="15" strokeLinecap="round" />
          <path
            d="M141 245H1591"
            stroke={blue}
            strokeWidth="15"
            strokeLinecap="round"
            strokeDasharray={1450}
            strokeDashoffset={1450 * (1 - a)}
          />
          {ss.map((s, i) => (
            <g key={s} transform={"translate(" + (141 + i * 362.5) + " 245)"}>
              <circle
                r={46 + Math.sin(f / 6) * 7}
                fill={blue}
                opacity={Math.max(0, 1 - Math.abs(a * 4 - i) * 2) * 0.19}
              />
              <circle r="21" stroke={a * 4 >= i - 0.02 ? blue : "#A0ADCC"} strokeWidth="9" fill="white" />
              <text
                textAnchor="middle"
                y="92"
                fontSize={32}
                fontWeight={700}
                fill={a * 4 >= i - 0.02 ? blue : muted}
              >
                {s}
              </text>
            </g>
          ))}
        </svg>
        <div style={abs(0, 0, 1740, 249)}>
          <div style={abs(0, 0, 1740, 245)}>
            <div style={{ ...abs(0, 0), width: "100%", height: "100%" }}>
              <div style={abs((at - 231) * 0.79 + 6, 125)}>
                <Train width={558} />
              </div>
            </div>
          </div>
        </div>
        <div style={{ ...abs(54, 406, 1632), ...row(30) }}>
          {[Store, UserRound, Radio].map((I, i) => (
            <div
              key={i}
              style={{
                ...row(22),
                ...panel(24, "#E9F5EE"),
                width: 524,
                height: 135,
                padding: "18px 29px",
                boxShadow: "none",
              }}
            >
              <Dot size={80} bg={forest} color={lime}>
                <I size={41} />
              </Dot>
              <div>
                <div style={text(26, 500, muted)}>{["Cửa hàng", "Người nhận", "Điều phối viên"][i]}</div>
                <div style={{ ...text(29), marginTop: 9, ...row(12) }}>
                  <span
                    style={{
                      background: jade,
                      borderRadius: 30,
                      width: 17,
                      height: 17,
                      opacity: 0.75 + 0.25 * Math.cos(f / 5),
                    }}
                  />
                  {ss[Math.min(4, Math.floor(4 * a + 0.055))]}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Student() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <In at={0} exit={358} style={abs(0, 0, 1920, 900)}>
        <div style={abs(103, 165)}>
          <Badge bg={forest} fg="white" sz={29}>
            Bước 2　·　Sinh viên
          </Badge>
        </div>
        <div
          style={{
            ...abs(103, 253, 1240),
            ...text(66, 800),
            ...movement(f, f < 140 ? 0 : f < 229 ? 140 : 229, 18),
          }}
        >
          {f < 140 ? "Một chạm nhận đơn" : f < 229 ? "Tìm tủ ngay cửa ra ga" : "Kiểm tra tem trước khi đi"}
        </div>
        <In at={3} exit={144} style={abs(103, 349, 1130, 517)}>
          <div style={{ ...abs(185, 0, 810, 503), borderRadius: 500, background: "#DFEFE3" }} />
          <div style={abs(34, 14)}>
            <Character w={344} />
          </div>
          <div style={abs(505, 94)}>
            <Badge bg={blue} fg="#fff" sz={29}>
              <TrainFront size={31} /> Metro 3
            </Badge>
            <div style={{ ...text(50, 800), marginTop: 23 }}>Cầu Diễn → Cầu Giấy</div>
            <div style={{ ...row(), ...text(33, 500, muted), marginTop: 28 }}>
              <GraduationCap size={39} /> Cùng đường đến lớp của Linh
            </div>
          </div>
          <div style={abs(347 + f * 0.45, 325)}>
            <Train width={764} />
          </div>
        </In>
        <In at={139} style={abs(141, 358, 1050, 500)}>
          <div style={abs(240, -4, 770, 510)}>
            <KioskArt f={f} at={201} label="CẦU DIỄN" deposit={false} />
          </div>
          <div style={abs(-40, 35)}>
            <Character w={280} />
          </div>
          <In at={244} style={abs(238, 413)}>
            <Checkpoint n={2} desc="AI xác nhận tem nguyên vẹn" />
          </In>
        </In>
        <div style={abs(1301, 157)}>
          <Phone w={477} h={718}>
            <div style={{ padding: "4px 25px" }}>
              <div style={{ ...row(), justifyContent: "space-between" }}>
                <Logo size={43} />
                <Bell size={29} color={jade} />
              </div>
              <div style={{ ...text(36, 800), margin: "28px 0 17px" }}>
                {f < 140 ? "Đơn tiện đường" : "Đang giao"}
              </div>
              {f < 140 ? (
                <>
                  <div style={{ ...panel(21, forest), padding: 23 }}>
                    <div style={{ ...row(12), ...text(24, 600, "white") }}>
                      <TrainFront /> Metro 3 · Cùng tuyến
                    </div>
                    <div style={{ ...text(53, 800, lime), marginTop: 15 }}>+20.000đ</div>
                    <div style={{ ...row(12), ...text(29, 600, "white"), marginTop: 16 }}>
                      1 kg　·　0đ COD
                    </div>
                  </div>
                  <div style={{ ...text(28, 600), padding: "22px 10px", lineHeight: 1.85 }}>
                    ◉　Ga Cầu Diễn
                    <br />
                    ◉　Ga Cầu Giấy
                  </div>
                  <div
                    style={{
                      ...row(),
                      justifyContent: "center",
                      height: 76,
                      borderRadius: 22,
                      background: f > 132 ? lime : jade,
                      ...text(31, 700, f > 132 ? forest : "white"),
                      transform: "scale(" + (1 - 0.06 * Math.sin(Math.PI * line(f, 119, 137))) + ")",
                    }}
                  >
                    {f > 132 ? "Đã nhận đơn" : "Nhận đơn"}
                    <ArrowRight />
                  </div>
                  <div
                    style={{
                      ...abs(300, 527, 80, 80),
                      border: "5px solid " + lime,
                      borderRadius: "50%",
                      transform: "scale(" + 2 * line(f, 119, 140) + ")",
                      opacity: 1 - line(f, 123, 140),
                    }}
                  />
                </>
              ) : f < 229 ? (
                <In at={140}>
                  <div style={{ height: 233, overflow: "hidden", borderRadius: 24, background: "#E3F1E6" }}>
                    <div style={{ position: "relative", height: "100%" }}>
                      <Lockers />
                      <div
                        style={{
                          ...abs(13, 10),
                          background: blue,
                          padding: 6,
                          ...text(19, 700, "white"),
                          borderRadius: 7,
                        }}
                      >
                        Lối ra ↗
                      </div>
                    </div>
                  </div>
                  <div style={{ ...text(28), marginTop: 17 }}>Cửa ra ga Cầu Diễn</div>
                  <div style={{ ...row(24), marginTop: 24 }}>
                    <Matrix size={118} />
                    <div style={text(25, 600, muted)}>
                      Quét mã mở tủ<div style={text(35)}>Ngăn 07</div>
                    </div>
                  </div>
                </In>
              ) : (
                <In at={229}>
                  <div
                    style={{
                      position: "relative",
                      borderRadius: 20,
                      background: "#E3F1E6",
                      height: 224,
                      display: "grid",
                      placeItems: "center",
                      overflow: "hidden",
                    }}
                  >
                    <Box w={224} />
                    <div style={{ ...abs(0, 220 * line(f, 229, 271), "100%", 5), background: "#76FF98" }} />
                  </div>
                  <div style={{ ...text(28), ...row(14), marginTop: 17 }}>
                    <Tick /> Tem còn nguyên
                  </div>
                  <div
                    style={{
                      ...text(26, 600, amber),
                      lineHeight: 1.35,
                      marginTop: 20,
                      padding: 18,
                      borderRadius: 20,
                      background: "#FFF1D6",
                    }}
                  >
                    Bạn được từ chối miễn phí nếu hộp hư hỏng.
                  </div>
                </In>
              )}
            </div>
          </Phone>
        </div>
      </In>
      <In at={353} style={abs(0, 0, 1920, 900)}>
        <RouteBoard f={f} />
      </In>
    </AbsoluteFill>
  );
}

export function Arrival() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Heading hint="Bước 3" title="Cầu Giấy · Hàng đã đến nơi" />
      <In at={2} exit={242} style={abs(96, 270, 1720, 605)}>
        <div style={{ ...abs(0, 0, 863, 593), ...panel(38, "#E1F0E7"), boxShadow: "none" }}>
          <div style={abs(54, 0)}>
            <KioskArt f={f} at={47} label="CẦU GIẤY" />
          </div>
          <In at={70} style={abs(113, 488)}>
            <Checkpoint n={3} desc="Đã gửi vào tủ đích" />
          </In>
        </div>
        <div style={abs(929, 5, 784, 588)}>
          <In at={21} style={{ ...row(24), ...panel(28), height: 134, padding: "20px 28px" }}>
            <Dot bg={f < 108 ? "#E8EEFC" : mint}>
              {f < 108 ? <ScanLine size={44} color={blue} /> : <MapPinOff size={45} />}
            </Dot>
            <div style={text(34)}>{f < 108 ? "Quét mã, đặt sách vào tủ" : "Tự động tắt GPS"}</div>
          </In>
          <In at={110} style={{ ...panel(32, forest), marginTop: 26, padding: "31px 38px" }}>
            <div style={{ ...row(18), ...text(31, 700, "white") }}>
              <Wallet size={42} /> Ví sinh viên{" "}
              <div style={{ marginLeft: "auto" }}>
                <Badge sz={23} bg="#FFE7A3">
                  Hạng Vàng
                </Badge>
              </div>
            </div>
            <div style={{ marginTop: 17, ...text(70, 800, lime) }}>
              +{Math.round(20 * ease(f, 127, 162))}.000đ
            </div>
            <div style={{ ...text(27, 500, "white"), marginTop: 11 }}>Ghi có ngay khi đủ điều kiện</div>
          </In>
          <In at={168} style={{ ...panel(26), marginTop: 25, padding: "26px 28px", ...row(19) }}>
            <Dot bg="#FFEBC6" color={amber}>
              <HandCoins size={42} />
            </Dot>
            <div>
              <div style={text(32)}>Phí cho đối tác tủ / PUDO</div>
              <div style={{ ...text(25, 500, muted), marginTop: 5 }}>Tự động ghi nhận để đối soát</div>
            </div>
          </In>
        </div>
      </In>
      <In at={237} style={abs(112, 264, 1710, 610)}>
        <div style={abs(5, 0, 742, 594)}>
          <div style={{ ...panel(32), padding: "32px 35px", height: 560 }}>
            <div style={{ ...row(16), justifyContent: "space-between" }}>
              <Logo size={52} />
              <Badge sz={25} bg={mint}>
                <Bell size={26} />
                Tra cứu đơn
              </Badge>
            </div>
            <div style={{ ...text(40, 800), margin: "34px 0 10px" }}>Mời bạn đến nhận sách</div>
            <div style={{ ...row(9), ...text(29, 600, blue) }}>
              <MapPin size={31} /> Ga Cầu Giấy · Tủ 07
            </div>
            <div style={{ ...text(25, 500, muted), margin: "31px 0 14px" }}>Mã nhận hàng dùng một lần</div>
            <div style={{ ...row(12) }}>
              {"538204".split("").map((s, i) => (
                <In
                  key={i}
                  at={262 + i * 3}
                  style={{
                    width: 99,
                    height: 99,
                    display: "grid",
                    placeItems: "center",
                    ...text(54, 800),
                    borderRadius: 21,
                    background: "#E6F4E9",
                  }}
                >
                  {s}
                </In>
              ))}
            </div>
            <div style={{ ...row(14), marginTop: 30 }}>
              <Badge fg="white" bg={jade} sz={26}>
                <Clock />
                Lấy hàng 24/7
              </Badge>
              <Badge sz={26} bg="#E4EEFF" fg={blue}>
                <Users /> Ủy quyền lấy hộ
              </Badge>
            </div>
          </div>
        </div>
        <div style={abs(845, 0, 847, 578)}>
          <div style={abs(65, -8, 800, 497)}>
            <KioskArt f={f} at={339} label="CẦU GIẤY" deposit={false} />
          </div>
          <In at={354} style={abs(-14, 15)}>
            <Character role="client" w={305} />
          </In>
          <In at={370} style={abs(34, 482)}>
            <Checkpoint n={4} desc="Khách xác nhận sách nguyên vẹn" />
          </In>
        </div>
      </In>
    </AbsoluteFill>
  );
}
const barriers = [
  { name: "Phòng ngừa", desc: ["Tối đa 2 kg", "Không hàng cấm", "Không thu hộ"], I: PackageCheck, at: 3 },
  { name: "Bằng chứng", desc: ["4 mốc ảnh", "Lịch sử đóng,", "mở từng ngăn tủ"], I: Camera, at: 70 },
  { name: "Bảo hiểm", desc: ["Bảo hiểm vi mô", "Quyền lợi theo", "gói bảo vệ"], I: FileCheck, at: 178 },
  { name: "Phân xử", desc: ["Gemini đối chiếu", "Quản trị viên", "ra quyết định"], I: Scale, at: 266 },
];
export function Safety() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "radial-gradient(ellipse at 44% 62%,#14644F,#0B3B2E 72%)" }}>
      <Heading hint="An tâm" title="Bốn lớp bảo vệ cho mỗi kiện hàng" dark />
      <svg style={abs(0, 0)} width="1920" height="900">
        <path d="M160 732H1760" fill="none" stroke="#649283" strokeWidth={9} />
        <path
          d="M160 732H1760"
          stroke={lime}
          strokeDasharray="1600"
          strokeDashoffset={1600 * (1 - ease(f, 0, 285))}
          strokeWidth={9}
        />
      </svg>
      {barriers.map(({ at, name, I, desc }, i) => {
        const left = 93 + i * 443,
          p = pop(f, at);
        return (
          <In at={5 + i * 5} key={i} style={abs(left, 293, 405, 560)}>
            <div
              style={{
                ...panel(34, f < at ? "#235547" : paper),
                height: 393,
                textAlign: "center",
                boxShadow: "none",
                transform: "translateY(" + (1 - p) * 12 + "px)",
              }}
            >
              <svg width="152" height="161" style={{ marginTop: 19 }} viewBox="0 0 150 161">
                <path
                  d="M75 4L139 27V75Q139 126 75 154Q11 126 11 75V27Z"
                  fill={f < at ? "#37695c" : jade}
                  stroke={f < at ? "#699788" : lime}
                  strokeWidth={6}
                  strokeLinejoin="round"
                />
              </svg>
              <div style={abs(169, 58)}>
                <I size={67} strokeWidth={1.9} color={f < at ? "#C0D9D2" : lime} />
              </div>
              <div style={{ ...text(39, 800, f < at ? "white" : forest), marginTop: 13 }}>{name}</div>
              <div
                style={{ ...text(28, 500, f < at ? "#D0E9DF" : muted), marginTop: 14, lineHeight: 1.28 }}
              >
                {desc.map((d, j) => (
                  <div key={j}>{d}</div>
                ))}
              </div>
            </div>
            <div
              style={{
                ...abs(169, 407, 67, 66),
                borderRadius: 66,
                ...text(29, 800, f < at ? "white" : forest),
                background: f >= at ? lime : teal,
                display: "grid",
                placeItems: "center",
              }}
            >
              {f > at + 16 ? <Check size={39} strokeWidth={3} /> : i + 1}
            </div>
          </In>
        );
      })}
      <In at={85} style={{ ...abs(0, 797, 1920), ...row(32), justifyContent: "center" }}>
        {["Gửi tại ga đi", "Kiểm tra tem", "Gửi tại ga đích", "Khách nhận hàng"].map((s, i) => (
          <div key={s} style={{ ...row(12), ...text(29, 600, "white") }}>
            <Camera color={lime} size={30} />
            {i + 1}. {s}
            {i < 3 && <ChevronRight size={31} color={lime} />}
          </div>
        ))}
      </In>
    </AbsoluteFill>
  );
}

const benefits = [
  {
    n: "01",
    ico: Store,
    label: "Cửa hàng và đối tác",
    v: "Bớt giao lại",
    sub: "Giảm chi phí đi lại, tận dụng ngăn tủ trống.",
    at: 8,
    bg: "#FFEAC6",
    fg: amber,
  },
  {
    n: "02",
    ico: Clock,
    label: "Người nhận",
    v: "Chủ động 24/7",
    sub: "Theo dõi từng ga, lấy ở tủ khi thuận tiện.",
    at: 27,
    bg: "#E1EBFF",
    fg: blue,
  },
  {
    n: "03",
    ico: TicketCheck,
    label: "Sinh viên",
    v: "7 đơn = 140.000đ",
    sub: "Ví dụ 20.000đ mỗi đơn, đủ bù một vé tháng.",
    at: 148,
    bg: mint,
    fg: jade,
  },
  {
    n: "04",
    ico: Leaf,
    label: "Đô thị Hà Nội",
    v: "Giảm 0,46 kg CO₂",
    sub: "Ước tính cho 1 đơn thay chuyến xe máy riêng.",
    at: 310,
    bg: mint,
    fg: jade,
  },
];
export function Benefits() {
  const f = useCurrentFrame(),
    end = ease(f, 444, 474);
  return (
    <AbsoluteFill>
      <In exit={474} style={abs(0, 0, 1920, 1080)}>
        <Heading hint="Lợi ích" title="Một chuyến đi, nhiều người cùng hưởng lợi" />
        {benefits.map(({ n, ico: I, label, v, sub, at, bg, fg }, i) => (
          <In
            key={n}
            at={at}
            style={{
              ...abs(99 + (i % 2) * 877, 273 + Math.floor(i / 2) * 303, 842, 275),
              ...panel(32, i === 3 ? forest : "white"),
              padding: "29px 36px",
            }}
          >
            <div style={{ ...row(17) }}>
              <Dot bg={bg} color={fg} size={67}>
                <I size={40} />
              </Dot>
              <div style={text(30, 700, i === 3 ? "white" : muted)}>{label}</div>
              <span style={{ marginLeft: "auto", ...text(35, 800, i === 3 ? "#74a792" : "#A4BDB1") }}>
                {n}
              </span>
            </div>
            <div style={{ ...text(54, 800, i === 3 ? lime : fg), margin: "19px 0 12px" }}>
              {i === 2
                ? Math.max(1, Math.round(7 * ease(f, at, at + 38))) +
                  " đơn = " +
                  Math.max(1, Math.round(7 * ease(f, at, at + 38))) * 20 +
                  ".000đ"
                : i === 3
                  ? "Giảm " + (ease(f, at, at + 41) * 0.46).toFixed(2).replace(".", ",") + " kg CO₂"
                  : v}
            </div>
            <div style={text(28, 500, i === 3 ? "white" : forest)}>{sub}</div>
          </In>
        ))}
        {f < 315 && (
          <In
            at={48}
            exit={318}
            style={{ ...abs(981, 578, 842, 272), overflow: "hidden", borderRadius: 32 }}
          >
            <div style={{ position: "relative", background: "#DDECDB", height: 272 }}>
              <svg width={840} height={272} style={abs(0, 0)}>
                <path
                  d="M-100 237C230 17 362 319 951 15"
                  stroke="#98CDAE"
                  strokeWidth={6}
                  fill="none"
                  strokeDasharray="9 14"
                />
                <circle cx={631} cy={113} r={91} fill="#FFDA90" />
                <path d="M0 227H850" stroke={forest} strokeWidth={14} />
              </svg>
              <div style={abs(-116 + (f - 60) * 1.6, 119)}>
                <Train width={670} />
              </div>
            </div>
          </In>
        )}
      </In>
      {f >= 444 && (
        <AbsoluteFill style={{ background: forest, clipPath: "circle(" + end * 120 + "% at 74% 68%)" }}>
          <svg style={abs(0, 0)} width={1920} height={1080}>
            {repeat(4, (i) => (
              <g
                key={i}
                fill="none"
                stroke={[lime, "#68DCB5", "#66A4FF", "#FDB653"][i]}
                opacity=".56"
                strokeWidth="7"
              >
                <path d={"M-80 " + (430 + i * 65) + " Q290 " + (446 + i * 57) + " 334 76L401 -70"} />
                <path
                  d={"M2080 " + (380 + i * 77) + " Q1500 " + (558 + i * 50) + " 1464 1166"}
                  strokeDasharray="36 12"
                  strokeDashoffset={-f * 2.3}
                />
                <circle cx={1668 + i * 14} cy={538 + i * 61} r="12" fill={paper} />
              </g>
            ))}
          </svg>
          <In at={458} style={{ ...abs(0, 288, 1920), ...row(34), flexDirection: "column" }}>
            <Logo size={179} light />
            <div style={{ ...text(62, 700, "white"), marginTop: 27 }}>
              Giao hàng Tiện chuyến <span style={{ color: lime }}>•</span> Kết nối Đô thị Xanh
            </div>
            <div style={{ ...row(18), ...text(31, 600, mint), marginTop: 28 }}>
              <TrainFront size={37} /> Metro 2A　·　Metro 3　
              <BusFront size={37} /> Xe buýt Hà Nội
            </div>
          </In>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
