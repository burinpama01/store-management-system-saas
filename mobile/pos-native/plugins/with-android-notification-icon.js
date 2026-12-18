/**
 * Android notification small icon for FCM messages shown by the system (app in background).
 * Android draws the small icon as a white silhouette, so the colored app icon would show as a
 * white square. @react-native-firebase/messaging only adds the manifest meta-data pointing at
 * `@drawable/notification_icon` / `@color/notification_icon_color`; this plugin creates them.
 * iOS is untouched.
 */
const fs = require('fs');
const path = require('path');
const { withAndroidColors, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

function withAndroidNotificationIcon(config, { icon, color }) {
  config = withDangerousMod(config, ['android', async mod => {
    const res = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'drawable');
    fs.mkdirSync(res, { recursive: true });
    fs.copyFileSync(path.resolve(mod.modRequest.projectRoot, icon), path.join(res, 'notification_icon.png'));
    return mod;
  }]);
  return withAndroidColors(config, mod => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name: 'notification_icon_color', value: color });
    return mod;
  });
}

module.exports = withAndroidNotificationIcon;
