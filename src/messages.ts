import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import it from './locales/it.json';
import ja from './locales/ja.json';

export const translations = { en, de, es, fr, it, ja } satisfies Record<string, typeof en>;
type Key = keyof typeof en;

function supported(key: string): key is keyof typeof translations {
    return Object.hasOwn(translations, key);
}

export function languageOf(lang: string) {
    const key = lang.toLowerCase().split(/[-_]/)[0];
    return key && supported(key) ? key : 'en';
}

export const language = languageOf(document.documentElement.lang || navigator.language);

export function t(key: Key, n?: number, total?: number) {
    return translations[language][key].replace('{n}', String(n)).replace('{total}', String(total));
}

// Store the same fallback across redirects, even when the storefront language changes.
export function displayName(name: string) {
    const fallback = /^Subscription (\d+)$/.exec(name);
    return fallback ? t('fallback', Number(fallback[1])) : name;
}
