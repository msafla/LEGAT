/**
 * Interface internationalisation (SPEC §21): every visible string exists in
 * French and English. Code, identifiers and comments stay in English; only
 * user-facing copy is translated in ./fr and ./en. The active language is
 * persisted in localStorage and drives the API `Accept-Language` header.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Lang } from '../../../shared/core';
import { setApiLanguage } from '../api';
import { en } from './en';
import { fr, type MessageKey } from './fr';

export type { MessageKey } from './fr';

const dictionaries: Record<Lang, Record<MessageKey, string>> = { fr, en };

export type Translate = (key: MessageKey) => string;

type I18nValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Translate;
};

const I18nContext = createContext<I18nValue | null>(null);

const STORAGE_KEY = 'astree.lang';

function initialLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'fr' || stored === 'en') return stored;
  } catch {
    /* localStorage unavailable */
  }
  return 'fr';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => {
      // Before children effects run: the next request must carry this language.
      setApiLanguage(lang);
      return {
      lang,
      setLang: setLangState,
      t: (key) => dictionaries[lang][key] ?? dictionaries.fr[key] ?? key,
      };
    },
    [lang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>');
  return value;
}
