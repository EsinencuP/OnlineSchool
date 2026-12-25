import type { Tone } from './ui';

const subjects: Record<string, [slug: string, tone: Tone]> = {
  Математика: ['math', 'yellow'],
  'Русский язык и литература': ['russian-literature', 'coral'],
  'Румынский язык и литература': ['romanian-literature', 'teal'],
  'Английский язык': ['english', 'coral'],
  История: ['history', 'violet'],
  Химия: ['chemistry', 'violet'],
  Физика: ['physics', 'blue'],
  География: ['geography', 'blue'],
  Информатика: ['it', 'teal'],
  Биология: ['biology', 'teal'],
  'C++ for Beginners': ['cpp', 'blue'],
  'Python for Beginners': ['python', 'yellow'],
  'GameDev: Unity + AI': ['gamedev-unity', 'violet'],
  'AI Literacy & Prompt Engineering': ['ai-literacy', 'coral'],
  'AI App Development': ['ai-apps', 'blue'],
  'Data Science for Beginners': ['data-science', 'teal'],
};

/** Colour, mascot picture and sign of a subject; a subject without its own art gets the academy's. */
export const subjectArt = (name: string) => {
  const [slug, tone] = subjects[name] ?? [undefined, 'blue' as Tone];
  return {
    tone,
    icon: slug ? `/2k-academy-icon-${slug}.svg` : '/mascot.svg',
    symbol: slug ? `/2k-academy-symbol-${slug}.svg` : '/monogram.svg',
  };
};

export const SUBJECT_ICON: Record<string, string> = {};
export const SUBJECT_SYMBOL: Record<string, string> = {};
export const SUBJECT_TONE: Record<string, Tone> = {};

for (const [name, [slug, tone]] of Object.entries(subjects)) {
  SUBJECT_ICON[name] = `/2k-academy-icon-${slug}.svg`;
  SUBJECT_SYMBOL[name] = `/2k-academy-symbol-${slug}.svg`;
  SUBJECT_TONE[name] = tone;
}
