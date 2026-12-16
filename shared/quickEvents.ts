export interface QuickEventImpact {
  mental: number;
  physical: number;
  moral: number;
  financial: number;
}

export interface QuickEventPreset {
  id: string;
  type: "positive" | "negative";
  text: { ru: string; en: string };
  impact: QuickEventImpact;
}

export const QUICK_EVENT_PRESETS: readonly QuickEventPreset[] = [
  {
    id: "sleep",
    type: "positive",
    text: { ru: "Лёг вовремя", en: "Slept on time" },
    impact: { mental: 4, physical: 8, moral: 0, financial: 0 },
  },
  {
    id: "training",
    type: "positive",
    text: { ru: "Тренировка", en: "Training" },
    impact: { mental: 3, physical: 10, moral: 0, financial: 0 },
  },
  {
    id: "deep-work",
    type: "positive",
    text: { ru: "Глубокая работа", en: "Deep work" },
    impact: { mental: 8, physical: 0, moral: 0, financial: 4 },
  },
  {
    id: "study",
    type: "positive",
    text: { ru: "Учёба", en: "Study" },
    impact: { mental: 8, physical: 0, moral: 0, financial: 0 },
  },
  {
    id: "people",
    type: "positive",
    text: { ru: "Время с близкими", en: "Time with people" },
    impact: { mental: 2, physical: 0, moral: 8, financial: 0 },
  },
  {
    id: "procrastination",
    type: "negative",
    text: { ru: "Прокрастинация", en: "Procrastination" },
    impact: { mental: -6, physical: 0, moral: 0, financial: 0 },
  },
  {
    id: "late-night",
    type: "negative",
    text: { ru: "Поздний сон", en: "Stayed up late" },
    impact: { mental: -4, physical: -6, moral: 0, financial: 0 },
  },
  {
    id: "overspend",
    type: "negative",
    text: { ru: "Лишние траты", en: "Extra spending" },
    impact: { mental: 0, physical: 0, moral: 0, financial: -8 },
  },
];
