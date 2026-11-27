import { getLang } from './i18n';

/** Speak a nail number in the UI language, cutting off anything still talking. */
export function speak(text: string) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const lang = getLang() === 'tr' ? 'tr-TR' : 'en-US';
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.voice = synth.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang.slice(0, 2))) ?? null;
  u.rate = 1.05;
  synth.speak(u);
}

export const canSpeak = () => 'speechSynthesis' in window;
