#!/usr/bin/env node
/**
 * Wires the DFGaming Android WebView bridge (`AndroidBridge.kt`), `MainActivity.kt` hook,
 * FileProvider, and REQUEST_INSTALL_PACKAGES permission into the generated Tauri Android project
 * (`src-tauri/gen/android`). Run automatically in CI or locally after `npx tauri android init`.
 */
import fs from "node:fs";
import path from "node:path";

const managerDir = path.resolve(process.cwd());
const tauriDir = path.join(managerDir, "src-tauri");
const bridgeDir = path.join(tauriDir, "android-bridge");
const androidAppDir = path.join(tauriDir, "gen", "android", "app", "src", "main");

if (!fs.existsSync(androidAppDir)) {
  console.error(
    `[patch-android] Android project not found at ${androidAppDir}. Run 'npx tauri android init' first.`
  );
  process.exit(1);
}

// 1. Copy AndroidBridge.kt into Kotlin package tree
const kotlinPkgDir = path.join(androidAppDir, "java", "com", "dfgaming", "manager");
fs.mkdirSync(kotlinPkgDir, { recursive: true });
fs.copyFileSync(
  path.join(bridgeDir, "AndroidBridge.kt"),
  path.join(kotlinPkgDir, "AndroidBridge.kt")
);

// 2. Patch MainActivity.kt to register window.DFGAndroid on the Tauri WebView
const mainActivityPath = path.join(kotlinPkgDir, "MainActivity.kt");
const mainActivitySource = `package com.dfgaming.manager

import android.annotation.SuppressLint
import android.webkit.WebView

class MainActivity : TauriActivity() {
  @SuppressLint("JavascriptInterface")
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(AndroidBridge(this), "DFGAndroid")
  }
}
`;
fs.writeFileSync(mainActivityPath, mainActivitySource, "utf8");

// 3. Copy file_paths.xml for FileProvider
const xmlDir = path.join(androidAppDir, "res", "xml");
fs.mkdirSync(xmlDir, { recursive: true });
fs.copyFileSync(
  path.join(bridgeDir, "file_paths.xml"),
  path.join(xmlDir, "dfg_file_paths.xml")
);

// 4. Patch AndroidManifest.xml with REQUEST_INSTALL_PACKAGES, QUERY_ALL_PACKAGES, and FileProvider
const manifestPath = path.join(androidAppDir, "AndroidManifest.xml");
let manifest = fs.readFileSync(manifestPath, "utf8");

if (!manifest.includes("android.permission.REQUEST_INSTALL_PACKAGES")) {
  manifest = manifest.replace(
    "<application",
    `    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />\n\n    <application`
  );
}

if (!manifest.includes("dfg_file_paths")) {
  const providerXml = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/dfg_file_paths" />
        </provider>
    </application>`;
  manifest = manifest.replace("</application>", providerXml);
}

fs.writeFileSync(manifestPath, manifest, "utf8");
console.log(
  "[patch-android] Wired AndroidBridge (window.DFGAndroid), MainActivity.kt, and FileProvider into Android project."
);
