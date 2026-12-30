import fs from "fs";
import path from "path";
import type { Express, Request, Response } from "express";

export const ANDROID_PACKAGE_NAME = "ru.soulgraph.app";
export const ANDROID_APK_FILENAME = "soulgraph.apk";
export const ANDROID_APK_DOWNLOAD_PATH = `/downloads/${ANDROID_APK_FILENAME}`;
export const ANDROID_APP_INFO_PATH = "/downloads/android.json";
export const ANDROID_ASSETLINKS_PATH = "/.well-known/assetlinks.json";
export const ANDROID_APK_MIME = "application/vnd.android.package-archive";

export interface AndroidAppRouteOptions {
  downloadsDir?: string;
  certSha256?: string;
  appVersion?: string;
}

export interface AndroidAppInfo {
  available: boolean;
  downloadUrl: string;
  fileName: string;
  version: string | null;
  sizeBytes: number | null;
}

export function resolveDownloadsDir(
  env: NodeJS.ProcessEnv = process.env,
  override?: string,
): string {
  const configured = override?.trim() || env.DOWNLOADS_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), "downloads");
}

export function resolveApkPath(
  env: NodeJS.ProcessEnv = process.env,
  overrideDir?: string,
): string {
  return path.join(resolveDownloadsDir(env, overrideDir), ANDROID_APK_FILENAME);
}

export function normalizeSha256Fingerprint(value: string): string | null {
  const hex = value.trim().replace(/:/g, "").toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(hex)) {
    return null;
  }
  return hex.match(/.{2}/g)!.join(":");
}

export function parseAndroidCertFingerprints(raw: string | undefined): string[] {
  if (!raw?.trim()) {
    return [];
  }

  const fingerprints: string[] = [];
  for (const part of raw.split(",")) {
    const normalized = normalizeSha256Fingerprint(part);
    if (normalized && !fingerprints.includes(normalized)) {
      fingerprints.push(normalized);
    }
  }
  return fingerprints;
}

export function buildAssetLinks(fingerprints: string[]) {
  if (fingerprints.length === 0) {
    return [];
  }

  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE_NAME,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

function readSidecarVersion(apkPath: string): string | null {
  const sidecarPath = `${apkPath}.json`;
  try {
    const parsed = JSON.parse(fs.readFileSync(sidecarPath, "utf8")) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version.trim() ? parsed.version.trim() : null;
  } catch {
    return null;
  }
}

export function getAndroidAppInfo(
  env: NodeJS.ProcessEnv = process.env,
  options: AndroidAppRouteOptions = {},
): AndroidAppInfo {
  const apkPath = resolveApkPath(env, options.downloadsDir);
  const envVersion = options.appVersion?.trim() || env.ANDROID_APP_VERSION?.trim() || null;

  try {
    const stats = fs.statSync(apkPath);
    if (!stats.isFile() || stats.size <= 0) {
      return unavailableInfo(envVersion);
    }

    return {
      available: true,
      downloadUrl: ANDROID_APK_DOWNLOAD_PATH,
      fileName: ANDROID_APK_FILENAME,
      version: readSidecarVersion(apkPath) ?? envVersion,
      sizeBytes: stats.size,
    };
  } catch {
    return unavailableInfo(envVersion);
  }
}

function unavailableInfo(version: string | null): AndroidAppInfo {
  return {
    available: false,
    downloadUrl: ANDROID_APK_DOWNLOAD_PATH,
    fileName: ANDROID_APK_FILENAME,
    version,
    sizeBytes: null,
  };
}

function readOptions(options: AndroidAppRouteOptions): Required<AndroidAppRouteOptions> {
  return {
    downloadsDir: options.downloadsDir ?? process.env.DOWNLOADS_DIR ?? "",
    certSha256: options.certSha256 ?? process.env.ANDROID_CERT_SHA256 ?? "",
    appVersion: options.appVersion ?? process.env.ANDROID_APP_VERSION ?? "",
  };
}

export function registerAndroidAppRoutes(app: Express, options: AndroidAppRouteOptions = {}) {
  const sendAssetLinks = (_req: Request, res: Response) => {
    const current = readOptions(options);
    const fingerprints = parseAndroidCertFingerprints(current.certSha256);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(buildAssetLinks(fingerprints));
  };

  const sendAndroidAppInfo = (_req: Request, res: Response) => {
    const current = readOptions(options);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(getAndroidAppInfo(process.env, current));
  };

  const sendAndroidApk = (req: Request, res: Response) => {
    const current = readOptions(options);
    const info = getAndroidAppInfo(process.env, current);
    if (!info.available) {
      res.status(404).json({
        available: false,
        message: "Android app is not available yet",
      });
      return;
    }

    const apkPath = resolveApkPath(process.env, current.downloadsDir);
    res.setHeader("Content-Type", ANDROID_APK_MIME);
    res.setHeader("Content-Disposition", `attachment; filename="${ANDROID_APK_FILENAME}"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "HEAD") {
      res.setHeader("Content-Length", String(info.sizeBytes ?? 0));
      res.status(200).end();
      return;
    }

    res.sendFile(apkPath);
  };

  app.get(ANDROID_ASSETLINKS_PATH, sendAssetLinks);
  app.head(ANDROID_ASSETLINKS_PATH, sendAssetLinks);
  app.get(ANDROID_APP_INFO_PATH, sendAndroidAppInfo);
  app.head(ANDROID_APP_INFO_PATH, (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).end();
  });
  app.get(ANDROID_APK_DOWNLOAD_PATH, sendAndroidApk);
  app.head(ANDROID_APK_DOWNLOAD_PATH, sendAndroidApk);
}
