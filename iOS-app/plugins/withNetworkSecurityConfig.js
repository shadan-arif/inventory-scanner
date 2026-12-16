const { withAndroidManifest, withDangerousMod, AndroidConfig } = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config>
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

/**
 * Expo config plugin that ensures Android trusts user-installed CA certificates
 * (e.g. mkcert root CA) across `expo prebuild` / `eas build` regenerations.
 */
function withNetworkSecurityConfig(config) {
  config = withAndroidManifest(config, (mod) => {
    const mainApp = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    mainApp.$["android:networkSecurityConfig"] = "@xml/network_security_config";
    return mod;
  });

  config = withDangerousMod(config, [
    "android",
    async (mod) => {
      const xmlDir = path.join(mod.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, "network_security_config.xml"), NETWORK_SECURITY_CONFIG, "utf8");
      return mod;
    },
  ]);

  return config;
}

module.exports = withNetworkSecurityConfig;
