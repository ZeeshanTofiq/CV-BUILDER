import { DEFAULT_TEMPLATE_ID, isLayoutId } from "./cv-templates.js";

const SCHEMA_VERSION = 1;

export const uid = () => Math.random().toString(36).slice(2, 10);
// A leading -, * or + is a markdown list marker, not bullet text: drop it so a
// list pasted from a markdown document imports as bullets rather than literals.
export const linesToArr = (s) =>
  String(s || "").split("\n").map((l) => l.trim().replace(/^[-+]\s+|^\*\s+/, "")).filter(Boolean);

/* How the Technical Skills block is laid out. The two column forms keep the
   category in a fixed left gutter; the other two give the whole width back to
   the skill list, which is what you want when the categories are short and the
   lists are long. */
export const SKILL_STYLES = [
  ["columns", "Two columns", "Category in a fixed left gutter."],
  ["ruled", "Two columns, ruled", "Same, with a hairline under each row."],
  ["inline", "Inline label", "Category and skills on one flowing line. Narrowest."],
  ["bullets", "Bulleted list", "Matches the bullets used elsewhere on the page."],
];

export const EMPTY_DATA = {
  schemaVersion: SCHEMA_VERSION,
  settings: { templateId: DEFAULT_TEMPLATE_ID, headerAlign: "left", fontScale: 1, sectionGap: 1, skillsStyle: "columns", accentRule: true },
  personal: { name: "", title: "", email: "", phone: "", portfolio: "", location: "" },
  summary: { text: "", certification: "" },
  skills: [],
  aiDevelopment: [],
  experience: [],
  education: [],
  projects: [],
};

/* ------------------------------------------------------------------ */
/*  Schema: validation + normalisation                                 */
/* ------------------------------------------------------------------ */

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";

export function validateCV(raw) {
  const errors = [];
  const warnings = [];

  if (!isObj(raw)) {
    return { errors: ["The file must contain a JSON object at the top level."], warnings };
  }

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== SCHEMA_VERSION) {
    warnings.push(`schemaVersion is ${raw.schemaVersion}; this builder expects ${SCHEMA_VERSION}. Import will continue.`);
  }
  if (raw.settings?.templateId !== undefined && !isLayoutId(raw.settings.templateId)) {
    warnings.push("The file specifies an unavailable template. The current template will be kept.");
  }

  // personal
  if (!isObj(raw.personal)) {
    errors.push('"personal" is missing or is not an object.');
  } else {
    if (!isStr(raw.personal.name) || !raw.personal.name.trim()) errors.push('"personal.name" is required and must be a non-empty string.');
    ["title", "email", "phone", "portfolio", "location"].forEach((k) => {
      if (raw.personal[k] !== undefined && !isStr(raw.personal[k])) errors.push(`"personal.${k}" must be a string.`);
    });
    if (!raw.personal.email) warnings.push('"personal.email" is empty. The contact line will look incomplete.');
  }

  // summary
  if (raw.summary !== undefined) {
    if (!isObj(raw.summary)) errors.push('"summary" must be an object with "text" and "certification".');
    else {
      if (raw.summary.text !== undefined && !isStr(raw.summary.text)) errors.push('"summary.text" must be a string.');
      if (raw.summary.certification !== undefined && !isStr(raw.summary.certification)) errors.push('"summary.certification" must be a string.');
    }
  }

  const arrayRules = [
    { key: "skills", required: ["category"], strings: ["category", "items"] },
    { key: "aiDevelopment", required: ["heading"], strings: ["heading", "paragraph"] },
    { key: "experience", required: ["company"], strings: ["company", "role", "startDate", "endDate"], bullets: true },
    { key: "education", required: ["degree"], strings: ["degree", "institute", "duration"] },
    { key: "projects", required: ["name"], strings: ["name", "role", "description", "stack"], bullets: true },
  ];

  arrayRules.forEach(({ key, required, strings, bullets }) => {
    if (raw[key] === undefined) {
      warnings.push(`"${key}" is missing. That section will be empty.`);
      return;
    }
    if (!Array.isArray(raw[key])) {
      errors.push(`"${key}" must be an array.`);
      return;
    }
    raw[key].forEach((item, i) => {
      const at = `${key}[${i}]`;
      if (!isObj(item)) {
        errors.push(`${at} must be an object.`);
        return;
      }
      required.forEach((r) => {
        if (!isStr(item[r]) || !item[r].trim()) errors.push(`${at}.${r} is required and must be a non-empty string.`);
      });
      strings.forEach((s) => {
        if (item[s] !== undefined && !isStr(item[s])) errors.push(`${at}.${s} must be a string.`);
      });
      if (bullets && item.bullets !== undefined) {
        if (!Array.isArray(item.bullets) && !isStr(item.bullets)) {
          errors.push(`${at}.bullets must be an array of strings (a single string is also accepted).`);
        } else if (Array.isArray(item.bullets) && item.bullets.some((b) => !isStr(b))) {
          errors.push(`${at}.bullets must contain strings only.`);
        }
      }
    });
  });

  return { errors, warnings };
}

export function normalizeCV(raw) {
  const src = isObj(raw) ? raw : {};
  const p = isObj(src.personal) ? src.personal : {};
  const s = isObj(src.summary) ? src.summary : {};
  const set = isObj(src.settings) ? src.settings : {};
  const arr = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
  const str = (v) => (isStr(v) ? v : "");

  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      templateId: isLayoutId(set.templateId) ? set.templateId : DEFAULT_TEMPLATE_ID,
      headerAlign: set.headerAlign === "center" ? "center" : "left",
      fontScale: typeof set.fontScale === "number" && set.fontScale >= 0.85 && set.fontScale <= 1.15 ? set.fontScale : 1,
      sectionGap: typeof set.sectionGap === "number" && set.sectionGap >= 0.4 && set.sectionGap <= 2.5 ? set.sectionGap : 1,
      skillsStyle: SKILL_STYLES.some(([v]) => v === set.skillsStyle) ? set.skillsStyle : "columns",
      accentRule: set.accentRule !== false,
    },
    personal: {
      name: str(p.name), title: str(p.title), email: str(p.email),
      phone: str(p.phone), portfolio: str(p.portfolio), location: str(p.location),
    },
    summary: { text: str(s.text), certification: str(s.certification) },
    skills: arr(src.skills).map((x) => ({ id: str(x.id) || uid(), category: str(x.category), items: str(x.items) })),
    aiDevelopment: arr(src.aiDevelopment).map((x) => ({ id: str(x.id) || uid(), heading: str(x.heading), paragraph: str(x.paragraph) })),
    experience: arr(src.experience).map((x) => ({
      id: str(x.id) || uid(), company: str(x.company), role: str(x.role),
      startDate: str(x.startDate), endDate: str(x.endDate),
      bullets: Array.isArray(x.bullets) ? x.bullets.filter(isStr) : linesToArr(x.bullets || x.description),
    })),
    education: arr(src.education).map((x) => ({ id: str(x.id) || uid(), degree: str(x.degree), institute: str(x.institute), duration: str(x.duration) })),
    projects: arr(src.projects).map((x) => ({
      id: str(x.id) || uid(), name: str(x.name), role: str(x.role), description: str(x.description),
      bullets: Array.isArray(x.bullets) ? x.bullets.filter(isStr) : linesToArr(x.bullets),
      stack: str(x.stack),
    })),
  };
}
