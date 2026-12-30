import { useEffect, useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

interface AndroidAppInfo {
  available: boolean;
  downloadUrl: string;
  fileName: string;
  version: string | null;
  sizeBytes: number | null;
}

const copy = {
  ru: {
    eyebrow: "Приложение для телефона",
    title: "Soulgraph на Android",
    lead: "Скачайте установочный файл и откройте график жизни с домашнего экрана.",
    download: "Скачать для Android",
    soon: "Скоро",
    soonHint: "Установочный файл появится здесь, как только сборка будет на сервере.",
    version: "Версия",
    size: "Размер",
    stepsTitle: "Как установить",
    steps: [
      "Скачайте файл Soulgraph.",
      "Если телефон спросит, разрешите установку из этого источника.",
      "Откройте скачанный файл и установите приложение.",
    ],
  },
  en: {
    eyebrow: "Phone app",
    title: "Soulgraph on Android",
    lead: "Download the install file and open your life chart from the home screen.",
    download: "Download for Android",
    soon: "Coming soon",
    soonHint: "The install file will appear here as soon as the build is on the server.",
    version: "Version",
    size: "Size",
    stepsTitle: "How to install",
    steps: [
      "Download the Soulgraph file.",
      "If the phone asks, allow installation from this source.",
      "Open the downloaded file and install the app.",
    ],
  },
} as const;

function formatSize(sizeBytes: number, language: "ru" | "en") {
  const megabytes = sizeBytes / (1024 * 1024);
  const value = megabytes >= 10 ? megabytes.toFixed(0) : megabytes.toFixed(1);
  return language === "ru" ? `${value} МБ` : `${value} MB`;
}

export default function AndroidDownloadCard() {
  const { language } = useLanguage();
  const t = copy[language];
  const [info, setInfo] = useState<AndroidAppInfo | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch("/downloads/android.json", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("android info unavailable");
        }
        return (await response.json()) as AndroidAppInfo;
      })
      .then((payload) => {
        if (!cancelled) {
          setInfo(payload);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInfo({
            available: false,
            downloadUrl: "/downloads/soulgraph.apk",
            fileName: "soulgraph.apk",
            version: null,
            sizeBytes: null,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const available = Boolean(info?.available);
  const meta = [
    info?.version ? `${t.version} ${info.version}` : null,
    info?.sizeBytes ? `${t.size} ${formatSize(info.sizeBytes, language)}` : null,
  ].filter(Boolean);

  return (
    <div
      className="max-w-xl rounded-[1.5rem] border border-[#36c98b]/22 bg-[#082019]/72 p-5 shadow-[0_18px_55px_rgba(0,0,0,0.28)] sm:p-6"
      data-testid="android-download-card"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#36c98b]/30 bg-[#36c98b]/12 text-[#9AF6C2]">
          <Smartphone className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9AF6C2]">{t.eyebrow}</p>
          <h2 className="text-xl font-semibold tracking-tight text-white">{t.title}</h2>
          <p className="text-sm leading-relaxed text-white/64">{t.lead}</p>
        </div>
      </div>

      <div className="mt-5">
        {available ? (
          <a
            href={info?.downloadUrl || "/downloads/soulgraph.apk"}
            download={info?.fileName || "soulgraph.apk"}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#36c98b] px-5 text-sm font-semibold text-[#07110d] shadow-[0_12px_30px_rgba(54,201,139,0.28)] transition hover:bg-[#4ad89a] sm:w-auto"
            data-testid="button-download-android"
          >
            <Download className="h-4 w-4" />
            {t.download}
          </a>
        ) : (
          <div
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] px-5 text-sm font-semibold text-white/70 sm:w-auto"
            data-testid="android-download-soon"
          >
            {info ? t.soon : language === "ru" ? "Проверяем файл…" : "Checking the file…"}
          </div>
        )}
        {meta.length > 0 ? <p className="mt-2 text-xs text-white/48">{meta.join(" · ")}</p> : null}
        {!available && info ? <p className="mt-2 text-xs leading-relaxed text-white/48">{t.soonHint}</p> : null}
      </div>

      <div className="mt-5 space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/50">{t.stepsTitle}</p>
        <ol className="space-y-2">
          {t.steps.map((step, index) => (
            <li key={step} className="flex gap-3 text-sm leading-relaxed text-white/72">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[11px] font-semibold text-[#9AF6C2]">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
