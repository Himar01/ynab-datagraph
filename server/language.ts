// Idioma de la app (IDI-1). El servidor lo lee de APP_LANGUAGE y lo escribe en la página, de donde lo toma el navegador.

export type Language = 'en' | 'es';

export function languageOf(value: string | undefined): Language | null {
  const text = (value ?? '').trim().toLowerCase();
  return text === '' || text === 'en' ? 'en' : text === 'es' ? 'es' : null;
}

export const LANGUAGE: Language = languageOf(typeof document === 'undefined' ? process.env.APP_LANGUAGE : document.documentElement.lang) ?? 'en';

// Para fechas, números y orden alfabético.
export const LOCALE = LANGUAGE === 'es' ? 'es-ES' : 'en-GB';

// Los dos textos van juntos, donde se usan (IDI-2).
export const tr = <T>(spanish: T, english: T): T => (LANGUAGE === 'es' ? spanish : english);
