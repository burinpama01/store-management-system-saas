import type { CSSProperties } from "react";
import type { FestivalDecoration, FestivalView } from "./festivals";

const BALLOON_PALETTES = [
  ["#6dc6ed", "#b6e9ff", "#58acd4"], ["#ed8ea7", "#ffd3e0", "#c96d87"],
  ["#f2c45d", "#fff0a7", "#cf9e39"], ["#87cfa7", "#ccf7db", "#58a982"],
  ["#aa9ce7", "#e1d9ff", "#8272c3"], ["#f0a27b", "#ffe1ca", "#cd805a"],
] as const;
const PETAL_PALETTES = ["#fbc7d5", "#eaa0b8", "#f6d1a0", "#d6c6f1"];
const HEART_PALETTES = ["#ef648b", "#e64e64", "#cf8fc1", "#f593a8"];

/** SVG ตกแต่งวาดจากรูปทรงจริง ไม่พึ่ง emoji, ภาพภายนอก หรือ JavaScript animation */
export function FestivalMark({ decoration, variant = 0 }: { decoration: FestivalDecoration; variant?: number }) {
  const common = { viewBox: "0 0 48 48", fill: "none", "aria-hidden": true as const, focusable: false as const };
  switch (decoration) {
    case "fireworks": return <svg {...common}><g strokeLinecap="round" strokeWidth="2.8"><path stroke="#ffdf83" d="M24 19V5m5 16L39 10m-9 15h13m-14 5 10 9m-15-8v12m-5-13L8 39m10-14H5m14-4L8 10"/><path stroke="#fff7de" d="m24 25 3-3m-3 3-3 3"/></g><circle cx="24" cy="25" r="3" fill="#fff6c2"/></svg>;
    case "lanterns": {
      const fill = ["#cf303b", "#e16436", "#b72e38", "#df9c38"][variant % 4];
      return <svg {...common}><path stroke="#ffcb62" strokeWidth="2" d="M24 1v8m-5 35h10m-5-9v11"/><rect x="13" y="8" width="22" height="5" rx="2" fill="#f6c762"/><ellipse cx="24" cy="24" rx={15 + variant%2} ry="14" fill={fill}/><ellipse cx="24" cy="24" rx="10" ry="14" stroke="#ffb78c" strokeWidth="2.5"/><path d="M24 11v26" stroke="#ffddad" strokeWidth="1.7"/><rect x="13" y="35" width="22" height="5" rx="2" fill="#e5ab48"/></svg>;
    }
    case "pumpkins": return <svg {...common}><path d="M25 12Q22 4 29 3" stroke="#87a65a" strokeWidth="5" strokeLinecap="round"/><ellipse cx="24" cy="28" rx="20" ry="16" fill={["#e88425","#d96927","#dca244"][variant%3]}/><ellipse cx="24" cy="28" rx="13" ry="16" fill={["#ffad43","#f79c4c","#f9c366"][variant%3]}/><path fill="#713b26" d="m11 25 8-7 2 9zm26 0-8-7-2 9zM13 32l6 5 5-3 5 3 6-5-5 7H18z"/><path fill="#ffe08a" d="m12 25 7-6 1 7zm24 0-7-6-1 7zM15 33l5 3 4-2 4 2 5-3-4 5H19z"/></svg>;
    case "krathong": return <svg {...common}><path stroke="#8bdcd6" strokeWidth="2" strokeLinecap="round" d="M3 42h13m4 0h25M8 46h24"/><path fill="#37755b" d="m4 27 7 14h26l7-14-10 4-10-7-10 7z"/><path fill="#77a85d" d="m4 27 12 11 8-14 8 14 12-11-7 14H11z"/><path fill={["#f7c3cf","#f0db9d","#d7b8ee"][variant%3]} d="M14 28q-7-6 0-12 8 1 10 10-1-15 8-17 8 10-2 19z"/><rect x="22" y="13" width="4" height="14" rx="1" fill="#ffdb80"/><path fill="#fff1ab" d="M24 2q-8 10 0 11 7-2 0-11z"/></svg>;
    case "water": return <svg {...common}><path d="M24 3C18 13 7 23 7 32a17 17 0 0 0 34 0C41 23 30 13 24 3Z" fill="#78d8f5" stroke="#e0faff" strokeWidth="1.2"/><path d="M15 30q-1 8 7 10" stroke="#eefcff" strokeWidth="3.2" strokeLinecap="round"/><path d="M26 8q12 12 13 21" stroke="#3a9cda" strokeWidth="2" strokeLinecap="round"/></svg>;
    case "snow": return <svg {...common}><g stroke="#e5f9ff" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round"><path d="M24 3v42M6 13l36 22M6 35l36-22"/><path d="m17 7 7 7 7-7m-14 34 7-7 7 7M7 21l9-3-2-9m20 30-2-9 9-3M7 27l9 3-2 9m20-30-2 9 9 3"/></g></svg>;
    case "hearts": return <svg {...common}><path d="M24 42 5 23C-5 9 14 0 24 14 34 0 53 9 43 23Z" fill={HEART_PALETTES[variant%HEART_PALETTES.length]} stroke="#ffb8ce" strokeWidth="1.3"/><path d="M8 16q2-7 9-3" stroke="#ffdbe4" strokeWidth="3" strokeLinecap="round"/></svg>;
    case "moon": return <svg {...common}><circle cx="24" cy="24" r="21" fill="#f6e5b2"/><circle cx="19" cy="14" r="5" fill="#d9c58c" opacity=".5"/><circle cx="32" cy="28" r="7" fill="#d9c58c" opacity=".45"/><circle cx="17" cy="34" r="3.4" fill="#d9c58c" opacity=".5"/><path d="M5 29q8 14 23 14" stroke="#faf4da" strokeWidth="2" strokeLinecap="round"/></svg>;
    case "balloons": {
      const [fill, light, knot] = BALLOON_PALETTES[variant % BALLOON_PALETTES.length];
      return <svg {...common} data-balloon-color={fill}><path d={variant%2?"M24 36q-9 5 4 12":"M24 36q12 5-3 12"} stroke="#edf5f3" strokeWidth="1.5" strokeLinecap="round"/><ellipse cx="24" cy="17.5" rx={15+variant%2} ry="16.5" fill={fill} stroke={light} strokeWidth="1.25"/><path d="m24 33-4 5h8z" fill={knot}/><path d="M14 15q1-6 7-8" stroke={light} strokeWidth="3" strokeLinecap="round"/></svg>;
    }
    case "flowers": case "jasmine": case "canna": case "lotus": {
      const petal = decoration === "jasmine" ? "#fff8e9" : decoration === "canna" ? "#ffd45c" : decoration === "lotus" ? "#f5bad0" : "#f5a9b9";
      if (decoration === "lotus") return <svg {...common}><path fill="#73a88e" d="M3 32q7 13 21 12 14 1 21-12l-21 5z"/><path fill={petal} stroke="#ffe7ef" strokeWidth="1" d="M24 36C7 27 6 14 5 10q11 1 19 18Q13 14 24 3q11 11 0 25 8-17 19-18c-1 4-2 17-19 26z"/><path d="M24 36q-10-9 0-23 10 14 0 23z" fill="#fff1f0"/></svg>;
      return <svg {...common}><g fill={petal} stroke="#fff4da" strokeWidth="1.1">{Array.from({ length: 5 }, (_, i) => <ellipse key={i} cx="24" cy="12" rx="9" ry="11" transform={`rotate(${i*72} 24 24)`}/>)}</g><circle cx="24" cy="24" r="6" fill="#eab65e"/><circle cx="24" cy="24" r="2.5" fill="#fff0b7"/></svg>;
    }
    case "sale": return <svg {...common}><path d="M4 23 24 4h16l4 4v16L24 44Z" fill="#f6c76d" stroke="#ffe9ad" strokeWidth="1.3"/><circle cx="34" cy="14" r="3.7" fill="#8d5832"/><g fill="none" stroke="#995832" strokeWidth="2.8" strokeLinecap="round"><circle cx="17" cy="23" r="3"/><circle cx="30" cy="34" r="3"/><path d="m14 36 19-17"/></g></svg>;
    case "jay": return <svg {...common}><path d="M9 4v42" stroke="#e9bf5b" strokeWidth="3" strokeLinecap="round"/><path d="M10 5h34l-6 9 6 10H10z" fill="#ffdc61" stroke="#fff1b1" strokeWidth="1"/><text x="13" y="20" fontSize="14" fontWeight="bold" fill="#ba362c">เจ</text></svg>;
    case "incense": return <svg {...common}><path d="M24 2q8 7 0 14-6 5-1 12" stroke="#cddcd9" strokeWidth="1.8" strokeLinecap="round"/><path d="m16 17 1 24m7-24v24m8-24-1 24" stroke="#d3ac73" strokeWidth="2.5" strokeLinecap="round"/><path d="M16 17h.1M24 17h.1M32 17h.1" stroke="#ff9264" strokeWidth="4" strokeLinecap="round"/><path d="M6 38h36l-5 8H11Z" fill="#ad6441"/></svg>;
    case "flag": return <svg {...common}><path d="M4 6q13-5 21 0t19 0v33q-11 5-19 0t-21 0z" fill="#f4f4f3" stroke="#e9e9e9" strokeWidth=".8"/><path d="M4 6q13-5 21 0t19 0v5q-11 5-19 0t-21 0zm0 27q13-5 21 0t19 0v6q-11 5-19 0t-21 0z" fill="#b93642"/><path d="M4 17q13-5 21 0t19 0v10q-11 5-19 0t-21 0z" fill="#263f78"/></svg>;
  }
}

