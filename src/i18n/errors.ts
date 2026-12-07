import { dictionaries, type Locale, type Messages } from ".";

// This module imports the dictionaries; `index.ts` must never import it back.

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type ErrorKey = Leaves<Messages["errors"], "errors.">;
export type ErrorParam = string | number | UserError;
export type ErrorParams = Record<string, ErrorParam>;

/** Replaces `{name}` placeholders; unknown placeholders are left untouched. */
export function format(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

function lookup(messages: Messages, key: string): string {
  const value = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);
  return typeof value === "string" ? value : key;
}

function render(key: ErrorKey, params: ErrorParams, locale: Locale): string {
  const resolved: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(params)) resolved[name] = value instanceof UserError ? render(value.key, value.params, locale) : value;
  return format(lookup(dictionaries[locale], key), resolved);
}

/**
 * A validation failure shown to the user. It extends RangeError so existing
 * `instanceof RangeError` handling keeps working; `.message` is the English text.
 */
export class UserError extends RangeError {
  readonly key: ErrorKey;
  readonly params: ErrorParams;

  constructor(key: ErrorKey, params: ErrorParams = {}) {
    super(render(key, params, "en"));
    this.name = "UserError";
    this.key = key;
    this.params = params;
  }

  localize(locale: Locale): string {
    return render(this.key, this.params, locale);
  }
}

export function userError(key: ErrorKey, params?: ErrorParams): UserError {
  return new UserError(key, params);
}

export function localizeError(error: unknown, locale: Locale): string {
  if (error instanceof UserError) return error.localize(locale);
  if (error instanceof RangeError) return error.message;
  return dictionaries[locale].errors.generic.notSaved;
}
