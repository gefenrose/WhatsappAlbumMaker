import { useEffect } from "react";
import type { Language, VisibleFields } from "../types";
import { t } from "../lib/i18n";
import { senderColor, senderInitial } from "../lib/senderColor";
import {
  DATE_FORMATS,
  TIME_FORMATS,
  createDateFormatter,
  createTimeFormatter,
  writeRawDate,
  type DateFormatId,
  type TimeFormatId,
} from "../lib/dateFormat";
import { ExportActions } from "./ExportActions";
import { IconCheck, IconClose, IconPlus, IconRestore, IconUpload } from "./Icons";

/** Keeps a run of mixed Hebrew/Latin text in its own order inside a line
 * (first-strong isolate), so "6:44 PM" doesn't get scrambled in an RTL menu. */
function isolate(text: string): string {
  return `\u2068${text}\u2069`;
}

type SidebarProps = {
  language: Language;
  open: boolean;
  onClose: () => void;
  senders: string[];
  senderFilter: string[];
  onToggleSender: (sender: string) => void;
  onClearSenderFilter: () => void;
  hasVideos: boolean;
  includeVideos: boolean;
  onIncludeVideosChange: (value: boolean) => void;
  visibleFields: VisibleFields;
  onToggleField: (field: keyof VisibleFields) => void;
  dateFormat: DateFormatId;
  onDateFormatChange: (format: DateFormatId) => void;
  /** A date from this album, to show what each format looks like. */
  sampleDate: string;
  /** All of the album's dates, so the sample is read in the chat's own order. */
  dateSamples: string[];
  timeFormat: TimeFormatId;
  onTimeFormatChange: (format: TimeFormatId) => void;
  /** A time from this album, to show what each format looks like. */
  sampleTime: string;
  orderChanged: boolean;
  onResetOrder: () => void;
  onNewImport: () => void;
  onAddMedia: () => void;
  exporting: boolean;
  exportError: string | null;
  onExportDigitalAlbum: () => void;
  onExportWord: () => void;
  onExportPowerPoint: () => void;
};

const FIELD_TOGGLES: { field: keyof VisibleFields; labelKey: "showDate" | "showTime" | "showSender" | "showCaption" }[] = [
  { field: "date", labelKey: "showDate" },
  { field: "time", labelKey: "showTime" },
  { field: "sender", labelKey: "showSender" },
  { field: "caption", labelKey: "showCaption" },
];

