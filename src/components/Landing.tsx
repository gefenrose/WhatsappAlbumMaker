import { useState } from "react";
import type { ReactNode } from "react";
import type { Language } from "../types";
import { t, type TranslationKey } from "../lib/i18n";
import { ZipImporter } from "./ZipImporter";
import type { ImportInput } from "../lib/importFiles";
import {
  IconChat,
  IconDocument,
  IconDownload,
  IconGlobe,
  IconInfo,
  IconLock,
  IconSlides,
  IconUpload,
} from "./Icons";

type Platform = "ios" | "android" | "web";

type LandingProps = {
  language: Language;
  loading: boolean;
  progress: number;
  errorMessage: string | null;
  onImport: (input: ImportInput) => void;
};

const STEPS: Record<Platform, TranslationKey[]> = {
  ios: ["iosStep1", "iosStep2", "iosStep3", "iosStep4", "exportFinalStep"],
  android: ["androidStep1", "androidStep2", "androidStep3", "androidStep4", "exportFinalStep"],
  web: ["webStep1", "webStep2", "webStep3", "webStep4", "webStep5"],
};

const PLATFORM_LABELS: Record<Platform, string> = {
  ios: "iPhone",
  android: "Android",
  web: "WhatsApp Web",
};

const FLOW: { icon: ReactNode; key: TranslationKey }[] = [
  { icon: <IconChat />, key: "flowExport" },
  { icon: <IconUpload />, key: "flowUpload" },
  { icon: <IconDownload />, key: "flowDownload" },
];

// Phones see their own steps; on a computer the visitor most likely uses
// WhatsApp Web, so that tab opens first.
function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return "web";
}

export function Landing({ language, loading, progress, errorMessage, onImport }: LandingProps) {
  const [platform, setPlatform] = useState<Platform>(detectPlatform);

  return (
    <main className="landing">
      <section className="hero">
        <h2 className="hero__title">{t(language, "heroTitle")}</h2>
        <p className="hero__lead">{t(language, "heroLead")}</p>
        <ol className="flow">
          {FLOW.map(({ icon, key }, index) => (
            <li key={key} className="flow__step">
              <span className="flow__icon" aria-hidden="true">
                {icon}
              </span>
              <span className="flow__number">{index + 1}</span>
              <span className="flow__text">{t(language, key)}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="landing__grid">
        <section className="landing__card landing__card--upload" aria-labelledby="upload-title">
          <h3 className="card-title" id="upload-title">
            {t(language, "uploadTitle")}
          </h3>
          <p className="card-subtitle">{t(language, "uploadSubtitle")}</p>
          <ZipImporter language={language} onImport={onImport} disabled={loading} />

          {loading && (
            <div className="progress" role="status">
              <p className="status-text">
                {t(language, "processing")} {progress > 0 ? `${progress}%` : ""}
              </p>
              <div className="progress__track">
                <div className="progress__bar" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}
          {errorMessage && (
            <p className="error-box" role="alert">
              <IconInfo width={20} height={20} />
              {errorMessage}
            </p>
          )}

          <p className="privacy-line">
            <IconLock width={16} height={16} />
            {t(language, "privacyNotice")}
          </p>
          <a className="text-link only-mobile" href="#how-to-export">
            {t(language, "noFileYet")}
          </a>
        </section>

        <section className="landing__card" id="how-to-export" aria-labelledby="howto-title">
          <h3 className="card-title" id="howto-title">
            {t(language, "howToExportTitle")}
          </h3>

          <div className="segmented" role="tablist" aria-label={t(language, "platformLabel")}>
            {(["ios", "android", "web"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`tab-${value}`}
                aria-selected={platform === value}
                aria-controls="export-steps"
                className={`segmented__option${platform === value ? " is-active" : ""}`}
                onClick={() => setPlatform(value)}
              >
                {PLATFORM_LABELS[value]}
              </button>
            ))}
          </div>

          <ol className="steps" id="export-steps" role="tabpanel" aria-labelledby={`tab-${platform}`}>
            {STEPS[platform].map((key) => (
              <li key={key}>{t(language, key)}</li>
            ))}
          </ol>
          {platform === "web" && <p className="steps-note">{t(language, "webNote")}</p>}

          <details className="good-to-know">
            <summary>{t(language, "goodToKnowTitle")}</summary>
            <ul>
              <li>{t(language, "goodToKnow1")}</li>
              <li>{t(language, "goodToKnow2")}</li>
              <li>{t(language, "goodToKnow3")}</li>
            </ul>
          </details>
        </section>
      </div>

      <section className="outputs" aria-labelledby="outputs-title">
        <h3 className="outputs__title" id="outputs-title">
          {t(language, "outputsTitle")}
        </h3>
        <ul className="outputs__list">
          {[
            { icon: <IconGlobe />, title: "outputSiteTitle", text: "outputSiteText" },
            { icon: <IconDocument />, title: "outputWordTitle", text: "outputWordText" },
            { icon: <IconSlides />, title: "outputSlidesTitle", text: "outputSlidesText" },
          ].map((output) => (
            <li key={output.title} className="output">
              <span className="output__icon" aria-hidden="true">
                {output.icon}
              </span>
              <div>
                <p className="output__title">{t(language, output.title as TranslationKey)}</p>
                <p className="output__text">{t(language, output.text as TranslationKey)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
