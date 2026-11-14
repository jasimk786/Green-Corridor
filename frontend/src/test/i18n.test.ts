import { describe, it, expect, beforeEach } from 'vitest';
import i18n, { SUPPORTED_LANGUAGES, changeLanguage, STORAGE_LANG_KEY } from '@/i18n';

describe('Multilingual i18n System', () => {
  beforeEach(async () => {
    await changeLanguage('en');
  });

  it('supports exactly 7 regional and national languages', () => {
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
    expect(codes).toEqual(['en', 'kn', 'hi', 'ta', 'te', 'ml', 'mr']);
  });

  it('contains native script names for all 7 languages in the selector', () => {
    const nativeNames = SUPPORTED_LANGUAGES.map((l) => l.nativeName);
    expect(nativeNames).toEqual([
      'English',
      'ಕನ್ನಡ',
      'हिन्दी',
      'தமிழ்',
      'తెలుగు',
      'മലയാളം',
      'मराठी',
    ]);
  });

  it('switches languages dynamically and updates document.documentElement.lang', async () => {
    await changeLanguage('kn');
    expect(i18n.language).toBe('kn');
    expect(document.documentElement.lang).toBe('kn');
    expect(localStorage.getItem(STORAGE_LANG_KEY)).toBe('kn');

    await changeLanguage('hi');
    expect(i18n.language).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
    expect(localStorage.getItem(STORAGE_LANG_KEY)).toBe('hi');

    await changeLanguage('ta');
    expect(i18n.language).toBe('ta');
    expect(document.documentElement.lang).toBe('ta');

    await changeLanguage('te');
    expect(i18n.language).toBe('te');

    await changeLanguage('ml');
    expect(i18n.language).toBe('ml');

    await changeLanguage('mr');
    expect(i18n.language).toBe('mr');

    await changeLanguage('en');
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('correctly translates core emergency keys across all 7 languages', async () => {
    // English
    await changeLanguage('en');
    expect(i18n.t('driver.startEmergency')).toContain('Emergency');
    expect(i18n.t('driver.signalStatus')).toBe('Signal Status');

    // Kannada
    await changeLanguage('kn');
    expect(i18n.t('driver.startEmergency')).toContain('ತುರ್ತು');
    expect(i18n.t('driver.signalStatus')).toContain('ಸಿಗ್ನಲ್ ಸ್ಥಿತಿ');

    // Hindi
    await changeLanguage('hi');
    expect(i18n.t('driver.startEmergency')).toBe('आपातकाल शुरू करें');
    expect(i18n.t('driver.signalStatus')).toBe('सिग्नल स्थिति');

    // Tamil
    await changeLanguage('ta');
    expect(i18n.t('driver.startEmergency')).toContain('அவசர');
    expect(i18n.t('driver.signalStatus')).toContain('சிக்னல் நிலை');

    // Telugu
    await changeLanguage('te');
    expect(i18n.t('driver.startEmergency')).toContain('అత్యవసర');
    expect(i18n.t('driver.signalStatus')).toContain('సిగ్నల్ స్థితి');

    // Malayalam
    await changeLanguage('ml');
    expect(i18n.t('driver.startEmergency')).toContain('അടിയന്തര');
    expect(i18n.t('driver.signalStatus')).toContain('സിഗ്നൽ നില');

    // Marathi
    await changeLanguage('mr');
    expect(i18n.t('driver.startEmergency')).toBe('आपत्कालीन प्रवास सुरू करा');
    expect(i18n.t('driver.signalStatus')).toBe('सिग्नल स्थिती');
  });

  it('ensures every supported language has translations for all core sections', () => {
    const requiredSections = ['common', 'nav', 'landing', 'driver', 'tmc', 'admin', 'auth'];

    SUPPORTED_LANGUAGES.forEach((lang) => {
      const bundle = i18n.getResourceBundle(lang.code, 'translation');
      expect(bundle, `Translation bundle for ${lang.code} should exist`).toBeDefined();
      requiredSections.forEach((section) => {
        expect(bundle[section], `Section ${section} in language ${lang.code} should exist`).toBeDefined();
        expect(Object.keys(bundle[section]).length).toBeGreaterThan(5);
      });
    });
  });
});

