import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { en, type TranslationKey } from './en';
import { te } from './te';

export type Language = 'en' | 'te';

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: TranslationKey) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('brlt_lang');
    return saved === 'te' ? 'te' : 'en';
  });

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    localStorage.setItem('brlt_lang', next);
    document.documentElement.lang = next;
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback(
    (key: TranslationKey) => {
      const dict = lang === 'te' ? te : en;
      return dict[key] || en[key] || key;
    },
    [lang]
  );

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
};

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
