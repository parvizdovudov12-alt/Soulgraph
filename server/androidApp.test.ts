import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import {
  ANDROID_APK_DOWNLOAD_PATH,
  ANDROID_APK_MIME,
  ANDROID_APP_INFO_PATH,
  ANDROID_ASSETLINKS_PATH,
  buildAssetLinks,
  getAndroidAppInfo,
  parseAndroidCertFingerprints,
  registerAndroidAppRoutes,
  type AndroidAppRouteOptions,
} from "./androidApp.ts";

async function withAndroidApp(
  options: AndroidAppRouteOptions,
  run: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  registerAndroidAppRoutes(app, options);
  app.use("*", (_req, res) => {
    res.status(200).type("html").send("<html>spa fallback</html>");
  });

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("assetlinks fingerprints accept colon and plain hex forms", () => {
  const colon = "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
  const plain = colon.replace(/:/g, "").toLowerCase();
  assert.deepEqual(parseAndroidCertFingerprints(`${plain}, ${colon}`), [colon]);
  assert.deepEqual(parseAndroidCertFingerprints("not-a-fingerprint"), []);
  assert.deepEqual(buildAssetLinks([]), []);
});

test("assetlinks returns an empty array when ANDROID_CERT_SHA256 is missing", async () => {
  await withAndroidApp({ certSha256: "" }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}${ANDROID_ASSETLINKS_PATH}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/);
    assert.deepEqual(await response.json(), []);
  });
});

test("assetlinks publishes the configured package and fingerprints", async () => {
  const fingerprint = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  await withAndroidApp({ certSha256: fingerprint }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}${ANDROID_ASSETLINKS_PATH}`);
    const body = await response.json();
    assert.equal(body[0].target.package_name, "ru.soulgraph.app");
    assert.deepEqual(body[0].target.sha256_cert_fingerprints, [
      "01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF",
    ]);
  });
});

test("missing APK never falls through to the SPA and reports unavailable", async () => {
  const downloadsDir = await mkdtemp(path.join(tmpdir(), "soulgraph-apk-missing-"));
  try {
    await withAndroidApp({ downloadsDir, appVersion: "1.0.0" }, async (baseUrl) => {
      const infoResponse = await fetch(`${baseUrl}${ANDROID_APP_INFO_PATH}`);
      assert.equal(infoResponse.status, 200);
      assert.deepEqual(await infoResponse.json(), {
        available: false,
        downloadUrl: ANDROID_APK_DOWNLOAD_PATH,
        fileName: "soulgraph.apk",
        version: "1.0.0",
        sizeBytes: null,
      });

      const apkResponse = await fetch(`${baseUrl}${ANDROID_APK_DOWNLOAD_PATH}`);
      assert.equal(apkResponse.status, 404);
      assert.match(apkResponse.headers.get("content-type") ?? "", /application\/json/);
      const body = await apkResponse.json();
      assert.equal(body.available, false);
    });
  } finally {
    await rm(downloadsDir, { recursive: true, force: true });
  }
});

test("available APK is served as an Android package attachment", async () => {
  const downloadsDir = await mkdtemp(path.join(tmpdir(), "soulgraph-apk-present-"));
  const apkPath = path.join(downloadsDir, "soulgraph.apk");
  await writeFile(apkPath, Buffer.from("fake-apk-bytes"));
  await writeFile(`${apkPath}.json`, JSON.stringify({ version: "1.2.3" }));

  try {
    const info = getAndroidAppInfo(process.env, { downloadsDir });
    assert.equal(info.available, true);
    assert.equal(info.version, "1.2.3");
    assert.equal(info.sizeBytes, 14);

    await withAndroidApp({ downloadsDir }, async (baseUrl) => {
      const apkResponse = await fetch(`${baseUrl}${ANDROID_APK_DOWNLOAD_PATH}`);
      assert.equal(apkResponse.status, 200);
      assert.equal(apkResponse.headers.get("content-type"), ANDROID_APK_MIME);
      assert.match(apkResponse.headers.get("content-disposition") ?? "", /attachment; filename="soulgraph.apk"/);
      assert.equal(await apkResponse.text(), "fake-apk-bytes");

      const headResponse = await fetch(`${baseUrl}${ANDROID_APK_DOWNLOAD_PATH}`, { method: "HEAD" });
      assert.equal(headResponse.status, 200);
      assert.equal(headResponse.headers.get("content-type"), ANDROID_APK_MIME);
    });
  } finally {
    await rm(downloadsDir, { recursive: true, force: true });
  }
});
