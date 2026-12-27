import type { FestivalDecoration, FestivalView } from "./festivals";
import { FestivalMark, FestivalParticle, Firework, HalloweenBat, HalloweenGhost } from "./FestivalArtwork";

/**
 * เทศกาลซ้อนบนเว็บไซต์: SVG/CSS จริง, ไม่โหลด asset ภายนอก ไม่ใช้ JS loop
 * ตำแหน่ง/จังหวะคงที่เพื่อ SSR, ชั้นบนไม่รับ pointer event และเคารพ reduced motion.
 */
const MOTION: Record<FestivalDecoration, "fall" | "rise" | "sway" | "burst" | "float" | "none"> = {
  lanterns: "sway", pumpkins: "float", fireworks: "burst", krathong: "float",
  water: "fall", snow: "fall", hearts: "rise", moon: "float", lotus: "none",
  balloons: "rise", flowers: "fall", sale: "fall", jay: "sway", incense: "none",
  flag: "none", jasmine: "none", canna: "none",
};
const SPOTS = [
  { left: 7, delay: -0.9, size: 37 }, { left: 22, delay: -3.1, size: 29 },
  { left: 38, delay: -5.6, size: 42 }, { left: 54, delay: -2.2, size: 28 },
  { left: 70, delay: -4.5, size: 37 }, { left: 86, delay: -0.1, size: 31 },
];
const BURSTS = [
  { left: 12, top: 0, delay: -0.3 }, { left: 38, top: 12, delay: -3.0 }, { left: 63, top: -9, delay: -1.8 }, { left: 87, top: -20, delay: -4.8 },
];

function AnimatedArtwork({ decoration }: { decoration: FestivalDecoration }) {
  const motion = MOTION[decoration];
  if (decoration === "fireworks") return <div className="wf-layer wf-fireworks" aria-hidden="true" data-festival-effect="fireworks">
    {BURSTS.map((burst, index) => <div key={burst.left} className="wf-fire-position" style={{ left: `${burst.left}%`, top: burst.top }}>
      <Firework index={index} delay={burst.delay}/>
    </div>)}
  </div>;
  if (decoration === "pumpkins") return <div className="wf-layer wf-art-pumpkins wf-halloween" aria-hidden="true" data-festival-effect="pumpkins">
    {[{left:9,top:96,size:43},{left:45,top:112,size:34},{left:85,top:100,size:48}].map((p,i)=><div key={p.left} className="wf-halloween-pumpkin" data-halloween-prop="pumpkin" style={{left:`${p.left}%`,top:p.top,width:p.size,animationDelay:`${i*-1.4}s`}}><FestivalMark decoration="pumpkins" variant={i}/></div>)}
    {[{left:20,top:18,size:44},{left:63,top:38,size:36},{left:91,top:7,size:38}].map((p,i)=><div key={p.left} className="wf-halloween-ghost" data-halloween-prop="ghost" style={{left:`${p.left}%`,top:p.top,width:p.size,animationDelay:`${i*-2.2}s`}}><HalloweenGhost variant={i}/></div>)}
    {[{left:36,top:9,size:48},{left:75,top:70,size:40}].map((p,i)=><div key={p.left} className="wf-halloween-bat" data-halloween-prop="bat" style={{left:`${p.left}%`,top:p.top,width:p.size,animationDelay:`${i*-3.2}s`}}><HalloweenBat/></div>)}
  </div>;
  if (decoration === "moon") return <div className="wf-layer wf-moon" aria-hidden="true" data-festival-effect="moon">
    <div className="wf-moon-glow"><FestivalMark decoration="moon"/></div>
    {[{x:8,y:46},{x:24,y:19},{x:47,y:74},{x:70,y:39},{x:90,y:63}].map((p,i)=><span key={p.x} className="wf-star" style={{ left:`${p.x}%`,top:p.y,animationDelay:`${-i*.8}s` }}/>)}
    <div className="wf-cloud wf-cloud-one"/><div className="wf-cloud wf-cloud-two"/>
  </div>;
  const count = decoration === "snow" || decoration === "flowers" || decoration === "sale" ? 12 : 6;
  return <div className={`wf-layer wf-art-${decoration}`} aria-hidden="true" data-festival-effect={decoration}>
    {Array.from({ length: count }, (_, i) => {
      const spot = SPOTS[i % SPOTS.length];
      const dense = count > 6;
      const size = dense ? Math.round(spot.size * (i % 2 ? .4 : .62)) : spot.size;
      const left = i < 6 ? spot.left : Math.min(96, spot.left + 7);
      return <div key={i} className={`wf-sym wf-${motion}`} style={{ left: `${left}%`, width: size, height: size, animationDelay: `${spot.delay - (i>=6?2.3:0)}s` }}>
        <FestivalParticle decoration={decoration} variant={i}/>
      </div>;
    })}
    {decoration === "krathong" && <div className="wf-ripples"/>}
    {decoration === "water" && [15,45,76].map((left,i)=><div key={left} className="wf-splash" style={{left:`${left}%`,animationDelay:`${i*-1.6}s`}}/>)}
  </div>;
}