export function Sidebar(props: SidebarProps) {
  const { language, open, onClose } = props;
  const sample = props.sampleDate || writeRawDate(new Date(), "DMY");
  const samples = props.sampleDate ? props.dateSamples : [sample];
  const sampleTime = props.sampleTime || "18:30";

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  return (
    <>
      <div className={`sheet-backdrop no-print${open ? " is-open" : ""}`} onClick={onClose} aria-hidden="true" />
      <aside
        id="album-options"
        className={`sidebar no-print${open ? " is-open" : ""}`}
        aria-label={t(language, "albumOptions")}
      >
        <div className="sidebar__sheet-header">
          <span className="sheet-grabber" aria-hidden="true" />
          <h2 className="sidebar__sheet-title">{t(language, "albumOptions")}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t(language, "closeOptions")}>
            <IconClose />
          </button>
        </div>

        <section className="sidebar__section sidebar__section--add">
          <button type="button" className="button button--secondary sidebar__add" onClick={props.onAddMedia}>
            <IconPlus />
            {t(language, "addMediaLong")}
          </button>
        </section>

        <section className="sidebar__section sidebar__section--export">
          <h3 className="sidebar__heading">{t(language, "exportTitle")}</h3>
          <ExportActions
            language={language}
            exporting={props.exporting}
            onExportDigitalAlbum={props.onExportDigitalAlbum}
            onExportWord={props.onExportWord}
            onExportPowerPoint={props.onExportPowerPoint}
          />
          {props.exportError && <p className="error-text">{props.exportError}</p>}
        </section>

        <section className="sidebar__section">
          <h3 className="sidebar__heading">{t(language, "displayTitle")}</h3>
          <ul className="settings-list">
            {FIELD_TOGGLES.map(({ field, labelKey }) => [
              <li key={field}>
                <label className="settings-row">
                  <span>{t(language, labelKey)}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch"
                    checked={props.visibleFields[field]}
                    onChange={() => props.onToggleField(field)}
                  />
                </label>
              </li>,
              // The format choice sits right under the date switch it belongs to.
              field === "date" && props.visibleFields.date && (
              <li key="date-format">
                <label className="settings-row settings-row--stacked">
                  <span>{t(language, "dateFormatLabel")}</span>
                  <select
                    className="select"
                    value={props.dateFormat}
                    onChange={(event) => props.onDateFormatChange(event.target.value as DateFormatId)}
                  >
                    {DATE_FORMATS.map((format) => {
                      const example = createDateFormatter(samples, format, language)(sample);
                      return (
                        <option key={format} value={format}>
                          {format === "original"
                            ? `${t(language, "dateFormatOriginal")} (${isolate(example)})`
                            : `${isolate(example)}  —  ${isolate(format)}`}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </li>
              ),
              field === "time" && props.visibleFields.time && (
              <li key="time-format">
                <label className="settings-row settings-row--stacked">
                  <span>{t(language, "timeFormatLabel")}</span>
                  <select
                    className="select"
                    value={props.timeFormat}
                    onChange={(event) => props.onTimeFormatChange(event.target.value as TimeFormatId)}
                  >
                    {TIME_FORMATS.map((format) => {
                      const example = createTimeFormatter(format, language)(sampleTime);
                      return (
                        <option key={format} value={format}>
                          {format === "original"
                            ? `${t(language, "dateFormatOriginal")} (${isolate(example)})`
                            : `${isolate(example)}  —  ${isolate(format)}`}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </li>
              ),
            ])}
            {props.hasVideos && (
              <li>
                <label className="settings-row">
                  <span>{t(language, "includeVideos")}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch"
                    checked={props.includeVideos}
                    onChange={(event) => props.onIncludeVideosChange(event.target.checked)}
                  />
                </label>
              </li>
            )}
          </ul>
        </section>

        {props.senders.length > 1 && (
          <section className="sidebar__section">
            <h3 className="sidebar__heading">{t(language, "sendersTitle")}</h3>
            <ul className="sender-list">
              <li>
                <button
                  type="button"
                  className="sender-row"
                  aria-pressed={props.senderFilter.length === 0}
                  onClick={props.onClearSenderFilter}
                >
                  <span className="avatar avatar--all" aria-hidden="true">
                    {props.senders.length}
                  </span>
                  <span className="sender-row__name">{t(language, "allSenders")}</span>
                  {props.senderFilter.length === 0 && <IconCheck className="sender-row__check" />}
                </button>
              </li>
              {props.senders.map((sender) => {
                const active = props.senderFilter.includes(sender);
                return (
                  <li key={sender}>
                    <button
                      type="button"
                      className="sender-row"
                      aria-pressed={active}
                      onClick={() => props.onToggleSender(sender)}
                    >
                      <span className="avatar" style={{ background: senderColor(sender) }} aria-hidden="true">
                        {senderInitial(sender)}
                      </span>
                      <span className="sender-row__name">{sender}</span>
                      {active && <IconCheck className="sender-row__check" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="sidebar__section">
          <p className="sidebar__hint">{t(language, "reorderHint")}</p>
          <div className="sidebar__buttons">
            <button
              type="button"
              className="button button--secondary"
              onClick={props.onResetOrder}
              disabled={!props.orderChanged}
            >
              <IconRestore />
              {t(language, "resetOrder")}
            </button>
            <button type="button" className="button button--ghost" onClick={props.onNewImport}>
              <IconUpload />
              {t(language, "newImport")}
            </button>
          </div>
        </section>
      </aside>
    </>
  );
}
