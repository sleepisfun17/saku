"use client";

import { useState } from "react";
import { ImportForm } from "./import-form";
import { CompareActual } from "./compare-actual";

interface ImportWorkspaceProps {
  accounts: Array<{ id: string; name: string }>;
  currencySymbol: string;
  currencyDecimals: number;
  locale: "en" | "id";
}

export function ImportWorkspace({ accounts, currencySymbol, currencyDecimals, locale }: ImportWorkspaceProps) {
  const [file, setFile] = useState<File | null>(null);

  return (
    <>
      <ImportForm file={file} onFileChange={setFile} />
      <CompareActual
        file={file}
        accounts={accounts}
        currencySymbol={currencySymbol}
        currencyDecimals={currencyDecimals}
        locale={locale}
      />
    </>
  );
}