function bannerInk(color: string): "#fff" | "#000" {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : "123443";
  const channels = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  const luminance = .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
  return luminance > .179 ? "#000" : "#fff";
}

export function FestivalOverlay({ festival }: { festival: FestivalView }) {
  const motion = festival.calm ? "none" : MOTION[festival.decoration];
  return (
    <div className="wf-festival">
      <style>{`
        .wf-festival{position:relative}
        .wf-banner{position:relative;z-index:4;display:flex;align-items:center;justify-content:center;gap:8px;min-height:36px}
        .wf-banner-mark{display:block;flex:0 0 21px;width:21px;height:21px}
        .wf-banner-mark svg{display:block;width:100%;height:100%}
        /* ของตกแต่งติดกับปุ่มจริง: ขอบ ไม่ทับพื้นที่ข้อความ และไม่รับ event */
        @property --wf-edge-angle{syntax:"<angle>";initial-value:0deg;inherits:false}
        [data-festival] .wf-cta{position:relative;isolation:isolate}
        .wf-button-accent{position:absolute;inset:0;pointer-events:none;border-radius:inherit;z-index:1;overflow:visible}
        .wf-button-accent *{pointer-events:none}
        .wf-edge-light{position:absolute;inset:-2px;border-radius:inherit;border:1px solid var(--wf-edge-a);box-shadow:0 0 4px var(--wf-edge-a);opacity:.82}
        @supports (mask-composite:exclude){
          .wf-edge-light{border:0;padding:2px;box-shadow:none;background:conic-gradient(from var(--wf-edge-angle),var(--wf-edge-a) 0deg,transparent 42deg,transparent 125deg,var(--wf-edge-b) 165deg,transparent 210deg,transparent 300deg,var(--wf-edge-a));mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude;animation:wf-edge-orbit 5s linear infinite}
        }
        .wf-snow-cap{position:absolute;left:4px;top:-7px;width:calc(100% - 8px);height:14px;filter:drop-shadow(0 2px 1px #5b7d934d);transform-origin:center top}
        .wf-button-ornament{position:absolute;right:7px;top:-19px;width:27px;height:27px;filter:drop-shadow(0 2px 2px #0005)}
        .wf-button-ornament svg{display:block;width:100%;height:100%}
        .wf-button-snow .wf-button-ornament{right:8px;top:-22px;width:31px;height:30px;transform:rotate(7deg)}
        .wf-button-lanterns .wf-button-ornament{top:-16px;transform-origin:top center;animation:wf-sway 5s ease-in-out infinite}
        .wf-button-water .wf-button-ornament{width:20px;height:20px;top:-13px;transform:rotate(12deg);opacity:.9}
        .wf-button-hearts .wf-button-ornament{width:23px;height:23px}
        @keyframes wf-edge-orbit{to{--wf-edge-angle:360deg}}
        @media (prefers-reduced-motion:reduce){.wf-edge-light,.wf-button-ornament{animation:none!important}}
        .wf-layer{position:absolute;left:0;right:0;top:100%;height:270px;overflow:hidden;pointer-events:none;z-index:3;contain:layout paint style}
        .wf-sym{position:absolute;top:-36px;opacity:.84;will-change:transform}
        .wf-sym svg{display:block;width:100%;height:100%;filter:drop-shadow(0 2px 3px #0004)}
        .wf-fall{animation:wf-fall 8s linear infinite}
        .wf-rise{top:auto;bottom:-40px;animation:wf-rise 8s linear infinite}
        .wf-sway{top:2px;transform-origin:top center;animation:wf-sway 4.5s ease-in-out infinite}
        .wf-float{top:115px;animation:wf-float 5s ease-in-out infinite}
        .wf-art-lanterns .wf-sym{width:clamp(28px,5%,50px)!important;height:auto}
        .wf-art-pumpkins .wf-sym{top:125px}
        .wf-halloween-pumpkin,.wf-halloween-ghost,.wf-halloween-bat{position:absolute;pointer-events:none}
        .wf-halloween-pumpkin svg,.wf-halloween-ghost svg,.wf-halloween-bat svg{display:block;width:100%;height:auto;filter:drop-shadow(0 2px 3px #0004)}
        .wf-halloween-pumpkin{animation:wf-pumpkin-bob 5.5s ease-in-out infinite;opacity:.92}
        .wf-halloween-ghost{animation:wf-ghost-float 7s ease-in-out infinite;opacity:.8}
        .wf-halloween-bat{animation:wf-bat-drift 6.8s ease-in-out infinite;opacity:.86}
        @keyframes wf-pumpkin-bob{0%,100%{transform:translate(-50%,0) rotate(-3deg)}50%{transform:translate(-50%,-6px) rotate(4deg)}}
        @keyframes wf-ghost-float{0%,100%{transform:translate(-50%,0) rotate(-5deg);opacity:.65}50%{transform:translate(-50%,-12px) rotate(5deg);opacity:.94}}
        @keyframes wf-bat-drift{0%,100%{transform:translate(-50%,0) rotate(-5deg) scaleY(.85)}50%{transform:translate(calc(-50% + 12px),-8px) rotate(7deg) scaleY(1)}}

        .wf-art-balloons{mask-image:linear-gradient(to bottom,#000 0%,#000 54%,transparent 84%)}
        .wf-art-balloons .wf-sym{opacity:.85}
        .wf-art-krathong .wf-sym{top:130px;width:clamp(37px,6%,64px)!important;height:auto}
        .wf-art-krathong .wf-sym:nth-child(even){top:167px}
        .wf-ripples{position:absolute;left:0;right:0;top:180px;height:40px;opacity:.35;background:repeating-linear-gradient(175deg,transparent 0 16px,#79e2e844 17px 18px,transparent 19px 30px);animation:wf-ripple 6s linear infinite}
        .wf-splash{position:absolute;top:130px;width:54px;height:20px;border:2px solid #88dbf3;border-radius:50%;opacity:0;animation:wf-splash 3.7s ease-out infinite}
        .wf-fireworks{height:220px}
        .wf-fire-position{position:absolute;width:clamp(105px,43%,270px);height:auto;transform:translateX(-50%);opacity:.95}
        .wf-firework{display:block;width:100%;height:auto;overflow:visible}
        .wf-rocket{animation:wf-rocket 5.8s linear infinite;opacity:0}
        .wf-fire-burst{transform-box:view-box;transform-origin:80px 65px;animation:wf-fire-burst 5.8s cubic-bezier(.15,.4,.25,1) infinite;opacity:0;filter:drop-shadow(0 0 1px #ffe6a7)}
        .wf-embers{animation:wf-embers 5.8s ease-out infinite;opacity:0}
        .wf-moon-glow{position:absolute;right:8%;top:14px;width:clamp(55px,13%,92px);filter:drop-shadow(0 0 12px #ffeab080)}
        .wf-moon-glow svg{width:100%;display:block}
        .wf-star{position:absolute;width:4px;height:4px;background:#fff2c3;box-shadow:0 0 4px #fff6c9;border-radius:50%;animation:wf-twinkle 4s ease-in-out infinite}
        .wf-cloud{position:absolute;top:94px;width:150px;height:24px;border-radius:50%;background:radial-gradient(ellipse,#dce4ed65 0,transparent 70%);filter:blur(4px);animation:wf-cloud 16s ease-in-out infinite}
        .wf-cloud-one{left:14%}.wf-cloud-two{right:11%;top:123px;animation-delay:-8s}
        @keyframes wf-fall{0%{transform:translateY(0) rotate(-12deg);opacity:0}12%{opacity:.84}90%{opacity:.65}100%{transform:translateY(306px) rotate(43deg);opacity:0}}
        @keyframes wf-rise{0%{transform:translateY(0) rotate(-8deg);opacity:0}12%{opacity:.8}90%{opacity:.65}100%{transform:translateY(-304px) rotate(11deg);opacity:0}}
        @keyframes wf-sway{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(8deg)}}
        @keyframes wf-float{0%,100%{transform:translate(0,0) rotate(-3deg)}50%{transform:translate(8px,-7px) rotate(3deg)}}
        @keyframes wf-ripple{to{transform:translateX(20px)}}
        @keyframes wf-splash{0%,62%{opacity:0;transform:scale(.25)}68%{opacity:.8}100%{opacity:0;transform:scale(1.6)}}
        @keyframes wf-rocket{0%,4%{opacity:0;transform:translateY(100px)}7%{opacity:.7}28%{opacity:1;transform:translateY(0)}30%,100%{opacity:0;transform:translateY(0)}}
        @keyframes wf-fire-burst{0%,27%{opacity:0;transform:scale(.06)}30%{opacity:.9;transform:scale(.2)}51%{opacity:.92;transform:scale(.85)}78%,100%{opacity:0;transform:scale(1.28)}}
        @keyframes wf-embers{0%,43%{opacity:0;transform:translateY(0)}52%{opacity:.8}88%,100%{opacity:0;transform:translateY(36px)}}
        @keyframes wf-twinkle{0%,100%{opacity:.35}50%{opacity:.98}}
        @keyframes wf-cloud{0%,100%{transform:translateX(-14px)}50%{transform:translateX(18px)}}
        @media(max-width:480px){.wf-layer{height:230px}.wf-fireworks{height:185px}.wf-art-krathong .wf-sym,.wf-art-pumpkins .wf-sym{top:100px}}
        @media(prefers-reduced-motion:reduce){.wf-layer{display:none!important}.wf-layer *{animation:none!important}}
      `}</style>
      <div role="note" aria-label={`เทศกาล${festival.name}`} className="wf-banner" style={{
        background: festival.color, color: bannerInk(festival.color), textAlign: "center", fontWeight: 700,
        fontSize: 14, padding: "8px 12px",
      }}>
        <span className="wf-banner-mark" aria-hidden="true"><FestivalMark decoration={festival.decoration}/></span>
        {festival.greeting}
        <span className="wf-banner-mark" aria-hidden="true"><FestivalMark decoration={festival.decoration}/></span>
      </div>
      {motion !== "none" && <AnimatedArtwork decoration={festival.decoration}/>}
    </div>
  );
}
