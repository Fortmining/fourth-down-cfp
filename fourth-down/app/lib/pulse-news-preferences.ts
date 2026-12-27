export const pulseNewsDefaults = {
  teamNews: true,
  playerAvailability: true,
  rosterRecruiting: false,
  transferPortal: false,
  nationalNews: true,
};

export type PulseNewsPreferences = typeof pulseNewsDefaults;
const categories = {
  newsTeam: 'teamNews',
  newsAvailability: 'playerAvailability',
  newsRecruiting: 'rosterRecruiting',
  newsTransfer: 'transferPortal',
  newsNational: 'nationalNews',
} as const;
export type PulseNewsType = keyof typeof categories;
export const pulseNewsTypes = Object.keys(categories) as PulseNewsType[];

export function isPulseNewsType(type: string): type is PulseNewsType {
  return Object.hasOwn(categories, type);
}

export function pulseNewsEnabled(type: PulseNewsType, choices?: Partial<PulseNewsPreferences>) {
  const key = categories[type];
  return choices?.[key] ?? pulseNewsDefaults[key];
}

export function normalizePulseNews(input?: Partial<PulseNewsPreferences>): PulseNewsPreferences {
  const choices = {...pulseNewsDefaults};
  for (const key of Object.values(categories)) {
    const value = input?.[key];
    if (typeof value === 'boolean') choices[key] = value;
  }
  return choices;
}

export const pulseNewsLabels: Record<PulseNewsType, string> = {
  newsTeam: 'Followed-team breaking news',
  newsAvailability: 'Injuries and player availability',
  newsRecruiting: 'Recruiting and existing portal headlines',
  newsTransfer: 'Transfer portal tracker',
  newsNational: 'National breaking news',
};
export const pulseNewsSetting = (type: PulseNewsType) => categories[type];
