import { LANDING_NEW_FEATURES, landingPlanLabel } from "./landing-new-features";

export function LandingNewFeatures() {
  return (
    <section className="play-news" id="new-features" aria-labelledby="new-features-title">
      <div className="reference-section-heading">
        <span className="play-eyebrow">รวมฟีเจอร์ใหม่ล่าสุด</span>
        <h2 id="new-features-title">ทุกฟีเจอร์ที่ร้านใช้ได้วันนี้</h2>
        <p>จากหน้าขายถึงหลังร้าน เลือกเปิดเฉพาะส่วนที่ร้านต้องใช้</p>
      </div>

      {LANDING_NEW_FEATURES.map((group) => (
        <div className="play-news-group" key={group.title}>
          <div className="play-news-head">
            <h3>{group.title}</h3>
            <p>{group.lead}</p>
          </div>
          <ul>
            {group.items.map((item) => {
              const plan = landingPlanLabel(item.requires);
              return (
                <li key={item.title}>
                  <h4>{item.title}</h4>
                  <p>{item.detail}</p>
                  {plan && <span className="play-news-plan">{plan}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <p className="play-news-note">
        ป้ายบอกแพ็กเกจที่เริ่มใช้ได้ รายการที่ไม่มีป้ายใช้ได้ทุกแพ็กเกจ ส่วน Business เลือกซื้อเพิ่มได้บางฟีเจอร์ ดูที่หน้าแพ็กเกจ บางฟีเจอร์ต้องเปิดใช้ในหน้าตั้งค่าของร้านก่อน
      </p>
    </section>
  );
}
