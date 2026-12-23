/** Sans certificat Apple, une signature locale (ad hoc) reste obligatoire pour démarrer sur les puces Apple. */
const { execFileSync } = require('node:child_process');
exports.default = async (c) => {
  if (c.electronPlatformName !== 'darwin') return;
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', `${c.appOutDir}/${c.packager.appInfo.productFilename}.app`], { stdio: 'inherit' });
};
