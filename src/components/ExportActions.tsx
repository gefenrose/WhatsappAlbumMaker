import type { Language } from "../types";
import { t } from "../lib/i18n";
import { IconDownload } from "./Icons";

type ExportActionsProps = {
  language: Language;
  exporting: boolean;
  onExportDigitalAlbum: () => void;
  onExportWord: () => void;
  onExportPowerPoint: () => void;
};

export function ExportActions({
  language,
  exporting,
  onExportDigitalAlbum,
  onExportWord,
  onExportPowerPoint,
}: ExportActionsProps) {
  return (
    <div className="export-actions">
      <button type="button" className="button button--primary" onClick={onExportDigitalAlbum} disabled={exporting}>
        <IconDownload />
        {exporting ? t(language, "exporting") : t(language, "exportDigitalAlbum")}
      </button>
      <button type="button" className="button button--secondary" onClick={onExportWord} disabled={exporting}>
        {t(language, "exportWord")}
      </button>
      <button type="button" className="button button--secondary" onClick={onExportPowerPoint} disabled={exporting}>
        {t(language, "exportPowerPoint")}
      </button>
    </div>
  );
}
