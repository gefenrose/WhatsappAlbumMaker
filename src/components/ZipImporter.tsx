import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import type { Language } from "../types";
import { t } from "../lib/i18n";
import { inputFromDataTransfer, inputFromFolderPicker, type ImportInput } from "../lib/importFiles";
import { IconUpload } from "./Icons";

type ZipImporterProps = {
  language: Language;
  onImport: (input: ImportInput) => void;
  disabled?: boolean;
};

export function ZipImporter({ language, onImport, disabled }: ZipImporterProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  // React has no typed prop for folder pickers.
  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  async function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragActive(false);
    if (disabled) return;
    const input = await inputFromDataTransfer(event.dataTransfer);
    if (input) onImport(input);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!disabled) setIsDragActive(true);
  }

  function handleZipChange() {
    const file = inputRef.current?.files?.[0];
    if (file) onImport({ kind: "zip", file });
    // Allow choosing the same file again after an error.
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleFolderChange() {
    const input = folderRef.current?.files ? inputFromFolderPicker(folderRef.current.files) : null;
    if (input) onImport(input);
    if (folderRef.current) folderRef.current.value = "";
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
      <button
        type="button"
        className="link-button drop-zone__folder"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          folderRef.current?.click();
        }}
      >
        {t(language, "chooseFolder")}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="visually-hidden"
        onChange={handleZipChange}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={folderRef}
        type="file"
        multiple
        className="visually-hidden"
        onChange={handleFolderChange}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  );
}
