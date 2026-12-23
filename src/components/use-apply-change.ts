"use client";

import { useActionState } from "react";
import { applyChange, type FormState } from "@/app/actions";
import { useLocale } from "@/i18n/client";

/**
 * Form state for `applyChange`. A lost connection comes back as a form error: if the
 * failed request were thrown, the error page would replace the form and what was typed in it.
 */
export function useApplyChange(onResult?: (result: FormState, form: FormData) => void) {
  const { t } = useLocale();
  return useActionState<FormState, FormData>(async (previous, form) => {
    let result: FormState;
    try {
      result = await applyChange(previous, form);
    } catch (error) {
      console.error(error);
      return { error: t.errors.generic.noResponse };
    }
    onResult?.(result, form);
    return result;
  }, {});
}
