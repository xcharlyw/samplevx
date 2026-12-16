/** SAMPLEVX home / lock screen widgets (iOS 16+). Data comes from the app through the App Group (`src/lib/widgetData.ts`). */
/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'SamplevxWidgets',
  displayName: 'SAMPLEVX',
  deploymentTarget: '16.4',
  frameworks: ['SwiftUI', 'WidgetKit'],
  colors: { $accent: '#c6ff3d', $widgetBackground: '#0d0d0f' },
  entitlements: { 'com.apple.security.application-groups': ['group.com.samplevx.app'] },
};
