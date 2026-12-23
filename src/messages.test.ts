// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { languageOf, translations } from './messages';

it('uses the storefront language, falling back to English for unsupported languages', () => {
    expect(languageOf('fr_CA')).toBe('fr');
    expect(languageOf('ja-JP')).toBe('ja');
    expect(languageOf('EN-AU')).toBe('en');
    expect(languageOf('nl')).toBe('en');
    expect(languageOf('constructor')).toBe('en');
});

function placeholders(text: string) {
    return [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).toSorted();
}

for (const [lang, copy] of Object.entries(translations)) {
    it(`keeps the same counts and placeholders in ${lang}`, () => {
        const original: Record<string, string> = translations.en;
        expect(Object.keys(copy).toSorted()).toEqual(Object.keys(original).toSorted());
        for (const [key, text] of Object.entries(copy)) {
            expect(text.trim()).not.toEqual('');
            expect(placeholders(text)).toEqual(placeholders(original[key] ?? ''));
        }
    });
}
