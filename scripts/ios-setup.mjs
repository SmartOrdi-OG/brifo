// Prepares the iOS (Capacitor) project on a Mac. Safe to run again any time:
// creates ios/ on first run, then refreshes web assets, plugins, the
// Info.plist entries, the app icon and the launch screen.
//
//   npm run ios:setup     (then: npm run ios:open → Xcode)
//
// ios/ is generated rather than committed: its template carries binary
// images, and keeping it reproducible from this script means one source of
// truth for the bundle id, permissions and artwork.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

// The version shown in the App Store (CFBundleShortVersionString). Raise it
// for every new App Store release: App Store Connect rejects an upload whose
// version is not higher than the last approved one (1.0 was approved first).
// The build number is set separately by Codemagic.
const IOS_VERSION = '1.0.2';

run('npm run build');
if (!existsSync('ios/App')) {
  try {
    run('npx cap add ios --packagemanager SPM');
  } catch (err) {
    // With Swift Package Manager there is no Podfile, yet some CLI versions
    // still try `pod install` at the end of `cap add` and report a failure.
    // The project itself is already in place by then; `cap sync` below
    // finishes the job.
    if (!existsSync('ios/App/App.xcodeproj')) throw err;
  }
}
// Minimum iOS 15. Capacitor 7's template says 14.0, which Xcode 27 no
// longer accepts ("supported deployment target versions is 15.0 to 27.x"),
// so the archive step fails. Set before `cap sync`: the sync reads this value
// from the project to write the platform of the generated Swift package.
const pbxTargetPath = 'ios/App/App.xcodeproj/project.pbxproj';
writeFileSync(
  pbxTargetPath,
  readFileSync(pbxTargetPath, 'utf8').replace(/IPHONEOS_DEPLOYMENT_TARGET = 1[0-4]\.\d+;/g, 'IPHONEOS_DEPLOYMENT_TARGET = 15.0;'),
);

run('npx cap sync ios');

// Info.plist: camera/photo permission texts (letters are photographed or
// picked from the library) and the export-compliance answer (HTTPS only).
const plistPath = 'ios/App/App/Info.plist';
let plist = readFileSync(plistPath, 'utf8');
const entries = {
  NSCameraUsageDescription:
    '<string>Brifo uses the camera to photograph your letters so they can be read and explained.</string>',
  NSPhotoLibraryUsageDescription:
    '<string>Brifo lets you pick a photo of a letter from your library so it can be read and explained.</string>',
  ITSAppUsesNonExemptEncryption: '<false/>',
  // Google sign-in returns to the app through com.mybrifo.app://auth/callback
  // (see src/lib/socialAuth.ts).
  CFBundleURLTypes:
    '<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>com.mybrifo.app</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>com.mybrifo.app</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>',
};
for (const [key, value] of Object.entries(entries)) {
  if (plist.includes(`<key>${key}</key>`)) continue;
  const at = plist.lastIndexOf('</dict>');
  plist = `${plist.slice(0, at)}\t<key>${key}</key>\n\t${value}\n${plist.slice(at)}`;
}
writeFileSync(plistPath, plist);

// Sign in with Apple needs its entitlement in the signed app; the capability
// is switched on for com.mybrifo.app in the Developer portal, so Codemagic's
// freshly fetched profile carries it too.
writeFileSync(
  'ios/App/App/App.entitlements',
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>com.apple.developer.applesignin</key>
\t<array>
\t\t<string>Default</string>
\t</array>
</dict>
</plist>
`,
);

// iPhone only. Brifo's layout is built for a phone; as a universal app App
// Store Connect also demands 13-inch iPad screenshots and review would judge
// the phone layout stretched across an iPad. An iPhone-only app still runs on
// iPads in compatibility mode.
const pbxPath = 'ios/App/App.xcodeproj/project.pbxproj';
const pbx = readFileSync(pbxPath, 'utf8');
writeFileSync(
  pbxPath,
  pbx
    .replace(/TARGETED_DEVICE_FAMILY = "?1,2"?;/g, 'TARGETED_DEVICE_FAMILY = 1;')
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${IOS_VERSION};`)
    // Point the app target's build settings at the entitlements file written
    // above (only the blocks that carry the app's bundle id, i.e. the App target).
    .replace(/(\n(\s*)PRODUCT_BUNDLE_IDENTIFIER = com\.mybrifo\.app;)/g, (m, _all, indent) =>
      pbx.includes('CODE_SIGN_ENTITLEMENTS') ? m : `\n${indent}CODE_SIGN_ENTITLEMENTS = App/App.entitlements;${m}`,
    ),
);

// App icon (1024 px, no alpha channel — App Store rejects transparency) and
// the launch screen, both rendered from SVG so no binaries live in the repo.
const sharp = 'npx --yes sharp-cli@5';
const assets = 'ios/App/App/Assets.xcassets';
run(`${sharp} -i public/icons/icon.svg -o ${assets}/AppIcon.appiconset/AppIcon-512@2x.png resize 1024 1024 -- removeAlpha`);
for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
  run(`${sharp} -i resources/ios-splash.svg -o ${assets}/Splash.imageset/${name} resize 2732 2732 -- removeAlpha`);
}

console.log('\n✅ iOS project ready. Next: npm run ios:open');
