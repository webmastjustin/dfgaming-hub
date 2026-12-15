package com.dfgaming.manager

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

/**
 * Direct WebView JavaScriptInterface bridge (`window.DFGAndroid`) for DFGaming Manager.
 * Handles native Android APK installation via FileProvider, installed package queries,
 * launching installed Android apps, and system uninstall prompts.
 */
class AndroidBridge(private val activity: Activity) {

    @JavascriptInterface
    fun ping(): String {
        return JSONObject()
            .put("ok", true)
            .put("packageName", activity.packageName)
            .put("sdkInt", Build.VERSION.SDK_INT)
            .toString()
    }

    @JavascriptInterface
    fun installApk(apkPath: String): String {
        val result = JSONObject()
        try {
            val apkFile = File(apkPath)
            if (!apkFile.exists()) {
                return result
                    .put("ok", false)
                    .put("error", "APK file not found at $apkPath")
                    .toString()
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !activity.packageManager.canRequestPackageInstalls()
            ) {
                activity.runOnUiThread {
                    val settingsIntent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}")
                    ).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(settingsIntent)
                }
                return result
                    .put("ok", true)
                    .put("status", "permission_required")
                    .put(
                        "message",
                        "Enable 'Allow from this source' for DFGaming Manager in Android Settings, then come back and tap Install again."
                    )
                    .toString()
            }

            val apkUri = resolveShareableApkUri(apkFile)

            activity.runOnUiThread {
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(installIntent)
            }

            result
                .put("ok", true)
                .put("status", "installer_launched")
                .put("message", "Android package installer opened.")
        } catch (e: Exception) {
            result
                .put("ok", false)
                .put("error", e.message ?: e.toString())
        }
        return result.toString()
    }

    private fun resolveShareableApkUri(apkFile: File): Uri {
        val authority = "${activity.packageName}.fileprovider"
        return try {
            FileProvider.getUriForFile(activity, authority, apkFile)
        } catch (_: IllegalArgumentException) {
            val stagedDir = File(activity.cacheDir, "apks").apply { mkdirs() }
            val stagedFile = File(stagedDir, apkFile.name)
            apkFile.copyTo(stagedFile, overwrite = true)
            FileProvider.getUriForFile(activity, authority, stagedFile)
        }
    }

    @JavascriptInterface
    fun launchPackage(packageId: String): String {
        val result = JSONObject()
        try {
            if (packageId.isBlank()) {
                return result
                    .put("ok", false)
                    .put("notInstalled", true)
                    .put("error", "No Android package ID configured for this app.")
                    .toString()
            }
            val launchIntent = activity.packageManager.getLaunchIntentForPackage(packageId)
            if (launchIntent == null) {
                return result
                    .put("ok", false)
                    .put("notInstalled", true)
                    .put("error", "App '$packageId' is not installed on this device yet.")
                    .toString()
            }
            activity.runOnUiThread {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(launchIntent)
            }
            result.put("ok", true)
        } catch (e: Exception) {
            result.put("ok", false).put("error", e.message ?: e.toString())
        }
        return result.toString()
    }

    @JavascriptInterface
    fun getInstalledPackageInfo(packageId: String): String {
        val result = JSONObject()
        try {
            if (packageId.isBlank()) {
                return result.put("installed", false).toString()
            }
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                activity.packageManager.getPackageInfo(
                    packageId,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                activity.packageManager.getPackageInfo(packageId, 0)
            }
            result
                .put("installed", true)
                .put("versionName", pkgInfo.versionName ?: "")
        } catch (_: PackageManager.NameNotFoundException) {
            result.put("installed", false)
        } catch (e: Exception) {
            result.put("installed", false).put("error", e.message ?: e.toString())
        }
        return result.toString()
    }

    @JavascriptInterface
    fun uninstallPackage(packageId: String): String {
        val result = JSONObject()
        try {
            if (packageId.isBlank()) {
                return result.put("ok", false).put("error", "Missing packageId").toString()
            }
            activity.runOnUiThread {
                val intent = Intent(Intent.ACTION_DELETE).apply {
                    data = Uri.parse("package:$packageId")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
            }
            result.put("ok", true)
        } catch (e: Exception) {
            result.put("ok", false).put("error", e.message ?: e.toString())
        }
        return result.toString()
    }
}
