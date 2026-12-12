export const DEFAULT_TEMPLATE_ID = "classic";

export const CV_TEMPLATES = [
  { id: DEFAULT_TEMPLATE_ID, name: "Classic", description: "Traditional, single-column résumé with full-width section headings." },
  { id: "executive", name: "Executive", description: "Serif masthead, prominent summary, and job titles first." },
  { id: "modern", name: "Modern", description: "Split contact header and a date rail beside your work history." },
  { id: "minimal", name: "Minimal", description: "Quiet section labels in the margin and a generous reading column." },
  { id: "editorial", name: "Editorial", description: "Magazine-style masthead, a full-width introduction, and two columns." },
  { id: "technical", name: "Technical", description: "Skills and projects up front, with work history below." },
  { id: "professional", name: "Professional", description: "A dedicated sidebar for skills and education beside your experience." },
  { id: "meridian", name: "Meridian", description: "A blue masthead, crisp sans-serif type, and dates aligned to the right." },
  { id: "studio", name: "Studio", description: "Warm terracotta accents with skills and education in a right sidebar." },
  { id: "monograph", name: "Monograph", description: "A large serif name, fine black rules, and a single reading column." },
];

export const isTemplateId = (value) => CV_TEMPLATES.some(({ id }) => id === value);
export const isCustomLayoutId = (value) => typeof value === "string" && /^custom-[0-9a-f]{32}$/.test(value);
export const isLayoutId = (value) => isTemplateId(value) || isCustomLayoutId(value);
