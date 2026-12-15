package com.dfgaming.manager

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class InstallApkArgs {
    lateinit var apkPath: String
}

@InvokeArg
class PackageIdArgs {
    lateinit var packageId: String
}

/**
 * Native Android bridge for DFGaming App Manager.
 * Handles APK sideload installation via FileProvider, installed package version detection,
 * app launching, and system uninstall prompts.
 */
@TauriPlugin
class ApkInstallerPlugin(private val activity: Activity) : Plugin(activity) {

    @Command
    fun installApk(invoke: Invoke) {
        val args = invoke.parseArgs(InstallApkArgs::class.java)
        val apkFile = File(args.apkPath)
        if (!apkFile.exists()) {
            invoke.reject("APK file not found at ${args.apkPath}")
            return
        }

        // Request "Install unknown apps" permission on Android 8.0+ if not yet granted
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(settingsIntent)
            val ret = JSObject()
            ret.put("status", "permission_required")
            invoke.resolve(ret)
            return
        }

        val authority = "${activity.packageName}.fileprovider"
        val apkUri = try {
            FileProvider.getUriForFile(activity, authority, apkFile)
        } catch (_: IllegalArgumentException) {
            val stagedDir = File(activity.cacheDir, "apks").apply { mkdirs() }
            val stagedFile = File(stagedDir, apkFile.name)
            apkFile.copyTo(stagedFile, overwrite = true)
            FileProvider.getUriForFile(activity, authority, stagedFile)
        }

        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(installIntent)

        val ret = JSObject()
        ret.put("status", "installer_launched")
        invoke.resolve(ret)
    }

    @Command
    fun launchPackage(invoke: Invoke) {
        val args = invoke.parseArgs(PackageIdArgs::class.java)
        val launchIntent = activity.packageManager.getLaunchIntentForPackage(args.packageId)
        if (launchIntent == null) {
            invoke.reject("App '${args.packageId}' is not installed on this device")
            return
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(launchIntent)
        invoke.resolve()
    }

    @Command
    fun getInstalledPackageVersion(invoke: Invoke) {
        val args = invoke.parseArgs(PackageIdArgs::class.java)
        val ret = JSObject()
        try {
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                activity.packageManager.getPackageInfo(
                    args.packageId,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                activity.packageManager.getPackageInfo(args.packageId, 0)
            }
            ret.put("installed", true)
            ret.put("versionName", pkgInfo.versionName ?: "")
        } catch (_: PackageManager.NameNotFoundException) {
            ret.put("installed", false)
        }
        invoke.resolve(ret)
    }

    @Command
    fun uninstallPackage(invoke: Invoke) {
        val args = invoke.parseArgs(PackageIdArgs::class.java)
        val intent = Intent(Intent.ACTION_DELETE).apply {
            data = Uri.parse("package:${args.packageId}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(intent)
        invoke.resolve()
    }
}