const FIREWORK_COLORS = ["#ffcb70", "#f4a7b9", "#9fe4ff", "#fff0bb", "#b4e3c5"];

/** เส้นประกายระเบิดออกจากจุดเดียว: รัศมีและจังหวะกำหนดตายตัวเพื่อให้ SSR ตรงกัน */
export function Firework({ index, delay }: { index: number; delay: number }) {
  const color = FIREWORK_COLORS[index % FIREWORK_COLORS.length];
  const style = { animationDelay: `${delay}s` };
  return <svg className="wf-firework" viewBox="0 0 160 184" aria-hidden="true" focusable="false">
    <g className="wf-rocket" style={style} strokeLinecap="round">
      <path d="M80 61v29" stroke={color} strokeWidth="1.6" opacity=".65"/>
      <path d="M80 68v9" stroke="#fff5d1" strokeWidth="2.4"/>
      <circle cx="80" cy="64" r="2.6" fill="#fff8df"/>
    </g>
    <g className="wf-fire-burst" style={style} fill={color} stroke={color} strokeLinecap="round">
      {Array.from({ length: 28 }, (_, i) => {
        const angle = (i * Math.PI * 2) / 28 + index * 0.16;
        const radius = 28 + ((i * 19 + index * 11) % 26);
        const inner = radius * (0.37 + (i % 3) * 0.06);
        return <g key={i}>
          <line x1={80+Math.cos(angle)*inner} y1={65+Math.sin(angle)*inner} x2={80+Math.cos(angle)*radius} y2={65+Math.sin(angle)*radius} strokeWidth={i % 4 === 0 ? 1.8 : 1.1} opacity={i % 3 === 0 ? .72 : 1}/>
          <circle cx={80+Math.cos(angle)*(radius+3)} cy={65+Math.sin(angle)*(radius+3)} r={i % 3 === 0 ? 1.6 : .85} stroke="none"/>
        </g>;
      })}
      <circle cx="80" cy="65" r="4" fill="#fff6d6" stroke="none" opacity=".76"/>
    </g>
    <g className="wf-embers" style={style} fill={color}>
      {[[-20,-5],[17,11],[-5,19],[36,0],[-36,8],[8,-25],[25,-18]].map(([x,y],i)=><circle key={i} cx={80+x} cy={65+y} r={i%2?1.2:1.8}/>)}
    </g>
  </svg>;
}

