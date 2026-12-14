import { useRef, useState } from "react";
import type { DragEvent } from "react";
import type { Language } from "../types";
import { t } from "../lib/i18n";
import { IconUpload } from "./Icons";

type ZipImporterProps = {
  language: Language;
  onFileSelected: (file: File) => void;
  disabled?: boolean;
};

export function ZipImporter({ language, onFileSelected, disabled }: ZipImporterProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragActive(false);
    if (disabled) return;
    const file = event.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!disabled) setIsDragActive(true);
  }

  function handleInputChange() {
    const file = inputRef.current?.files?.[0];
    if (file) onFileSelected(file);
    // Allow choosing the same file again after an error.
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div
      className={`drop-zone${isDragActive ? " drop-zone--active" : ""}${disabled ? " drop-zone--disabled" : ""}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragActive(false)}
      onClick={() => !disabled && inputRef.current?.click()}
    >
      <div className="drop-zone__icon" aria-hidden="true">
        <IconUpload width={32} height={32} />
      </div>
      <button
        type="button"
        className="button button--primary button--large"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          inputRef.current?.click();
        }}
      >
        {t(language, "chooseFile")}
      </button>
      <p className="drop-zone__hint">{t(language, "dragHint")}</p>
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="visually-hidden"
        onChange={handleInputChange}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  );
}
