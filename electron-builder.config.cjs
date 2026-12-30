const { version } = require('./package.json');

// A version such as 1.1.0-beta.1 builds Cadence Beta, a second app with its own
// data, so that it can be installed beside Cadence.
const beta = version.includes('-');

module.exports = {
  appId: beta ? 'io.github.kjdotio.cadence.beta' : 'io.github.kjdotio.cadence',
  productName: beta ? 'Cadence Beta' : 'Cadence',
  publish: { provider: 'github', owner: 'KJdotIO', repo: 'cadence' },
  // Everything the app needs is bundled into dist, except what package.json
  // calls a dependency. electron-builder puts that in by itself.
  files: ['dist', 'LICENSE'],
  electronLanguages: 'en',
  mac: {
    // A local signature, with no certificate. Without one, macOS calls a
    // downloaded copy damaged and never offers Open Anyway. The hardened runtime
    // needs a real certificate.
    identity: '-',
    hardenedRuntime: false,
    category: 'public.app-category.music',
    icon: beta ? 'assets/icon/beta.icns' : 'assets/icon/icon.icns',
    // No version in the name, so the website can link to the newest download.
    artifactName: beta ? 'Cadence-Beta-${arch}.${ext}' : 'Cadence-${arch}.${ext}',
    target: [{ target: 'dmg', arch: 'arm64' }],
  },
  directories: { output: 'pack' },
};
