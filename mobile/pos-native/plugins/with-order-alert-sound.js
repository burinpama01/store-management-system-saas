/**
 * เสียงแจ้งเตือนออเดอร์ใหม่ (ไฟล์เดียวกับแอป JDC Delivery / แอปเปลือกเว็บ)
 * - Android: res/raw/alert_new_order.mp3 → ช่อง storeos_long_alert (ออเดอร์ออนไลน์ + QR, สร้างใน modules/order-alert)
 * - iOS: AlertNewOrder.caf (≈29 วิ, ต้องไม่เกิน 30 วิ) ใน main bundle → push ออเดอร์ออนไลน์/QR ที่ aps.sound = "AlertNewOrder.caf"
 *   iOS ดังครั้งเดียวต่อ push (ไม่ใช่ Critical Alert) จึงใช้ไฟล์ยาว
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withXcodeProject, IOSConfig } = require('expo/config-plugins');

function source(projectRoot, file) {
  const full = path.resolve(projectRoot, file);
  if (!fs.existsSync(full)) throw new Error(`[with-order-alert-sound] ไม่พบไฟล์เสียง: ${full}`);
  return full;
}

function withOrderAlertSound(config, { android, ios }) {
  config = withDangerousMod(config, ['android', async mod => {
    const raw = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
    fs.mkdirSync(raw, { recursive: true });
    fs.copyFileSync(source(mod.modRequest.projectRoot, android), path.join(raw, 'alert_new_order.mp3'));
    return mod;
  }]);
  return withXcodeProject(config, mod => {
    const name = mod.modRequest.projectName;
    const file = path.basename(ios);
    fs.copyFileSync(source(mod.modRequest.projectRoot, ios), path.join(mod.modRequest.platformProjectRoot, name, file));
    if (!mod.modResults.hasFile(`${name}/${file}`)) {
      IOSConfig.XcodeUtils.addResourceFileToGroup({ filepath: `${name}/${file}`, groupName: name, project: mod.modResults, isBuildFile: true });
    }
    return mod;
  });
}

module.exports = withOrderAlertSound;