/** ลายอนุภาคสำหรับเทศกาลต่าง ๆ (วาดจริง ไม่ใช่ตัวอักษร emoji) */
export function FestivalParticle({ decoration, variant }: { decoration: FestivalDecoration; variant: number }) {
  if (decoration === "flowers") return <svg viewBox="0 0 28 32" aria-hidden="true" focusable="false"><path d="M14 29C-6 15 2 5 14 2 28 3 31 20 14 29Z" fill={PETAL_PALETTES[variant%PETAL_PALETTES.length]} stroke="#ffebed" strokeWidth=".8"/><path d="M14 26Q8 12 14 3" stroke="#fff3f3" strokeWidth="1.4" fill="none"/></svg>;
  if (decoration === "sale") return <svg viewBox="0 0 24 32" aria-hidden="true" focusable="false">{variant%2?<path d="m7 2 10 4L10 30 3 26Z" fill={["#e9a651","#f1d77a","#ec8f9d","#94c9b6"][variant%4]}/>:<path d="M12 2 19 12 12 26 4 12Z" fill={["#e9a651","#f1d77a","#ec8f9d","#94c9b6"][variant%4]}/>}</svg>;
  if (decoration === "snow" && variant % 3 === 2) return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r={variant%2?4:6} fill="#f1fbff" opacity=".9"/><circle cx="10" cy="10" r="1.5" fill="#fff"/></svg>;
  return <FestivalMark decoration={decoration} variant={variant}/>;
}


/** ผีน้อยกับค้างคาวฮัลโลวีน: เป็นคนละทรงกับฟักทอง ไม่ใช้ emoji */
export function HalloweenGhost({ variant }: { variant: number }) {
  const tint = variant % 2 ? "#e5dcfa" : "#f3f5f6";
  return <svg viewBox="0 0 64 72" aria-hidden="true" focusable="false">
    <path d="M9 52V29C9 12 18 5 32 5s23 7 23 24v23l-7-4-7 11-9-8-9 8-7-11-7 4Z" fill={tint} opacity=".92" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round"/>
    <path d="M15 29Q15 13 28 9" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".8"/>
    <ellipse cx="24" cy="29" rx="3.7" ry="5.7" fill="#4a405e"/><ellipse cx="40" cy="29" rx="3.7" ry="5.7" fill="#4a405e"/>
    {variant%2 ? <path d="M27 40q5 6 10 0" fill="none" stroke="#4a405e" strokeWidth="2" strokeLinecap="round"/> : <ellipse cx="32" cy="41" rx="3.5" ry="4.7" fill="#4a405e"/>}
    <ellipse cx="18" cy="37" rx="4" ry="2" fill="#ebb4c2" opacity=".7"/><ellipse cx="46" cy="37" rx="4" ry="2" fill="#ebb4c2" opacity=".7"/>
  </svg>;
}

export function HalloweenBat() {
  return <svg viewBox="0 0 76 40" aria-hidden="true" focusable="false">
    <path d="M38 14 34 8 31 16Q19 6 3 7l6 10q6-5 13 8 7-4 16 9 9-13 16-9 7-13 13-8l6-10Q57 6 45 16l-3-8Z" fill="#43355a" stroke="#af93cd" strokeWidth="1.2" strokeLinejoin="round"/>
    <circle cx="35" cy="20" r="1.1" fill="#e8dcb5"/><circle cx="41" cy="20" r="1.1" fill="#e8dcb5"/>
  </svg>;
}

/** รายละเอียดที่เกาะกับขอบ UI จริง ไม่เพิ่มพื้นที่คลิกและไม่บังข้อความ */
export function FestivalButtonAccent({ festival, compact = false }: { festival: FestivalView | null; compact?: boolean }) {
  if (!festival || festival.calm) return null;
  const decoration = festival.decoration;
  const palette: Record<FestivalDecoration, [string, string]> = {
    fireworks: ["#ffcd69", "#fff2c5"], snow: ["#ccefff", "#f8d28a"],
    lanterns: ["#ffb44d", "#ffe9a3"], pumpkins: ["#ffa347", "#edb5ee"],
    krathong: ["#a6e1be", "#ffe4a1"], water: ["#85dcfa", "#e8fbff"],
    hearts: ["#ef91b8", "#ffdbe6"], moon: ["#f8df9c", "#fff5dd"],
    lotus: ["#e9a5ca", "#fff0d7"], balloons: ["#a4deef", "#fff0a8"],
    flowers: ["#eda7bb", "#ffe7cf"], sale: ["#f8c66e", "#ffeaac"],
    jay: ["#ffcd56", "#ffecb0"], incense: ["#e4be97", "#fceac4"],
    flag: ["#e7e8eb", "#cbd8f3"], jasmine: ["#fff4dd", "#f9eac0"], canna: ["#f9dc78", "#fff1ba"],
  };
  const [a, b] = palette[decoration];
  const ornament = !compact && ["snow","lanterns","pumpkins","water","hearts","sale","fireworks","krathong"].includes(decoration);
  return <span className={`wf-button-accent wf-button-${decoration}`} aria-hidden="true" data-festival-button={decoration} style={{ "--wf-edge-a": a, "--wf-edge-b": b } as CSSProperties}>
    <span className="wf-edge-light"/>
    {decoration === "snow" && <svg className="wf-snow-cap" viewBox="0 0 220 18" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <path d="M0 9Q9 1 20 5Q29 0 40 4Q56 1 67 5Q79-1 93 4Q108 0 119 4Q131 1 142 5Q159 0 169 4Q180 0 194 5Q206 1 220 8L220 12Q212 14 206 11Q196 16 187 12Q177 13 169 11Q162 19 155 12Q145 11 135 13Q127 17 120 12Q111 13 105 10Q96 18 88 13Q78 16 68 11Q58 16 52 12Q42 14 35 10Q25 17 20 12Q8 16 0 11Z" fill="#edfaff" stroke="#fff" strokeWidth=".8"/>
      <path d="M3 8Q23 1 40 6T67 7T93 6T119 6T142 7T169 6T194 7T217 9" stroke="#fff" strokeWidth="1.1" fill="none" opacity=".85"/>
    </svg>}
    {ornament && <span className="wf-button-ornament">{decoration === "snow" ? <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M22 13C4 13 9 1 18 6q5 3 6 8c1-5 6-10 11-9 9 2 7 9-7 10" fill="none" stroke="#f3c35f" strokeWidth="3.6" strokeLinecap="round"/>
      <rect x="7" y="19" width="34" height="27" rx="3" fill="#c94750" stroke="#8c2835" strokeWidth="1"/>
      <path d="M10 21h28v24H10Z" fill="#d95b5d"/>
      <path d="M20 19h8v27h-8Z" fill="#efc26a"/>
      <rect x="4" y="13" width="40" height="9" rx="2" fill="#f19b91" stroke="#b24a4b" strokeWidth="1"/>
      <path d="M19 13h10v9H19Z" fill="#ffe19a"/>
      <path d="M34 25v14" stroke="#f5a19a" strokeWidth="2" strokeLinecap="round"/>
    </svg> : <FestivalMark decoration={decoration}/>}</span>}
  </span>;
}
