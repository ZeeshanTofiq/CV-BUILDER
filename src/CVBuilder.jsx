import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Plus, Trash2, ChevronUp, ChevronDown, ChevronRight, Download, Upload,
  Save, Copy, Pencil, AlertTriangle, Info, Printer, FileJson, FileText,
  RotateCcw, Check, Layers, Eye, Minus, Folder, FolderPlus, LogOut, LoaderCircle, PanelLeftClose, PanelLeftOpen,
  ArrowLeft, FolderOpen, MoreVertical, Search, LayoutGrid, LayoutTemplate, List, ListTree, Users,
} from "lucide-react";
import { Area, Btn, Field, inputCls, Modal, Select, Text } from "./ui.jsx";
import { useLibraryFolder, useLibrarySearch, useWorkspace, useWorkspaceActions } from "./queries.js";
import { CV_TEMPLATES, DEFAULT_TEMPLATE_ID, isTemplateId } from "../shared/cv-templates.js";
import "./cv-templates.css";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const SCHEMA_VERSION = 1;

const C = {
  workspace: "#E7E5E0",
  ink: "#1C1917",
  accent: "#0F4C4C",
  accentSoft: "#E6EFEF",
  muted: "#78716C",
  line: "#DAD7D1",
  danger: "#B91C1C",
};

const uid = () => Math.random().toString(36).slice(2, 10);
// A leading -, * or + is a markdown list marker, not bullet text: drop it so a
// list pasted from a markdown document imports as bullets rather than literals.
const linesToArr = (s) =>
  String(s || "").split("\n").map((l) => l.trim().replace(/^[-+]\s+|^\*\s+/, "")).filter(Boolean);
const arrToLines = (a) => (Array.isArray(a) ? a.join("\n") : String(a || ""));

/* ------------------------------------------------------------------ */
/*  Inline markdown                                                    */
/* ------------------------------------------------------------------ */

/* Every string in the schema is inline markdown, and the same nodes render to
   the screen preview and to the printed PDF. Inline only, deliberately:
   sections, bullets and skill rows are already structure in the schema, so the
   text itself only needs emphasis, code, strikethrough and links. Parsed into
   React nodes rather than HTML, so an imported file cannot inject markup. */

const MD_SRC = [
  String.raw`\\([\\*_~\x60\[\]()])`,            // \* escape
  String.raw`(\*\*|__)(?=\S)([\s\S]*?\S)\2`,    // **bold**
  String.raw`(\*|_)(?=\S)([\s\S]*?\S)\4`,       // *italic*
  String.raw`~~(?=\S)([\s\S]*?\S)~~`,           // ~~strike~~
  String.raw`\x60([^\x60]+)\x60`,               // `code`
  String.raw`\[([^\]]*)\]\(\s*([^\s)]+)\s*\)`,  // [label](url)
].join("|");

// Anything that is not a known safe scheme is forced onto https, so a hand
// written or imported file cannot smuggle in a javascript: href.
const MD_SAFE_HREF = /^(https?:|mailto:|tel:|#|\/)/i;
const mdHref = (url) => (MD_SAFE_HREF.test(url) ? url : `https://${url.replace(/^\w+:/, "")}`);

function mdNodes(text, kp) {
  const src = String(text ?? "");
  if (!src) return [];
  const re = new RegExp(MD_SRC, "g"); // fresh per call: mdNodes recurses into itself
  const out = [];
  let pos = 0, n = 0, m;
  while ((m = re.exec(src)) !== null) {
    // `_` only opens emphasis at a word boundary, so snake_case and API_KEY survive
    if ((m[2] === "__" || m[4] === "_") &&
        (/\w/.test(src[m.index - 1] || "") || /\w/.test(src[m.index + m[0].length] || ""))) continue;
    if (m.index > pos) out.push(src.slice(pos, m.index));
    const k = `${kp}${n++}`;
    if (m[1] !== undefined) out.push(m[1]);
    else if (m[2]) out.push(<strong key={k}>{mdNodes(m[3], `${k}.`)}</strong>);
    else if (m[4]) out.push(<em key={k}>{mdNodes(m[5], `${k}.`)}</em>);
    else if (m[6] !== undefined) out.push(<s key={k}>{mdNodes(m[6], `${k}.`)}</s>);
    else if (m[7] !== undefined) out.push(<code key={k} className="cv-code">{m[7]}</code>);
    else out.push(<a key={k} href={mdHref(m[9])}>{mdNodes(m[8], `${k}.`)}</a>);
    pos = m.index + m[0].length;
  }
  if (pos < src.length) out.push(src.slice(pos));
  return out;
}

/* One field. Newlines inside it become hard breaks. */
const Md = ({ text }) =>
  String(text ?? "").split("\n").map((line, i) => (
    <React.Fragment key={i}>{i > 0 && <br />}{mdNodes(line, `${i}.`)}</React.Fragment>
  ));

/* A long field. A blank line starts a new paragraph; the last one can drop its
   trailing margin so a section does not end on dead space. */
function MdParagraphs({ text, className, lastStyle }) {
  const paras = String(text || "").split(/\n{2,}/).filter((x) => x.trim());
  return paras.map((para, i) => (
    <p key={i} className={className} style={i === paras.length - 1 ? lastStyle : undefined}>
      <Md text={para} />
    </p>
  ));
}

/* Markers removed, for the left panel labels that are plain text. `_` is left
   alone there: a snake_case name in a title is likelier than _emphasis_. */
const mdPlain = (s) =>
  String(s || "")
    .replace(/\[([^\]]*)\]\(\s*[^\s)]+\s*\)/g, "$1")
    .replace(/(\*\*|~~|\*|`)/g, "")
    .replace(/\\([\\*_~`[\]()])/g, "$1");

const MD_HINT = "Markdown: **bold**, *italic*, `code`, [text](url).";

/* How the Technical Skills block is laid out. The two column forms keep the
   category in a fixed left gutter; the other two give the whole width back to
   the skill list, which is what you want when the categories are short and the
   lists are long. */
const SKILL_STYLES = [
  ["columns", "Two columns", "Category in a fixed left gutter."],
  ["ruled", "Two columns, ruled", "Same, with a hairline under each row."],
  ["inline", "Inline label", "Category and skills on one flowing line. Narrowest."],
  ["bullets", "Bulleted list", "Matches the bullets used elsewhere on the page."],
];

/* ------------------------------------------------------------------ */
/*  Default data (mirrors the reference CV)                            */
/* ------------------------------------------------------------------ */

const DEFAULT_DATA = {
  "schemaVersion": 1,
  "settings": {
    "templateId": DEFAULT_TEMPLATE_ID,
    "headerAlign": "left",
    "fontScale": 1,
    "sectionGap": 1,
    "skillsStyle": "columns",
    "accentRule": true
  },
  "personal": {
    "name": "Zeeshan Tofiq",
    "title": "Full Stack Developer | Node.js, React.js, TypeScript, MySQL",
    "email": "zeeshan@zeeshantofiq.com",
    "phone": "+923094377184",
    "portfolio": "https://zeeshantofiq.com",
    "location": ""
  },
  "summary": {
    "text": "Full Stack Developer with 5+ years of experience designing, building and deploying scalable web applications in JavaScript, TypeScript and Node.js, with hands on database work across MySQL, PostgreSQL and MongoDB. Comfortable owning features across the full stack, from REST API design through to the UI layer, with production experience on AWS, Docker and GitHub Actions based CI/CD. Uses AI assisted development tools daily to speed up delivery without cutting corners on code quality, testing or security. Primary frontend framework is React.js and Next.js rather than Vue.js, but the JavaScript and TypeScript foundation carries across frameworks quickly.",
    "certification": "Anthropic Academy certified: Claude 101, Claude Code in Action, AI Fluency, Introduction to MCP, Advance MCP."
  },
  "skills": [
    { "id": "sk01", "category": "Languages", "items": "JavaScript, TypeScript" },
    { "id": "sk02", "category": "Frontend", "items": "React.js, Next.js, React Server Components, Tailwind CSS, Material UI, Ant Design, Sass/Less, Storybook, Redux, Context API" },
    { "id": "sk03", "category": "Backend", "items": "Node.js, Express.js, NestJS" },
    { "id": "sk04", "category": "APIs and Integration", "items": "RESTful APIs, GraphQL, third-party integrations (HubSpot, Stripe)" },
    { "id": "sk05", "category": "Databases", "items": "PostgreSQL, MySQL, MongoDB" },
    { "id": "sk06", "category": "Security and Code Quality", "items": "Code review for consistency, performance and security, automated security scanning" },
    { "id": "sk07", "category": "Automation", "items": "n8n, Zapier" },
    { "id": "sk08", "category": "Cloud & Infra", "items": "AWS (EC2, S3, Lambda, API Gateway, CloudFormation), Cloudflare Pages, Cloudflare R2, Docker, CI/CD (GitHub Actions)" },
    { "id": "sk09", "category": "Testing", "items": "Jest, React Testing Library, Playwright, Cypress, Vitest" },
    { "id": "sk10", "category": "AI & Tools", "items": "Claude Code, MCP Server Integrations, GitHub Copilot, Cursor AI, OpenAI API integration, Git (Version control)" }
  ],
  "aiDevelopment": [
    {
      "id": "ai01",
      "heading": "AI-Driven Code Review and Security Scanning",
      "paragraph": "Built automated pull request review pipelines using Claude via GitHub Actions, enforcing consistent code quality, performance, and security checks across the codebase on every PR before merge."
    },
    {
      "id": "ai02",
      "heading": "Claude Code and MCP Server Integrations",
      "paragraph": "Use Claude Code as an agentic coding assistant with MCP server integrations, custom subagents, slash commands, and hooks to accelerate full stack development and automate recurring engineering workflows."
    },
    {
      "id": "ai03",
      "heading": "GitHub Copilot and Cursor AI",
      "paragraph": "Integrated into daily development workflows for AI assisted code completion, refactoring, and boilerplate generation, reducing repetitive coding tasks and improving delivery speed."
    }
  ],
  "experience": [
    {
      "id": "ex01",
      "company": "Technosoft Solutions",
      "role": "Full Stack Developer",
      "startDate": "Feb 2023",
      "endDate": "Present",
      "bullets": [
        "Design, develop, and deploy production grade healthcare platforms using React.js, Next.js, Node.js, NestJS, TypeScript, MongoDB, PostgreSQL, and AWS, owning features from architecture through production deployment.",
        "Implement and maintain RESTful and GraphQL API integrations connecting frontend applications to backend services and third party systems.",
        "Deploy and manage applications on AWS (EC2, S3, Lambda, API Gateway), maintaining reliable uptime across healthcare SaaS clients.",
        "Build and maintain CI/CD pipelines using Docker and GitHub Actions, ensuring reliable, on schedule deployments.",
        "Conduct code reviews across the team's React.js, Next.js, and Node.js codebase, evaluating changes for consistency, performance, and security before merge.",
        "Troubleshoot, debug, and resolve issues across existing applications and infrastructure, working directly with clients to clarify requirements and confirm fixes."
      ]
    },
    {
      "id": "ex02",
      "company": "CBSOL",
      "role": "Full Stack Developer",
      "startDate": "Jun 2021",
      "endDate": "Jan 2023",
      "bullets": [
        "Developed and maintained production web applications using React.js, Node.js, Express.js, and MongoDB across multiple client projects.",
        "Troubleshot, debugged, and resolved issues in existing applications, improving performance and cross browser compatibility.",
        "Collaborated with senior engineers to implement new features and ship reliable, on time bug fixes and releases."
      ]
    }
  ],
  "education": [
    {
      "id": "ed01",
      "degree": "Bachelor of Science in Computer Science (BSCS)",
      "institute": "University of Engineering and Technology Lahore (UET)",
      "duration": "2017 - 2021"
    }
  ],
  "projects": [
    {
      "id": "pr01",
      "name": "Mejo (mymejo.com)",
      "role": "Full Stack Developer",
      "description": "Digital health companion for patients and families",
      "bullets": [
        "Built the Visual Narrative feature enabling patients to upload, compress, and trim images and videos using ffmpeg, with cross-platform encoding ensuring compatibility across mobile devices, desktop, and multiple operating systems.",
        "Implemented React-based video rendering to deliver smooth, performant visual playback within a production healthcare environment."
      ],
      "stack": "React.js, Node.js, PostgreSQL, ffmpeg, AWS"
    },
    {
      "id": "pr02",
      "name": "Pabau",
      "role": "Frontend Developer",
      "description": "Clinic management software for client lifecycle automation",
      "bullets": [
        "Built a reusable Storybook component library using Next.js, TypeScript, and Ant Design, focused on responsive, accessible UI components.",
        "Consumed and integrated GraphQL APIs to power dynamic, data-driven UI components across the platform.",
        "Managed complex UI state with Redux across data-driven workflows within a large-scale Next.js monorepo.",
        "Operated within a large-scale Bitbucket monorepo under a 10+ step CI/CD pipeline in an agile team environment."
      ],
      "stack": ""
    },
    {
      "id": "pr03",
      "name": "Interview Away AI",
      "role": "Full Stack Developer",
      "description": "AI-driven hiring automation platform",
      "bullets": [
        "Built a full-stack CV parsing, candidate matching, and AI-interview platform using React.js, Node.js, MySQL, and n8n workflow automation.",
        "Integrated Whisper speech-to-text, OpenTTS, and OpenAI APIs to build automated AI interview pipelines including real-time audio transcription and AI-driven screening flows."
      ],
      "stack": ""
    },
    {
      "id": "pr04",
      "name": "TrainGRC",
      "role": "Full Stack Developer",
      "description": "Web platform for cloud auditors and GRC professionals",
      "bullets": [
        "Developed full-stack features using React.js, Node.js-compatible AWS services (Amplify, Lambda, API Gateway, CloudFormation, S3), and HubSpot integrations.",
        "Implemented CI/CD pipelines for automated build and deployment workflows."
      ],
      "stack": ""
    }
  ]
};

const EMPTY_DATA = {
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

function validateCV(raw) {
  const errors = [];
  const warnings = [];

  if (!isObj(raw)) {
    return { errors: ["The file must contain a JSON object at the top level."], warnings };
  }

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== SCHEMA_VERSION) {
    warnings.push(`schemaVersion is ${raw.schemaVersion}; this builder expects ${SCHEMA_VERSION}. Import will continue.`);
  }
  if (raw.settings?.templateId !== undefined && !isTemplateId(raw.settings.templateId)) {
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

function normalizeCV(raw) {
  const src = isObj(raw) ? raw : {};
  const p = isObj(src.personal) ? src.personal : {};
  const s = isObj(src.summary) ? src.summary : {};
  const set = isObj(src.settings) ? src.settings : {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => (isStr(v) ? v : "");

  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      templateId: isTemplateId(set.templateId) ? set.templateId : DEFAULT_TEMPLATE_ID,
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

/* ------------------------------------------------------------------ */
/*  Download helpers                                                   */
/* ------------------------------------------------------------------ */

function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const slug = (s) => (s || "cv").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* ------------------------------------------------------------------ */
/*  Document stylesheet (screen preview + print)                       */
/* ------------------------------------------------------------------ */

const DocStyles = () => (
  <style>{`
    .cv-page {
      width: 210mm;
      color-scheme: light;
      background: #fff;
      padding: 13mm 15mm;
      box-sizing: border-box;
      position: relative;
      box-shadow: 0 1px 2px rgba(28,25,23,.08), 0 12px 34px rgba(28,25,23,.14);
    }
    .cv-root {
      font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
      color: #000;
      font-size: calc(10.5pt * var(--fs, 1));
      line-height: 1.34;
      -webkit-font-smoothing: antialiased;
    }
    .cv-name {
      font-size: calc(19pt * var(--fs, 1));
      font-weight: 700;
      letter-spacing: .02em;
      text-transform: uppercase;
      margin: 0 0 2pt;
      line-height: 1.15;
    }
    .cv-title { font-size: calc(10.5pt * var(--fs, 1)); margin-bottom: 2pt; }
    .cv-contact { font-size: calc(10pt * var(--fs, 1)); }
    .cv-contact a { color: #1155cc; text-decoration: underline; }
    .cv-sec { margin-top: calc(11pt * var(--fs, 1) * var(--gap, 1)); }
    .cv-sec-title {
      font-size: calc(12.5pt * var(--fs, 1));
      font-weight: 700;
      margin: 0 0 1pt;
      break-after: avoid; page-break-after: avoid;
    }
    .cv-rule { border-bottom: 1.1px solid #000; margin-bottom: calc(5pt * var(--fs, 1)); }
    .cv-para { margin: 0 0 calc(5pt * var(--fs, 1)); text-align: left; }
    .cv-skills { width: 100%; border-collapse: collapse; }
    .cv-skills td { vertical-align: top; padding: 0 0 calc(3pt * var(--fs, 1)); break-inside: avoid; page-break-inside: avoid; }
    .cv-skills td.k { width: 27%; font-weight: 700; padding-right: 8pt; }
    .cv-skills.cv-skills--ruled td { padding: calc(2.5pt * var(--fs, 1)) 0; border-bottom: .5px solid #D9D9D9; }
    .cv-skills.cv-skills--ruled td.k { padding-right: 8pt; }
    .cv-skills.cv-skills--ruled tr:first-child td { padding-top: 0; }
    .cv-skills.cv-skills--ruled tr:last-child td { padding-bottom: 0; border-bottom: 0; }
    .cv-skill-line { margin-bottom: calc(3pt * var(--fs, 1)); break-inside: avoid; page-break-inside: avoid; }
    .cv-skill-line:last-child { margin-bottom: 0; }
    /* Tailwind's preflight sets list-style: none on every ul, which silently
       strips the markers from all of these. Put them back explicitly. */
    .cv-list { list-style: disc outside; margin: 0; padding-left: calc(15pt * var(--fs, 1)); }
    .cv-list li { margin-bottom: calc(3pt * var(--fs, 1)); }
    .cv-block { break-inside: avoid; page-break-inside: avoid; margin-bottom: calc(7pt * var(--fs, 1)); }
    .cv-block:last-child { margin-bottom: 0; }
    .cv-entry-head { font-weight: 700; margin-bottom: calc(2pt * var(--fs, 1)); }
    .cv-entry-sub { margin-bottom: calc(2pt * var(--fs, 1)); }
    .cv-ai-head { font-weight: 700; }
    /* Role, dates and one-line descriptions: grey and italic so the company or
       project name stays the thing the eye lands on when scanning. Normal weight
       so it also reads as secondary inside a bold heading. Colour rather than a
       background, so it prints with background graphics off. */
    .cv-meta { font-weight: 400; font-style: italic; color: #595959; }
    .cv-empty { color: #9b9691; font-style: italic; }

    .cv-root strong { font-weight: 700; }
    .cv-root em { font-style: italic; }
    .cv-root s { text-decoration: line-through; }
    .cv-root a { color: #1155cc; text-decoration: underline; }
    .cv-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: .92em;
      background: #F1F0ED;
      border-radius: 2px;
      padding: 0 .25em;
    }

    /* The print frame. On screen it is an inert full width wrapper and .cv-page
       padding provides the margins. In print it is what makes per page margins
       possible at all: see the @page rule below. */
    .print-frame { width: 100%; border-collapse: collapse; }
    .print-frame > thead > tr > td,
    .print-frame > tbody > tr > td,
    .print-frame > tfoot > tr > td { padding: 0; border: 0; vertical-align: top; }
    .print-gutter { height: 0; }

    .page-guide {
      position: absolute; left: 0; right: 0; height: 0;
      border-top: 1px dashed rgba(15,76,76,.45);
      pointer-events: none;
    }
    .page-guide span {
      position: absolute; right: 4px; top: 3px;
      font: 500 9px/1 ui-sans-serif, system-ui, sans-serif;
      color: rgba(15,76,76,.7); letter-spacing: .04em; text-transform: uppercase;
    }

    /* Zero, deliberately. Chrome draws the print dialog's header and footer (the
       date, the page title, the URL, the page number) inside the @page margin
       box, and there is no CSS switch to turn them off. Leaving no margin box
       leaves nowhere to draw them, so they disappear without the reader having
       to remember a checkbox.

       The page margins then have to come from the content instead. Horizontal
       padding on .cv-page repeats on every page fragment for free. Vertical
       padding does not: it applies once at the start and once at the end of the
       whole flow, so page two would begin flush against the paper edge. The
       thead and tfoot of .print-frame are what fix that, because a table header
       and footer group repeat on every page a table spans. */
    @page { size: A4; margin: 0; }

    @media print {
      html, body { background: #fff !important; }
      .no-print { display: none !important; }
      .app-shell, .app-body, .preview-scroll {
        display: block !important; height: auto !important; max-height: none !important;
        overflow: visible !important; background: #fff !important; padding: 0 !important;
        margin: 0 !important; border: 0 !important;
      }
      .cv-scale, .print-fit {
        transform: none !important; width: auto !important; height: auto !important; margin: 0 !important;
      }
      .cv-stage { display: block !important; padding: 0 !important; }
      .cv-page {
        width: auto !important; min-height: 0 !important; padding: 0 15mm !important;
        margin: 0 !important; box-shadow: none !important; border: 0 !important;
      }
      /* Repeated by the browser at the top and bottom of every printed page,
         standing in for the @page margin that is now zero. */
      .print-gutter { height: 13mm; }
      .page-guide { display: none !important; }
      .cv-root { font-size: calc(10.5pt * var(--fs, 1)); }
      /* Background graphics are off by default in the print dialog, so shade
         nothing: the monospace face alone carries code onto the page. */
      .cv-code { background: transparent !important; padding: 0 !important; }
      a { text-decoration: none; color: #1155cc; }
    }
  `}</style>
);

/* ------------------------------------------------------------------ */
/*  CV document                                                        */
/* ------------------------------------------------------------------ */

const Section = ({ title, kind, children }) => (
  <section className={`cv-sec cv-sec-${kind}`}>
    <div className="cv-section-heading">
      <h2 className="cv-sec-title">{title}</h2>
      <div className="cv-rule" />
    </div>
    <div className="cv-section-content">{children}</div>
  </section>
);

function SkillsBlock({ rows, style, grouped }) {
  const label = (s) => (
    <>
      <strong><Md text={s.category} /></strong>
      {s.items && <>: <Md text={s.items} /></>}
    </>
  );

  if (style === "bullets") {
    return <ul className="cv-list">{rows.map((s) => <li key={s.id}>{label(s)}</li>)}</ul>;
  }
  if (style === "inline") {
    return rows.map((s) => <div key={s.id} className="cv-skill-line">{label(s)}</div>);
  }
  if (style === "columns" && grouped) {
    return (
      <dl className="cv-skill-groups">
        {rows.map((s) => (
          <div key={s.id} className="cv-skill-line">
            <dt><strong><Md text={s.category} /></strong></dt>
            {s.items && <dd><Md text={s.items} /></dd>}
          </div>
        ))}
      </dl>
    );
  }
  return (
    <table className={`cv-skills${style === "ruled" ? " cv-skills--ruled" : ""}`}>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            <td className="k"><Md text={s.category} /></td>
            <td><Md text={s.items} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const DOCUMENT_LAYOUTS = {
  classic: { main: ["summary", "skills", "ai", "experience", "education", "projects"] },
  executive: { intro: ["summary"], main: ["experience", "education", "skills", "projects", "ai"], roleFirst: true },
  modern: { main: ["summary", "experience", "projects", "skills", "education", "ai"], splitContact: true },
  minimal: { main: ["summary", "experience", "education", "skills", "projects", "ai"] },
  editorial: { intro: ["summary"], main: ["projects", "experience", "ai", "skills", "education"], columns: true },
  technical: { intro: ["summary", "skills"], main: ["projects", "ai", "experience", "education"], groupSkills: true },
  professional: { main: ["summary", "experience", "projects", "ai"], sidebar: ["skills", "education"], splitContact: true },
};

function CVDocument({ data, flowSidebarInPrint = false }) {
  const { personal: p, summary, settings } = data;
  const align = settings.headerAlign;
  const contactBits = [p.email, p.phone, p.location].filter(Boolean);

  const templateId = settings.templateId;
  const layout = DOCUMENT_LAYOUTS[templateId] ?? DOCUMENT_LAYOUTS.classic;
  const sections = {
    summary: (summary.text || summary.certification) && (
      <Section key="summary" kind="summary" title="Professional Summary">
        {summary.text && <MdParagraphs text={summary.text} className="cv-para" />}
        {summary.certification && (
          <MdParagraphs text={summary.certification} className="cv-para" lastStyle={{ marginBottom: 0 }} />
        )}
      </Section>
    ),

    skills: data.skills.length > 0 && (
      <Section key="skills" kind="skills" title="Technical Skills">
        <SkillsBlock rows={data.skills} style={settings.skillsStyle} grouped={layout.groupSkills} />
      </Section>
    ),

    ai: data.aiDevelopment.length > 0 && (
      <Section key="ai" kind="ai" title="AI-Augmented Development">
        <ul className="cv-list">
          {data.aiDevelopment.map((a) => (
            <li key={a.id} className="cv-block">
              <span className="cv-ai-head"><Md text={a.heading} /></span>
              {a.paragraph && <div><Md text={a.paragraph} /></div>}
            </li>
          ))}
        </ul>
      </Section>
    ),

    experience: data.experience.length > 0 && (
      <Section key="experience" kind="experience" title="Professional Experience">
        {data.experience.map((e) => {
          const dates = [e.startDate, e.endDate].filter(Boolean).join(" \u2013 ");
          const [primary, secondary] = layout.roleFirst && e.role
            ? [e.role, e.company]
            : [e.company, e.role];
          return (
            <div key={e.id} className="cv-block cv-experience-entry">
              <div className="cv-entry-head">
                <span className="cv-entry-identity">
                  <Md text={primary} />
                  {secondary && (
                    <span className="cv-meta cv-entry-secondary">
                      <span className="cv-entry-separator">{" \u2014 "}</span><Md text={secondary} />
                    </span>
                  )}
                </span>
                {dates && (
                  <span className="cv-meta cv-entry-date">
                    <span className="cv-date-separator">{" | "}</span><Md text={dates} />
                  </span>
                )}
              </div>
              {e.bullets.length > 0 && (
                <ul className="cv-list">
                  {e.bullets.map((b, i) => <li key={i}><Md text={b} /></li>)}
                </ul>
              )}
            </div>
          );
        })}
      </Section>
    ),

    education: data.education.length > 0 && (
      <Section key="education" kind="education" title="Education">
        {data.education.map((ed) => (
          <div key={ed.id} className="cv-block">
            <div className="cv-entry-head"><Md text={ed.degree} /></div>
            {(ed.institute || ed.duration) && (
              <div><Md text={[ed.institute, ed.duration].filter(Boolean).join(": ")} /></div>
            )}
          </div>
        ))}
      </Section>
    ),

    projects: data.projects.length > 0 && (
      <Section key="projects" kind="projects" title="Key Projects">
        {data.projects.map((pr) => (
          <div key={pr.id} className="cv-block">
            <div className="cv-entry-sub">
              <strong><Md text={pr.name} /></strong>
              {pr.role && <span className="cv-meta">{" \u2014 "}<Md text={pr.role} /></span>}
              {pr.description && <span className="cv-meta">{" \u2014 "}<Md text={pr.description} /></span>}
            </div>
            {(pr.bullets.length > 0 || pr.stack) && (
              <ul className="cv-list">
                {pr.bullets.map((b, i) => <li key={i}><Md text={b} /></li>)}
                {pr.stack && <li>Stack: <Md text={pr.stack} /></li>}
              </ul>
            )}
          </div>
        ))}
      </Section>
    ),
  };
  const renderSections = (keys = []) => keys.map((key) => sections[key]).filter(Boolean);
  const main = renderSections(layout.main);
  const sidebar = renderSections(layout.sidebar);

  return (
    <div className={`cv-root cv-${templateId}${flowSidebarInPrint ? " cv-print-flow" : ""}`}
      style={{ "--fs": settings.fontScale, "--gap": settings.sectionGap }}
    >
      <header className="cv-header" style={{ textAlign: align }}>
        <div className="cv-identity">
          <h1 className="cv-name">{p.name ? <Md text={p.name} /> : <span className="cv-empty">Your name</span>}</h1>
          {p.title && <div className="cv-title"><Md text={p.title} /></div>}
        </div>
        {(contactBits.length > 0 || p.portfolio) && (
          <div className="cv-contact-group">
            {layout.splitContact
              ? contactBits.map((bit, index) => <div key={index} className="cv-contact"><Md text={bit} /></div>)
              : contactBits.length > 0 && <div className="cv-contact"><Md text={contactBits.join(" | ")} /></div>}
            {p.portfolio && <div className="cv-contact">Portfolio: <a href={p.portfolio}>{p.portfolio}</a></div>}
          </div>
        )}
      </header>

      {renderSections(layout.intro)}
      {sidebar.length > 0 && main.length > 0 ? (
        <div className="cv-sidebar-layout">
          <div className="cv-primary">{main}</div>
          <aside className="cv-sidebar" aria-label="Skills and education">{sidebar}</aside>
        </div>
      ) : (
        <div className={layout.columns ? "cv-columns" : undefined}>{main}{sidebar}</div>
      )}
    </div>
  );
}

const TEMPLATE_SAMPLE = normalizeCV({
  personal: {
    name: "Alex Morgan",
    title: "Product Operations Manager",
    email: "alex@example.com",
    phone: "+44 20 7946 0958",
    location: "London, UK",
  },
  summary: {
    text: "Operations manager with experience improving product delivery and building clear processes for cross-functional teams.",
  },
  skills: [
    { id: "planning", category: "Planning", items: "Roadmaps, launch readiness, stakeholder updates" },
    { id: "analysis", category: "Analysis", items: "Reporting, process mapping, research" },
  ],
  experience: [
    {
      id: "current",
      company: "Northline Studio",
      role: "Operations Manager",
      startDate: "2021",
      endDate: "Present",
      bullets: ["Coordinated launches across product, design, and support.", "Built a reporting process that reduced weekly status meetings."],
    },
    {
      id: "previous",
      company: "Commonfield",
      role: "Project Coordinator",
      startDate: "2018",
      endDate: "2021",
      bullets: ["Tracked delivery milestones and reviewed project risks."],
    },
  ],
  education: [
    { id: "degree", degree: "BA Business Management", institute: "University of Manchester", duration: "2018" },
  ],
  projects: [
    {
      id: "launch",
      name: "Launch Readiness Program",
      role: "Program Lead",
      description: "A shared launch process for product and support teams",
      bullets: ["Introduced readiness reviews and a single launch checklist across four teams."],
      stack: "Jira, Airtable, Looker",
    },
  ],
});

function TemplatePicker({ current, onApply, onClose }) {
  const [selected, setSelected] = useState(current);

  return (
    <Modal open title="CV templates" onClose={onClose} wide scrollBody={false}>
      <div className="min-h-0 overflow-y-auto p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {CV_TEMPLATES.map(({ id, name, description }) => (
            <div key={id} className="relative flex flex-col gap-2 rounded-lg border p-2"
              style={{ borderColor: selected === id ? C.accent : C.line, background: selected === id ? C.accentSoft : "#fff" }}
            >
              <div aria-hidden="true" inert className="relative mx-auto aspect-[210/297] w-[112px] overflow-hidden border border-stone-200 bg-white sm:w-[142px]">
                <div className="absolute top-0 left-0 w-[210mm] p-[13mm_15mm] origin-top-left scale-[0.139] sm:scale-[0.176]">
                  <CVDocument data={{ ...TEMPLATE_SAMPLE, settings: { ...TEMPLATE_SAMPLE.settings, templateId: id } }} />
                </div>
              </div>
              <div className="text-sm font-semibold text-stone-900">{name}</div>
              <p className="text-xs leading-snug text-stone-600">{description}</p>
              {id === current && (
                <span className="mt-auto flex items-center gap-1 text-xs font-semibold" style={{ color: C.accent }}>
                  <Check size={12} /> Current
                </span>
              )}
              <button type="button" aria-label={`${name}${id === current ? ", current template" : ""}. ${description}`}
                aria-pressed={selected === id} onClick={() => setSelected(id)}
                className="absolute inset-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ outlineColor: C.accent }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-4 py-3">
        <p className="mr-auto text-xs text-stone-600">Save your CV to keep the chosen template.</p>
        <Btn variant="outline" onClick={onClose}>Cancel</Btn>
        <Btn variant="primary" disabled={selected === current} onClick={() => onApply(selected)}>Use template</Btn>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Small UI primitives                                                */
/* ------------------------------------------------------------------ */

function Accordion({ title, count, open, onToggle, children }) {
  return (
    <div className="border-b border-stone-200">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-stone-50 focus:outline-none focus-visible:bg-stone-50"
        aria-expanded={open}
      >
        <ChevronRight size={15} className={`text-stone-400 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="text-sm font-semibold text-stone-800 flex-1">{title}</span>
        {count !== undefined && (
          <span className="text-[11px] font-medium text-stone-500 tabular-nums rounded-full bg-stone-100 px-2 py-0.5">{count}</span>
        )}
      </button>
      {open && <div className="px-4 pb-5">{children}</div>}
    </div>
  );
}

function ItemCard({ title, index, total, onUp, onDown, onDelete, children }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 mb-3">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-stone-200">
        <span className="text-xs font-semibold text-stone-700 flex-1 truncate">
          {title || <span className="text-stone-400 font-normal">Untitled</span>}
        </span>
        <Btn size="icon" onClick={onUp} disabled={index === 0} aria-label="Move up"><ChevronUp size={14} /></Btn>
        <Btn size="icon" onClick={onDown} disabled={index === total - 1} aria-label="Move down"><ChevronDown size={14} /></Btn>
        <Btn size="icon" onClick={onDelete} aria-label="Delete" className="hover:text-red-700 hover:bg-red-50"><Trash2 size={14} /></Btn>
      </div>
      <div className="p-3 bg-white rounded-b-lg">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  JSON guide content                                                 */
/* ------------------------------------------------------------------ */

const FIELD_GUIDE = [
  ["personal.name", "string, required", "Shown in uppercase at the top of the page."],
  ["personal.title", "string", "The headline under your name."],
  ["personal.email", "string", "First item on the contact line."],
  ["personal.phone", "string", "Second item on the contact line, separated by a pipe."],
  ["personal.portfolio", "string", "Rendered as a link on its own line."],
  ["personal.location", "string, optional", "Third item on the contact line, after the phone number."],
  ["summary.text", "string", "The Professional Summary paragraph."],
  ["summary.certification", "string", "Certification sentence printed under the summary."],
  ["skills[].category", "string, required", "Left column label, for example Frontend."],
  ["skills[].items", "string", "Right column value, a comma separated list."],
  ["aiDevelopment[].heading", "string, required", "Bold lead-in of the bullet."],
  ["aiDevelopment[].paragraph", "string", "Body text under the heading."],
  ["experience[].company", "string, required", "Company name."],
  ["experience[].role", "string", "Job title, in grey italics after the company."],
  ["experience[].startDate", "string", "Free text, for example Feb 2023. Grey italics."],
  ["experience[].endDate", "string", "Free text, for example Present. Grey italics."],
  ["experience[].bullets", "string[]", "One string per bullet point."],
  ["education[].degree", "string, required", "Degree or qualification."],
  ["education[].institute", "string", "Institution name."],
  ["education[].duration", "string", "For example 2017 - 2021."],
  ["projects[].name", "string, required", "Project name."],
  ["projects[].role", "string", "Your role on the project, in grey italics after the name."],
  ["projects[].description", "string", "Short line in grey italics on the same row as the name."],
  ["projects[].bullets", "string[]", "One string per bullet point."],
  ["projects[].stack", "string", "Optional. Printed as a final Stack bullet."],
  ["settings.templateId", CV_TEMPLATES.map(({ id }) => id).join(", "), "Visual template used for the CV."],
  ["settings.headerAlign", '"left" or "center"', "Alignment of the name and contact block."],
  ["settings.fontScale", "number 0.85 to 1.15", "Scales the whole document to fit more or less on a page."],
  ["settings.sectionGap", "number 0.4 to 2.5", "Multiplies the gap above every section heading. 1 is the default spacing."],
  ["settings.skillsStyle", '"columns", "ruled", "inline" or "bullets"', "Layout of the Technical Skills block."],
];

const MD_GUIDE = [
  ["**bold**", "Bold."],
  ["*italic*", "Italic. _italic_ works too, but not inside a word, so snake_case and API_KEY are left alone."],
  ["`code`", "Monospace, for API names, flags and commands."],
  ["~~strike~~", "Struck through."],
  ["[label](https://example.com)", "A link. Clickable in the preview, a real link in the PDF."],
  ["\\*literal\\*", "A backslash prints the marker instead of applying it."],
  ["- leading dash", "A -, * or + at the start of a bullet line is treated as the list marker and dropped."],
];

const MINI_EXAMPLE = `{
  "schemaVersion": 1,
  "settings": { "templateId": "classic", "headerAlign": "left", "fontScale": 1, "sectionGap": 1, "skillsStyle": "columns" },
  "personal": {
    "name": "Zeeshan Tofiq",
    "title": "Full Stack Developer | Node.js, React.js, TypeScript",
    "email": "zeeshan@zeeshantofiq.com",
    "phone": "+923094377184",
    "portfolio": "https://zeeshantofiq.com",
    "location": ""
  },
  "summary": {
    "text": "Full Stack Developer with 5+ years of experience...",
    "certification": "Anthropic Academy certified: Claude 101, AI Fluency."
  },
  "skills": [
    { "category": "Frontend", "items": "React.js, Next.js, Tailwind CSS" }
  ],
  "aiDevelopment": [
    { "heading": "AI-Driven Code Review", "paragraph": "Built automated PR review pipelines..." }
  ],
  "experience": [
    {
      "company": "Technosoft Solutions",
      "role": "Full Stack Developer",
      "startDate": "Feb 2023",
      "endDate": "Present",
      "bullets": ["Design, develop and deploy production grade platforms..."]
    }
  ],
  "education": [
    { "degree": "BSCS", "institute": "UET Lahore", "duration": "2017 - 2021" }
  ],
  "projects": [
    {
      "name": "Mejo",
      "role": "Full Stack Developer",
      "description": "Digital health companion",
      "bullets": ["Built the Visual Narrative feature..."],
      "stack": "React.js, Node.js, PostgreSQL"
    }
  ]
}`;

/* ------------------------------------------------------------------ */
/*  Template grouping                                                   */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Folder browser                                                     */
/* ------------------------------------------------------------------ */

/* Open, outside click, Escape and which way to open: shared by the tile menus
   and by the + in the header, so all of them behave identically.

   Everything hangs off the one wrapper ref. The trigger is simply the first
   button inside it, which keeps this working with <Btn> as the trigger without
   anyone having to forward a ref. */
function useMenu({ flipAt = 260 } = {}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return;

    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        wrapRef.current?.querySelector("button")?.focus();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || !menuRef.current?.contains(e.target)) return;
      const items = [...menuRef.current.querySelectorAll('button[role^="menuitem"]:not(:disabled)')];
      if (!items.length) return;
      e.preventDefault();
      const index = items.indexOf(document.activeElement);
      if (e.key === "Home") items[0].focus();
      else if (e.key === "End") items.at(-1).focus();
      else items[(index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    };

    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    menuRef.current?.querySelector('[role^="menuitem"]')?.focus();

    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const toggle = () => {
    /* A menu near the bottom of the window would open off the end of it, so
       measure once on the way open and flip. */
    const box = wrapRef.current?.getBoundingClientRect();
    if (box) setUp(window.innerHeight - box.bottom < flipAt);
    setOpen((o) => !o);
  };

  const close = useCallback(() => setOpen(false), []);
  return { open, close, up, wrapRef, menuRef, toggle };
}

/* Items are plain objects: { label, icon, onClick } plus any of `hint`,
   `danger`, `disabled`, `checked`, or `{ heading }` / `{ divider: true }` to
   break the list up. An item with `checked` announces as a radio, because a
   list of folders to move into is a choice rather than a row of commands. */
function MenuItems({ items, close }) {
  return items.map((item, i) => (item.divider ? (
    <div key={`divider-${i}`} className="my-1 h-px bg-stone-200" role="separator" />
  ) : item.heading ? (
    <p key={`heading-${i}`} className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
      {item.heading}
    </p>
  ) : (
    <button
      key={item.label}
      type="button"
      role={item.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={item.checked}
      disabled={item.disabled}
      onClick={() => { close(); item.onClick(); }}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs disabled:cursor-default disabled:opacity-45 ${
        item.danger ? "text-red-700 hover:bg-red-50" : "text-stone-700 hover:bg-stone-100"
      } focus:outline-none focus-visible:bg-stone-100`}
    >
      <span className="shrink-0 text-stone-400">{item.icon}</span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate">{item.label}</span>
        {item.hint && <span className="block truncate text-[10px] text-stone-400">{item.hint}</span>}
      </span>
      {item.checked && <Check size={12} className="shrink-0 text-stone-400" />}
    </button>
  )));
}

const MENU_PANEL = "z-30 min-w-[10rem] max-h-56 overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 text-left shadow-lg";

function LibraryItemMenu({ label, items }) {
  const { open, close, wrapRef, menuRef, toggle } = useMenu();
  const [position, setPosition] = useState(null);

  const toggleMenu = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const width = 176;
    const above = box.top - 12;
    const below = window.innerHeight - box.bottom - 12;
    const opensUp = below < 200 && above > below;
    setPosition({
      width,
      left: Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8)),
      maxHeight: Math.min(224, opensUp ? above : below),
      ...(opensUp ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }),
    });
    toggle();
  };

  useEffect(() => {
    if (!open) return;
    const dismissOnScroll = (event) => {
      if (!menuRef.current?.contains(event.target)) {
        if (menuRef.current?.contains(document.activeElement)) {
          wrapRef.current?.querySelector("button")?.focus({ preventScroll: true });
        }
        close();
      }
    };
    window.addEventListener("scroll", dismissOnScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", dismissOnScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close, menuRef, wrapRef]);

  return (
    <div ref={wrapRef} className="shrink-0">
      <Btn
        size="icon"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Options for ${label}`}
        title={`Options for ${label}`}
        className="h-8 w-8"
      >
        <MoreVertical size={16} />
      </Btn>

      {open && (
        <div ref={menuRef} role="menu" aria-label={label} style={position}
          className={`fixed !z-50 ${MENU_PANEL}`}>
          <MenuItems items={items} close={() => { close(); wrapRef.current?.querySelector("button")?.focus(); }} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Starting a new CV                                                  */
/* ------------------------------------------------------------------ */

/* The + in the header, for a mouse. */
function NewCVMenu({ items, busy, inLibrary = false }) {
  const { open, close, up, wrapRef, menuRef, toggle } = useMenu({ flipAt: 200 });

  return (
    <div ref={wrapRef} className={`relative shrink-0 ${inLibrary ? "" : "hidden sm:block"}`}>
      <Btn
        variant={inLibrary ? "primary" : "outline"}
        size={inLibrary ? "sm" : "icon"}
        className={inLibrary ? "h-9" : ""}
        onClick={toggle}
        loading={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="New CV"
        title="New CV"
      >
        <Plus size={14} /> {inLibrary && <>New CV <ChevronDown size={13} /></>}
      </Btn>

      {open && (
        <div ref={menuRef} role="menu" aria-label="New CV" className={`absolute ${inLibrary ? "right-0" : "left-0"} ${up ? "bottom-10" : "top-10"} w-56 ${MENU_PANEL}`}>
          <MenuItems items={items} close={close} />
        </div>
      )}
    </div>
  );
}

/* The same three choices on a phone, as a sheet up from the bottom: the shape
   every file app on a small screen uses, because it puts the targets under the
   thumb instead of up in a corner. */
function NewCVSheet({ items, onClose }) {
  // Mounted at translateY(100%), then moved on the next frame: that is what
  // makes it slide rather than appear. Unmounted when closed, so it always
  // starts from the bottom again.
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const still = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  return (
    <div className="no-print fixed inset-0 z-50 sm:hidden" role="dialog" aria-modal="true" aria-label="New CV">
      <div
        className="absolute inset-0"
        style={{
          background: "rgba(28,25,23,.45)",
          opacity: shown ? 1 : 0,
          transition: still ? "none" : "opacity .2s ease-out",
        }}
        onClick={onClose}
      />
      <div
        className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-white shadow-2xl pb-[env(safe-area-inset-bottom)]"
        style={{
          transform: shown ? "translateY(0)" : "translateY(100%)",
          transition: still ? "none" : "transform .2s ease-out",
        }}
      >
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="h-1 w-9 rounded-full bg-stone-300" />
        </div>
        <p className="px-5 pb-1 text-xs font-semibold text-stone-500">New CV</p>

        <div className="pb-3">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => { onClose(); item.onClick(); }}
              className="flex w-full items-center gap-3.5 px-5 py-3.5 text-left active:bg-stone-100"
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                style={{ background: C.accentSoft, color: C.accent }}
              >
                {item.icon}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm text-stone-900">{item.label}</span>
                <span className="block truncate text-[11px] text-stone-500">{item.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const libraryColumns = "grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-2 px-2 sm:px-4";
const libraryViews = [
  { value: "list", label: "List", icon: List },
  { value: "details", label: "Details", icon: ListTree },
  { value: "tiles", label: "Tiles", icon: LayoutGrid },
];
const libraryDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const libraryName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const byName = (a, b) => libraryName.compare(a.name, b.name);

function LibraryRow({ item, isFolder, location, view, current, opening, onOpen, onRename, actions }) {
  const Icon = isFolder ? Folder : FileText;
  const tile = view === "tiles";
  const details = view === "details";
  const saved = isFolder ? null : libraryDate.format(item.updatedAt);
  const status = opening ? "Opening…" : current ? "Open now" : isFolder ? "Folder" : "CV";
  return (
    <li className={tile
      ? "flex min-w-0 flex-col rounded-xl border border-stone-200 bg-white hover:bg-stone-50 focus-within:bg-stone-50"
      : `${libraryColumns} ${details ? "min-h-[4.75rem]" : "min-h-12"} border-t border-stone-200 hover:bg-stone-50 focus-within:bg-stone-50`}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${isFolder ? "folder" : "CV"} ${item.name}`}
        aria-busy={opening || undefined}
        aria-current={current || undefined}
        title={item.name}
        className={`flex min-w-0 rounded-md text-left focus-visible:outline-2 focus-visible:-outline-offset-2 ${tile
          ? "min-h-32 flex-1 flex-col items-start gap-2 p-3"
          : "min-h-12 items-center gap-3 px-1 py-1.5"}`}
      >
        <span className={`flex shrink-0 items-center justify-center rounded-lg ${tile ? "h-10 w-10" : "h-8 w-8"}`}
          style={{ background: isFolder ? C.accentSoft : C.workspace, color: C.accent }}>
          {opening ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <Icon size={17} />}
        </span>
        <span className="block w-full min-w-0">
          <span className={`text-sm font-medium text-stone-900 ${tile ? "line-clamp-2 break-words" : "block truncate"}`}>{item.name}</span>
          {(details || tile || current || opening || location) && (
            <span className="block truncate text-xs text-stone-600" title={location || undefined}>
              {status}{!details && location && ` · ${location}`}
              {details && saved && ` · Saved ${saved}`}
            </span>
          )}
          {details && location && <span title={location} className="block truncate text-xs text-stone-600">{location}</span>}
        </span>
      </button>
      <div className={`flex justify-end gap-1 ${tile ? "border-t border-stone-200 px-2 py-1" : ""}`}>
        {onRename && (
          <Btn size="icon" className="h-8 w-8" onClick={onRename}
            aria-label={`Rename ${isFolder ? "folder" : "CV"} ${item.name}`} title="Rename">
            <Pencil size={15} />
          </Btn>
        )}
        {actions && <LibraryItemMenu label={item.name} items={actions} />}
        {!actions && <ChevronRight size={16} className="m-2 text-stone-500" />}
      </div>
    </li>
  );
}

function TemplateBrowser({
  api, activeId, opening, busy, onSignOut,
  onOpen, onNewFolder, onRenameFolder, onDeleteFolder,
  onRenameTemplate, onDuplicate, onDelete, onMove, newCVItems, view, onViewChange,
}) {
  const [path, setPath] = useState([]);
  const [move, setMove] = useState(null);
  const [searchText, setSearchText] = useState("");
  const [scope, setScope] = useState("folder");
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("name");
  const [submittedTerm, setSubmittedTerm] = useState("");
  const pathRef = useRef(null);
  const searchRef = useRef(null);
  const resultsRef = useRef(null);
  const resultView = move ? "list" : view;
  const here = path.at(-1);
  const folderId = here?.id ?? null;
  const term = searchText.trim();
  const globalSearch = !move && scope === "library" && Boolean(term);
  const waitingForSearch = globalSearch && term !== submittedTerm;

  useEffect(() => {
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }, [folderId, scope, term, type, sort, resultView, move]);

  useEffect(() => {
    const nav = pathRef.current;
    if (nav) nav.scrollLeft = nav.scrollWidth;
  }, [path]);

  useEffect(() => {
    if (!globalSearch) return;
    const timer = setTimeout(() => setSubmittedTerm(term), 250);
    return () => clearTimeout(timer);
  }, [globalSearch, term]);

  const folderQuery = useLibraryFolder(api, folderId, !globalSearch);
  const searchQuery = useLibrarySearch(api, globalSearch && !waitingForSearch ? submittedTerm : "");
  const query = globalSearch ? searchQuery : folderQuery;
  const pending = waitingForSearch || query.isPending;
  const { folders = [], templates = [], ancestors = [] } = query.data ?? {};

  useEffect(() => {
    if (query.error?.unauthorized) onSignOut();
  }, [query.error, onSignOut]);

  const matchingName = (item) => globalSearch || move || item.name.toLocaleLowerCase().includes(term.toLocaleLowerCase());
  const shownFolders = !move && type === "cv" ? [] : folders.filter(matchingName).sort(byName);
  const shownCVs = move || type === "folder" ? [] : templates.filter(matchingName).sort(
    sort === "saved" ? (a, b) => b.updatedAt - a.updatedAt || byName(a, b) : byName,
  );
  const count = shownFolders.length + shownCVs.length;
  const folderLookup = new Map([...ancestors, ...folders].map((folder) => [folder.id, folder]));
  const pathTo = (id) => {
    const chain = [];
    const seen = new Set();
    for (let folder = folderLookup.get(id); folder && !seen.has(folder.id); folder = folderLookup.get(folder.parentId)) {
      seen.add(folder.id);
      chain.push(folder);
    }
    return chain.reverse();
  };
  const locationLabel = (chain) => chain.map((folder) => folder.name).join(" / ") || "Your CVs";
  const locationOf = (id) => {
    if (globalSearch) return locationLabel(pathTo(id));
    return resultView === "details" ? locationLabel(path) : null;
  };
  const clearFilters = () => {
    setSearchText("");
    setScope("folder");
    setType("all");
  };
  const go = (nextPath) => {
    pathRef.current?.focus();
    setPath(nextPath);
    if (!move) clearFilters();
  };
  const cancelMove = () => {
    pathRef.current?.focus();
    setPath(move.origin);
    setMove(null);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative z-40 shrink-0 border-b border-stone-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl min-w-0 gap-2 px-3 py-3 sm:px-5">
          {move && <p className="break-words text-sm font-semibold">Move “{move.template.name}”</p>}
          <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <nav ref={pathRef} tabIndex={-1} aria-label="Folder path"
              className="flex min-w-0 items-center gap-0.5 overflow-x-auto whitespace-nowrap text-sm [scrollbar-width:none] [&>*]:shrink-0 focus-visible:outline-2 focus-visible:-outline-offset-2">
              {here && (
                <Btn size="icon" className="h-8 w-8" onClick={() => go(path.slice(0, -1))} aria-label="Parent folder">
                  <ArrowLeft size={15} />
                </Btn>
              )}
              <Btn size="sm" className="h-8" onClick={() => go([])} aria-current={!here ? "location" : undefined}>
                Your CVs
              </Btn>
              {path.map((folder, index) => (
                <React.Fragment key={folder.id}>
                  <ChevronRight size={13} aria-hidden="true" className="text-stone-500" />
                  {index === path.length - 1 ? (
                    <span aria-current="location" title={folder.name} className="max-w-[min(14rem,65vw)] truncate px-1 text-sm font-semibold">{folder.name}</span>
                  ) : (
                    <Btn size="sm" className="h-8 max-w-[min(12rem,60vw)]" title={folder.name} onClick={() => go(path.slice(0, index + 1))}>
                      <span className="truncate">{folder.name}</span>
                    </Btn>
                  )}
                </React.Fragment>
              ))}
            </nav>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {move ? (
                <>
                  <Btn variant="outline" size="sm" className="h-9" onClick={cancelMove} disabled={busy === `move:${move.template.id}`}>Cancel move</Btn>
                  <Btn variant="primary" size="sm" className="h-9"
                    disabled={!query.isSuccess || (move.template.folderId ?? null) === folderId}
                    loading={busy === `move:${move.template.id}`}
                    onClick={async () => { if (await onMove(move.template.id, folderId, here?.name)) cancelMove(); }}>
                    {here ? "Move here" : "Move to unfiled"}
                  </Btn>
                </>
              ) : (
                <>
                  <Btn variant="outline" size="sm" className="h-9" onClick={(event) => onNewFolder(folderId, event.currentTarget)}>
                    <FolderPlus size={15} /> New folder
                  </Btn>
                  <NewCVMenu inLibrary items={newCVItems(folderId, here?.name)} busy={busy?.startsWith("new:")} />
                </>
              )}
            </div>
          </div>

          {!move && (
            <div className="grid min-w-0 grid-cols-2 items-center gap-2 md:grid-cols-[minmax(0,1fr)_8rem_8rem_10rem_auto]">
              <div className="relative col-span-2 min-w-0 md:col-span-1">
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 text-stone-500" />
                <input ref={searchRef} id="library-search" type="search" autoFocus aria-label="Search CV and folder names"
                  maxLength={200} value={searchText} onChange={(event) => setSearchText(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") setSubmittedTerm(term); }}
                  placeholder="Search CV and folder names" className={`${inputCls} h-9 pl-9`} />
              </div>
              <div className="min-w-0">
                <Select aria-label="Search scope" value={scope} onChange={(event) => setScope(event.target.value)}>
                  <option value="folder">This folder</option>
                  <option value="library">All folders</option>
                </Select>
              </div>
              <div className="min-w-0">
                <Select aria-label="Item type" value={type} onChange={(event) => setType(event.target.value)}>
                  <option value="all">All items</option>
                  <option value="cv">CVs only</option>
                  <option value="folder">Folders only</option>
                </Select>
              </div>
              <div className="min-w-0">
                <Select aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="name">Name (A–Z)</option>
                  <option value="saved">Recently saved</option>
                </Select>
              </div>
              <div role="group" aria-label="Library view" className="flex h-9 w-max rounded-md border border-stone-300 p-0.5">
                {libraryViews.map(({ value, label, icon: Icon }) => (
                  <Btn key={value} size="icon" className="h-full w-8" aria-label={`${label} view`}
                    title={`${label} view`} aria-pressed={view === value} onClick={() => onViewChange(value)}
                    style={view === value ? { background: C.accentSoft, color: C.accent } : undefined}>
                    <Icon size={16} />
                  </Btn>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <section ref={resultsRef} tabIndex={0} aria-label={globalSearch ? "Search results" : "Folder contents"} aria-busy={pending}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2">
        <div className="mx-auto w-full max-w-6xl min-w-0 px-3 pb-10 pt-3 sm:px-5">
          {pending ? (
            <p role="status" className="py-8 text-center text-sm text-stone-600">{globalSearch ? "Searching your library…" : "Loading folder…"}</p>
          ) : query.isError ? (
            <div className="rounded-lg border border-stone-200 p-4 text-sm">
              <p role="alert" className="mb-2 text-stone-700">{query.error.message}</p>
              {!globalSearch && query.error.status === 404 && here ? (
                <Btn variant="outline" onClick={() => go(path.slice(0, -1))}>Go to parent folder</Btn>
              ) : (
                <Btn variant="outline" onClick={() => query.refetch()}>Try again</Btn>
              )}
            </div>
          ) : count === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 px-4 py-10 text-center text-sm text-stone-600">
              <p role="status">{move ? "There are no subfolders here." : (term || type !== "all")
                ? "No items match your search or filters."
                : here ? "This folder is empty." : "There are no CVs or folders here yet."}</p>
              {!move && (term || type !== "all") && (
                <Btn variant="outline" size="sm" className="mt-3 h-8"
                  onClick={() => { clearFilters(); searchRef.current?.focus(); }}>Clear search and filters</Btn>
              )}
            </div>
          ) : (
            <>
              {!move && (
                <p role="status" className="mb-2 text-xs text-stone-600">
                  {count} {globalSearch ? (count === 1 ? "result across all folders" : "results across all folders") : (count === 1 ? "item" : "items")}
                </p>
              )}
              <div className={resultView === "tiles" ? "" : "rounded-xl border border-stone-200"}>
                {resultView !== "tiles" && (
                  <div className={`${libraryColumns} min-h-8 rounded-t-xl bg-stone-100 text-xs font-semibold text-stone-600`} aria-hidden="true">
                    <span>Name</span>
                  </div>
                )}
                <ul className={resultView === "tiles" ? "grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5" : undefined}>
                  {shownFolders.map((folder) => (
                    <LibraryRow key={`folder:${folder.id}`} item={folder} view={resultView} isFolder
                      location={locationOf(folder.parentId)}
                      onOpen={() => go([...(globalSearch ? pathTo(folder.parentId) : path), folder])}
                      onRename={!move ? (event) => onRenameFolder(folder, event.currentTarget) : null}
                      actions={!move ? [
                        { label: "Delete folder", icon: <Trash2 size={14} />, danger: true,
                          onClick: () => onDeleteFolder(folder, globalSearch ? folderLookup.get(folder.parentId) : here) },
                      ] : null}
                    />
                  ))}
                  {shownCVs.map((cv) => (
                    <LibraryRow key={`cv:${cv.id}`} item={cv} view={resultView} current={cv.id === activeId} opening={opening === cv.id}
                      location={locationOf(cv.folderId)}
                      onOpen={() => onOpen(cv.id)}
                      onRename={(event) => onRenameTemplate(cv, event.currentTarget)}
                      actions={[
                        ...(globalSearch ? [{ label: "Show in folder", icon: <FolderOpen size={14} />, onClick: () => go(pathTo(cv.folderId)) }] : []),
                        { label: "Move to folder", icon: <FolderOpen size={14} />,
                          onClick: () => { pathRef.current?.focus(); setMove({ template: cv, origin: path }); setPath([]); } },
                        { label: "Duplicate", icon: <Copy size={14} />, disabled: busy === `dup:${cv.id}`, onClick: () => onDuplicate(cv) },
                        { divider: true },
                        { label: "Delete CV", icon: <Trash2 size={14} />, danger: true, onClick: () => onDelete(cv) },
                      ]}
                    />
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  App                                                                */
/* ------------------------------------------------------------------ */

export default function CVBuilder({ api, authEmail = "", onManageUsers, onSignOut = () => {}, visible = true }) {
  const [data, setData] = useState(() => normalizeCV(DEFAULT_DATA));
  const [activeTemplate, setActiveTemplate] = useState(null);
  const activeId = activeTemplate?.id;
  const [linkedId, setLinkedId] = useState(() => new URLSearchParams(window.location.search).get("cv"));
  const [dirty, setDirty] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const [bootError, setBootError] = useState(null);
  // Which CV is being fetched right now, so its own tile can show a skeleton
  // rather than the whole browser locking up behind one request.
  const [opening, setOpening] = useState(null);

  const { data: ws, isError: currentFailed, isFetching: currentFetching, error: currentError, refetch: reloadCurrent } = useWorkspace(api, !linkedId);
  const {
    readTemplate, rememberTemplate, changeLibrary, saveStructure, saveDoc,
    createTemplate: createRemote,
    duplicateTemplate: duplicateRemote,
    deleteTemplate: deleteRemote,
  } = useWorkspaceActions(api);
  const ready = !!activeId;
  const [tab, setTab] = useState("manual");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openSections, setOpenSections] = useState({ personal: true });
  /* null means "track the container": the preview stays fitted to whatever
     width it has, across a resize or a phone rotation. Zooming in or out pins
     an explicit number, and Fit hands control back. */
  const [zoom, setZoom] = useState(null);
  const [fitZoom, setFitZoom] = useState(0.82);
  const [mobileView, setMobileView] = useState("edit");
  const showMobileEditor = mobileView === "edit" && sidebarOpen;
  const openMobileEditor = () => {
    setMobileView("edit");
    setSidebarOpen(true);
  };
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [showGuide, setShowGuide] = useState(false);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [libraryView, setLibraryView] = useState("list");
  const [showNewCV, setShowNewCV] = useState(false);
  // Buttons use this key to show which action is in progress.
  const [busy, setBusy] = useState(null);
  const [naming, setNaming] = useState(null);
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const nameTrigger = useRef(null);
  const libraryTrigger = useRef(null);
  const [importReport, setImportReport] = useState(null);
  const [jsonText, setJsonText] = useState("");
  const [pageCount, setPageCount] = useState(1);
  const [sheetH, setSheetH] = useState(0);

  const fileRef = useRef(null);
  const pageRef = useRef(null);
  const contentRef = useRef(null);
  const stageRef = useRef(null);
  const mobilePreviewRef = useRef(null);
  const templateTrigger = useRef(null);
  const previewTemplateButton = useRef(null);

  const showDocument = useCallback((doc) => {
    const { data: saved, ...meta } = doc;
    setActiveTemplate(meta);
    setData(normalizeCV(saved));
    setDirty(false);
    rememberTemplate(doc);
  }, [rememberTemplate]);

  useEffect(() => {
    if (!visible || linkedId) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("cv") === (activeId ?? null)) return;
    if (activeId) url.searchParams.set("cv", activeId);
    else url.searchParams.delete("cv");
    window.history.replaceState(window.history.state, "", url);
  }, [activeId, linkedId, visible]);

  const bootedRef = useRef(false);
  useEffect(() => {
    if (currentError?.unauthorized) onSignOut();
  }, [currentError, onSignOut]);

  const unreadableCurrent = !ready && ws?.activeId && !ws.active;
  useEffect(() => {
    if (bootedRef.current || bootError) return;
    if (!linkedId && (!ws || currentFetching || currentFailed || unreadableCurrent)) return;
    bootedRef.current = true;

    const seed = normalizeCV(EMPTY_DATA);
    const requestedId = linkedId || ws.active?.id;
    const openingDocument = requestedId
      ? readTemplate(requestedId)
      : createRemote({ name: "Untitled CV", data: seed, makeActive: true })
        .then((meta) => ({ ...meta, data: seed }));

    openingDocument.then((doc) => {
      showDocument(doc);
      setLinkedId(null);
    }).catch((error) => {
      if (error.unauthorized) onSignOut();
      else if (linkedId && error.status === 404) setBootError("This CV is unavailable in your account.");
      else setBootError(error.message);
    });
  }, [linkedId, ws, currentFetching, currentFailed, bootError, unreadableCurrent, readTemplate, showDocument, createRemote, onSignOut]);

  /* Marks a key busy for the life of one async action. finally, so a thrown
     request leaves the button clickable again rather than spinning forever. */
  const run = useCallback(async (key, fn) => {
    setBusy(key);
    try { return await fn(); } finally { setBusy(null); }
  }, []);

  const flash = useCallback((msg, tone = "ok") => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 2600);
  }, []);

  const updateLibrary = async (change, message, onFailure = (text) => flash(text, "warn")) => {
    try {
      await changeLibrary(change);
      setPersistent(true);
      flash(message);
      return true;
    } catch (e) {
      if (e.unauthorized) onSignOut();
      else onFailure(e.message);
      return false;
    }
  };

  /* One CV, one row. The document goes to /api/template on its own, so saving
     the CV you are editing never rewrites the others. */
  const saveCurrent = useCallback(() => run("save", async () => {
    if (!activeId) return;
    setDirty(false);
    try {
      await saveDoc({ id: activeId, data });
      setPersistent(true);
      flash("Saved");
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return; }
      // The dot goes back on: there are still unsaved changes in this tab.
      setDirty(true);
      setPersistent(false);
      flash(
        e.status === 404
          ? "That CV no longer exists, so nothing was saved."
          : "Could not reach the database. Nothing was saved.",
        "warn",
      );
    }
  }), [run, activeId, data, saveDoc, flash, onSignOut]);

  /* ---------- fit the sheet to the space it actually has ---------- */
  /* Fit used to be the constant 0.82, which is only "fit" on a wide desktop. On
     a phone it left an A4 sheet 650px wide inside a 390px column, and since the
     flex children had no min-width the overflow pushed the whole shell sideways,
     taking the header and the Edit/Preview bar off screen with it. */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const A4_PX = 210 * (96 / 25.4); // 210mm at CSS 96dpi
    const measure = () => {
      const cs = getComputedStyle(el);
      const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      // The preview is display:none on the mobile Edit tab, where every
      // measurement is 0. Keep the last good value rather than fitting to zero.
      // Capped at 1: Fit means fit inside, never blow an A4 sheet up past its
      // real size just because the window is wide.
      if (avail > 0) setFitZoom(Math.max(0.25, Math.min(1, +(avail / A4_PX).toFixed(3))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready, mobileView]);

  const z = zoom ?? fitZoom;

  /* ---------- page count measurement ---------- */
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      if (!el.getClientRects().length) return;
      const mmToPx = 96 / 25.4;
      const perPage = (297 - 26) * mmToPx;
      setPageCount(Math.max(1, Math.ceil(el.offsetHeight / perPage - 0.01)));
      if (pageRef.current) setSheetH(pageRef.current.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data, ready, showMobileEditor]);

  /* ---------- mutation helpers ---------- */
  const mutate = useCallback((fn) => {
    setData((d) => { const next = fn(structuredClone(d)); return next; });
    setDirty(true);
  }, []);

  const setPersonal = (k, v) => mutate((d) => { d.personal[k] = v; return d; });
  const setSummary = (k, v) => mutate((d) => { d.summary[k] = v; return d; });
  const setSetting = (k, v) => mutate((d) => { d.settings[k] = v; return d; });

  const openTemplatePicker = (event) => {
    templateTrigger.current = event.currentTarget;
    setShowTemplatePicker(true);
  };
  const closeTemplatePicker = () => {
    setShowTemplatePicker(false);
    templateTrigger.current?.focus();
  };
  const applyTemplate = (id) => {
    setSetting("templateId", id);
    setShowTemplatePicker(false);
    setMobileView("preview");
    requestAnimationFrame(() => previewTemplateButton.current?.focus());
  };

  const listAdd = (key, item) => mutate((d) => { d[key].push({ id: uid(), ...item }); return d; });
  const listSet = (key, id, patch) => mutate((d) => {
    const i = d[key].findIndex((x) => x.id === id);
    if (i >= 0) d[key][i] = { ...d[key][i], ...patch };
    return d;
  });
  const listMove = (key, id, dir) => mutate((d) => {
    const i = d[key].findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= d[key].length) return d;
    [d[key][i], d[key][j]] = [d[key][j], d[key][i]];
    return d;
  });
  const listRemove = (key, id) => mutate((d) => { d[key] = d[key].filter((x) => x.id !== id); return d; });

  const askDelete = (label, onYes) =>
    setConfirm({
      title: `Delete ${label}?`,
      body: "This cannot be undone. Unsaved changes to other sections are kept.",
      confirmLabel: "Delete",
      danger: true,
      onYes,
    });

  /* ---------- opening a CV ---------- */
  const loadInto = useCallback(async (id) => {
    setOpening(id);
    try {
      const doc = await readTemplate(id);
      showDocument(doc);
      setShowTemplates(false);
      // Only the pointer moved, so this sends `{ activeId }` and nothing else:
      // opening a CV does not rewrite the name and position of every other one.
      await saveStructure({ activeId: id }).catch((error) => {
        if (error.unauthorized) onSignOut();
        else setPersistent(false);
      });
      return true;
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return false; }
      flash(e.status === 404 ? "That CV no longer exists." : "Could not open that CV.", "warn");
      return false;
    } finally {
      setOpening(null);
    }
  }, [readTemplate, showDocument, saveStructure, flash, onSignOut]);

  const openTemplate = (id) => {
    if (opening) return;
    if (id === activeId) { setShowTemplates(false); return; }
    if (!dirty) { loadInto(id); return; }
    setConfirm({
      title: "Open another CV without saving?",
      body: "The CV you are editing has unsaved changes. They will be lost.",
      confirmLabel: "Open anyway",
      danger: true,
      onYes: () => loadInto(id),
    });
  };

  /* ---------- templates ---------- */
  // A new CV lands in the folder you are looking at, which is almost always
  // where you want it. Pass folderId to override.
  const createTemplate = async (seed, folderId, folderName) => {
    const inherited = folderId !== undefined ? folderId : (activeTemplate?.folderId ?? null);
    const doc = normalizeCV(seed);
    doc.settings.templateId = DEFAULT_TEMPLATE_ID;
    try {
      const meta = await createRemote({
        numberedName: true,
        folderId: inherited,
        data: doc,
        makeActive: true,
      });
      showDocument({ ...meta, folderName: meta.folderId ? (folderName ?? activeTemplate?.folderName) : null, data: doc });
      setPersistent(true);
      flash(`Created "${meta.name}"`);
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return; }
      setPersistent(false);
      flash("Could not create that CV. Nothing was saved.", "warn");
    }
  };

  /* The three ways to start a CV, in one list. The + in the header, the sheet
     on a phone and the row at the bottom of the browser all render from it, so
     they can never drift apart. `folderId` is where the new CV lands: the
     folder you are browsing, or undefined to inherit the open CV's. */
  const startNewCV = (kind, folderId, folderName) => run(`new:${kind}`, () => createTemplate(
    kind === "blank" ? EMPTY_DATA : kind === "example" ? DEFAULT_DATA : data,
    folderId,
    folderName,
  ));

  const newCVItems = (folderId, folderName) => [
    { key: "current", label: "New from current", hint: "A copy of the CV you have open", icon: <Copy size={14} />, onClick: () => startNewCV("current", folderId, folderName) },
    { key: "blank", label: "New blank", hint: "Nothing filled in yet", icon: <Plus size={14} />, onClick: () => startNewCV("blank", folderId, folderName) },
    { key: "example", label: "New from example", hint: "The sample CV, ready to edit", icon: <RotateCcw size={14} />, onClick: () => startNewCV("example", folderId, folderName) },
  ];

  const creating = typeof busy === "string" && busy.startsWith("new:");

  /* The copy is made inside the database, so this costs nothing to send and
     works on a CV that has never been opened in this tab. It also leaves you
     where you are: the copy appears beside the original rather than yanking
     the editor onto it. */
  const duplicateTemplate = async (t) => {
    try {
      await duplicateRemote({ from: t.id, name: `${t.name} (copy)` });
      setPersistent(true);
      flash(`Copied “${t.name}”`);
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return; }
      flash("Could not duplicate that CV.", "warn");
    }
  };

  const moveTemplate = async (id, folderId, folderName) => {
    const ok = await updateLibrary({ action: "move-cv", id, folderId }, folderName ? `Moved to “${folderName}”` : "Moved to unfiled");
    if (ok) setActiveTemplate((current) => current?.id === id ? { ...current, folderId, folderName } : current);
    return ok;
  };

  const deleteTemplate = (t) => setConfirm({
    title: `Delete “${t.name}”?`,
    body: "The saved CV data for this template is removed permanently.",
    confirmLabel: "Delete template",
    danger: true,
    onYes: async () => {
      try {
        await deleteRemote(t.id);
      } catch (e) {
        if (e.unauthorized) onSignOut();
        else flash("Could not delete that CV.", "warn");
        return;
      }
      flash("Template deleted");
      if (t.id !== activeId) return;

      const result = await reloadCurrent();
      if (result.isError) {
        setActiveTemplate(null);
        bootedRef.current = false;
        return;
      }
      if (result.data.active) {
        showDocument(result.data.active);
        await saveStructure({ activeId: result.data.active.id }).catch((error) => {
          if (error.unauthorized) onSignOut();
          else setPersistent(false);
        });
      } else if (!result.data.activeId) {
        setActiveTemplate(null);
        const seed = normalizeCV(EMPTY_DATA);
        try {
          const meta = await createRemote({ name: "Untitled CV", data: seed, makeActive: true });
          showDocument({ ...meta, data: seed });
          bootedRef.current = true;
        } catch (error) {
          if (error.unauthorized) onSignOut();
          else setBootError("Could not create a blank CV. Try again.");
        }
      } else {
        setActiveTemplate(null);
        bootedRef.current = false;
      }
    },
  });

  const deleteFolder = (folder, parent) => setConfirm({
    title: `Delete folder “${folder.name}”?`,
    body: parent
      ? `CVs and subfolders inside it move to “${parent.name}”.`
      : "CVs inside it become unfiled, and its subfolders move to the top level.",
    confirmLabel: "Delete folder",
    danger: true,
    onYes: async () => {
      if (await updateLibrary({ action: "delete-folder", id: folder.id }, "Folder deleted")) {
        setActiveTemplate((current) => current?.folderId === folder.id
          ? { ...current, folderId: parent?.id ?? null, folderName: parent?.name }
          : current);
      }
    },
  });

  const askName = (cfg, current = "", trigger) => {
    nameTrigger.current = trigger;
    setNameError("");
    setNameDraft(current);
    setNaming({ ...cfg, originalName: current });
  };

  const closeName = () => {
    setNaming(null);
    requestAnimationFrame(() => {
      const trigger = nameTrigger.current;
      if (trigger?.isConnected) trigger.focus();
      else document.getElementById("library-search")?.focus();
    });
  };

  const submitName = async (event) => {
    event.preventDefault();
    const name = nameDraft.trim();
    if (busy === "name" || !naming || !name || name === naming.originalName) return;
    await run("name", async () => {
      const { kind: action, id = uid(), folderId } = naming;
      const message = action === "create-folder" ? `Folder “${name}” created` : `Renamed to “${name}”`;
      setNameError("");
      if (!(await updateLibrary({ action, id, name, folderId }, message, setNameError))) return;
      setActiveTemplate((current) => {
        if (action === "rename-cv" && current?.id === id) return { ...current, name };
        if (action === "rename-folder" && current?.folderId === id) return { ...current, folderName: name };
        return current;
      });
      closeName();
    });
  };

  /* ---------- JSON ---------- */
  const applyImport = (raw) => {
    const { errors, warnings } = validateCV(raw);
    if (errors.length) {
      setImportReport({ errors, warnings, ok: false });
      return;
    }
    const imported = normalizeCV(raw);
    if (!isTemplateId(raw.settings?.templateId)) imported.settings.templateId = data.settings.templateId;
    setData(imported);
    setDirty(true);
    setImportReport({ errors: [], warnings, ok: true });
    setTab("manual");
    flash("CV imported");
  };

  const handleFile = async (file) => {
    if (!file) return;
    try {
      const text = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        setImportReport({ ok: false, warnings: [], errors: [`The file is not valid JSON. ${e.message}`] });
        return;
      }
      applyImport(parsed);
    } catch {
      setImportReport({ ok: false, warnings: [], errors: ["The file could not be read. Try selecting it again."] });
    }
  };

  const exportCurrent = () => {
    const name = activeTemplate?.name || data.personal.name;
    downloadJSON(data, `${slug(name)}.json`);
    flash("JSON exported");
  };

  const activeName = activeTemplate?.name || "Untitled CV";
  const activeFolderName = activeTemplate?.folderName;
  const closeLibrary = () => {
    setShowTemplates(false);
    requestAnimationFrame(() => libraryTrigger.current?.focus());
  };
  const renameActive = (event) => askName(
    { kind: "rename-cv", id: activeId, title: "Rename CV", label: "CV name" }, activeName, event.currentTarget,
  );

  /* ---------- print ---------- */
  const printPDF = () => {
    setShowTemplates(false);
    setTimeout(() => window.print(), 60);
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const h = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveCurrent(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "p") { e.preventDefault(); printPDF(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [saveCurrent]);

  const toggle = (k) => setOpenSections((s) => ({ ...s, [k]: !s[k] }));

  const pageGuides = useMemo(() => {
    const guides = [];
    for (let i = 1; i < pageCount; i++) guides.push(i);
    return guides;
  }, [pageCount]);

  /* A failed load is a dead end on purpose: no editor, so there is nothing to
     accidentally save over the workspace that is still sitting in the
     database. */
  if (currentFailed || bootError || unreadableCurrent) {
    return (
      <div className="h-screen flex items-center justify-center px-4" style={{ background: C.workspace }}>
        <div className="max-w-sm text-center">
          <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-800 mb-3">
            <AlertTriangle size={18} />
          </div>
          <h1 className="text-sm font-semibold text-stone-900 mb-1">{linkedId ? "Could not open this CV" : "Could not load your workspace"}</h1>
          <p className="text-xs text-stone-500 mb-4">{currentError?.message || bootError || "The selected CV could not be read."}</p>
          <p className="text-[11px] text-stone-400 mb-5">
            Nothing has been changed. Your saved CVs are still in the database.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Btn variant="primary" onClick={() => {
              setBootError(null);
              bootedRef.current = false;
              if (!linkedId) reloadCurrent();
            }}>
              <RotateCcw size={14} /> Try again
            </Btn>
            {linkedId && (
              <Btn variant="outline" onClick={() => {
                window.history.replaceState(window.history.state, "", "/");
                bootedRef.current = false;
                setBootError(null);
                setLinkedId(null);
              }}>Open workspace</Btn>
            )}
            <Btn variant="outline" onClick={onSignOut}><LogOut size={14} /> Sign out</Btn>
          </div>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="h-screen flex items-center justify-center" style={{ background: C.workspace }}>
        <div className="text-sm text-stone-500">Loading your workspace...</div>
      </div>
    );
  }

  /* ================================================================ */

  return (
    <div className="app-shell h-screen supports-[height:100dvh]:h-dvh flex flex-col overflow-hidden" style={{ background: C.workspace, color: C.ink }}>
      <DocStyles />

      {/* ---------------- Header ---------------- */}
      <header className="no-print flex items-center gap-1.5 sm:gap-2 px-2 sm:px-4 h-14 bg-white border-b border-stone-200 shrink-0 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-7 w-7 rounded-md flex items-center justify-center" style={{ background: C.accent }}>
            <FileText size={15} className="text-white" />
          </div>
          <span className="font-semibold text-sm tracking-tight hidden sm:inline">CV Builder</span>
        </div>

        <div className="h-6 w-px bg-stone-200 mx-1 hidden sm:block" />

        <button
          ref={libraryTrigger}
          onClick={() => setShowTemplates(true)}
          aria-label={`Browse CVs. Open CV: ${activeName}`}
          aria-haspopup="dialog"
          className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 rounded-md border border-stone-300 px-2 sm:px-2.5 py-1.5 text-sm hover:bg-stone-50 sm:max-w-xs"
        >
          <Layers size={14} className="text-stone-500 shrink-0" />
          {activeFolderName && (
            <span className="hidden md:inline shrink-0 text-stone-500 max-w-[9rem] truncate">{activeFolderName} /</span>
          )}
          <span className="truncate">{activeName}</span>
          {dirty && <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: C.accent }} title="Unsaved changes" />}
          <ChevronDown size={14} className="text-stone-400 shrink-0" />
        </button>

        <Btn size="icon" variant="outline" className="shrink-0" onClick={renameActive} aria-label="Rename this CV" title="Rename this CV">
          <Pencil size={14} />
        </Btn>

        {/* Below sm this gives way to the floating button on the home screen. */}
        <NewCVMenu items={newCVItems()} busy={creating} />

        <div className="hidden sm:block flex-1" />

        {/* Save is a primary action, so it stays on every screen. Below sm it
            drops its label rather than dropping out of the header. */}
        <Btn
          variant="outline"
          onClick={saveCurrent}
          loading={busy === "save"}
          className="shrink-0"
          aria-label="Save"
          title="Save"
        >
          <Save size={14} />
          <span className="hidden sm:inline">{busy === "save" ? "Saving" : "Save"}</span>
        </Btn>
        <Btn variant="outline" onClick={exportCurrent} className="hidden lg:inline-flex shrink-0">
          <FileJson size={14} /> Export JSON
        </Btn>
        <Btn variant="primary" onClick={printPDF} className="shrink-0" aria-label="Download PDF">
          <Download size={14} /> <span className="hidden md:inline">Download PDF</span><span className="hidden sm:inline md:hidden">PDF</span>
        </Btn>

        <div className="h-6 w-px bg-stone-200 mx-1 hidden lg:block" />

        {onManageUsers && (
          <Btn size="icon" variant="outline" className="shrink-0" aria-label="Manage users" title="Manage users"
            onClick={onManageUsers}>
            <Users size={15} />
          </Btn>
        )}

        <Btn
          size="icon"
          variant="outline"
          onClick={() => setConfirm({
            title: "Sign out?",
            body: dirty
              ? "This template has unsaved changes and they will be lost. Save first if you want to keep them."
              : "You will need your email and password to get back in.",
            confirmLabel: "Sign out",
            danger: dirty,
            onYes: onSignOut,
          })}
          aria-label="Sign out"
          className="shrink-0"
          title={authEmail ? `Signed in as ${authEmail} - sign out` : "Sign out"}
        >
          <LogOut size={14} />
        </Btn>
      </header>

      {/* ---------------- Body ---------------- */}
      <div className="app-body flex-1 flex overflow-hidden min-h-0">

        {/* ---------- Left panel ---------- */}
        <aside
          aria-label="CV editor"
          className={`no-print shrink-0 min-w-0 bg-white border-r border-stone-200 flex-col
            ${sidebarOpen ? "w-full lg:w-[420px] xl:w-[460px]" : "lg:w-14"}
            ${showMobileEditor ? "flex" : "hidden"} lg:flex`}
        >
          <div className={`flex shrink-0 items-center border-b border-stone-200 ${sidebarOpen ? "" : "flex-col gap-1 py-2"}`}>
            {[["manual", "Manual", Pencil], ["json", "Upload JSON", FileJson]].map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                aria-label={label}
                aria-controls="editor-sidebar-content"
                aria-pressed={sidebarOpen && tab === key}
                title={label}
                onClick={() => { setTab(key); setSidebarOpen(true); }}
                className={`flex items-center justify-center gap-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2
                  ${sidebarOpen ? "flex-1 border-b-2 py-2.5" : "h-9 w-9 rounded-md hover:bg-stone-100"}`}
                style={{
                  borderColor: tab === key ? C.accent : "transparent",
                  color: tab === key ? C.accent : C.muted,
                }}
              >
                <Icon size={16} /> {sidebarOpen && label}
              </button>
            ))}
            <Btn
              size="icon"
              className={`h-9 w-9 shrink-0 ${sidebarOpen ? "mx-1" : ""}`}
              onClick={() => {
                setSidebarOpen((open) => !open);
                if (sidebarOpen) mobilePreviewRef.current?.focus();
              }}
              aria-controls="editor-sidebar-content"
              aria-expanded={sidebarOpen}
              aria-label={sidebarOpen ? "Collapse editor sidebar" : "Expand editor sidebar"}
              title={sidebarOpen ? "Collapse editor sidebar" : "Expand editor sidebar"}
            >
              {sidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
            </Btn>
          </div>

          <div id="editor-sidebar-content" hidden={!sidebarOpen} className="flex-1 overflow-y-auto">
            <div className="border-b border-stone-200 px-4 py-2">
              <Btn variant="outline" size="sm" className="min-h-8" onClick={openTemplatePicker} aria-haspopup="dialog">
                <LayoutTemplate size={15} />
                Template: {CV_TEMPLATES.find(({ id }) => id === data.settings.templateId).name}
              </Btn>
            </div>
            {tab === "manual" ? (
              <ManualForm
                data={data}
                openSections={openSections}
                toggle={toggle}
                setPersonal={setPersonal}
                setSummary={setSummary}
                setSetting={setSetting}
                listAdd={listAdd}
                listSet={listSet}
                listMove={listMove}
                listRemove={listRemove}
                askDelete={askDelete}
              />
            ) : (
              <JsonPanel
                fileRef={fileRef}
                handleFile={handleFile}
                jsonText={jsonText}
                setJsonText={setJsonText}
                applyImport={applyImport}
                setImportReport={setImportReport}
                onGuide={() => setShowGuide(true)}
                onSample={() => { downloadJSON(DEFAULT_DATA, "cv-sample.json"); flash("Sample downloaded"); }}
                onExport={exportCurrent}
                report={importReport}
              />
            )}
          </div>
        </aside>

        {/* ---------- Preview ---------- */}
        <main className={`preview-scroll flex-1 min-w-0 overflow-auto ${showMobileEditor ? "hidden" : "block"} lg:block`}>
          <div className="no-print sticky top-0 z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 bg-white/85 backdrop-blur border-b border-stone-200">
            <Btn size="sm" variant="outline" className="min-h-8 shrink-0 lg:hidden" onClick={openMobileEditor}>
              <Pencil size={13} /> Edit CV
            </Btn>
            <Btn ref={previewTemplateButton} size="sm" variant="outline" className="min-h-8 shrink-0"
              onClick={openTemplatePicker} aria-label="Choose CV template" aria-haspopup="dialog" title="Choose CV template">
              <LayoutTemplate size={15} /><span className="hidden sm:inline">Template</span>
            </Btn>
            <span className="text-xs text-stone-500 tabular-nums truncate">
              {pageCount} {pageCount === 1 ? "page" : "pages"}<span className="hidden sm:inline"> at A4</span>
            </span>
            <div className="flex-1 min-w-0" />
            <Btn size="icon" variant="outline" className="shrink-0" onClick={() => setZoom(Math.max(0.25, +(z - 0.08).toFixed(2)))} aria-label="Zoom out"><Minus size={13} /></Btn>
            <span className="text-xs text-stone-600 tabular-nums w-10 sm:w-11 text-center shrink-0">{Math.round(z * 100)}%</span>
            <Btn size="icon" variant="outline" className="shrink-0" onClick={() => setZoom(Math.min(1.5, +(z + 0.08).toFixed(2)))} aria-label="Zoom in"><Plus size={13} /></Btn>
            <Btn
              size="sm"
              variant={zoom === null ? "solid" : "outline"}
              className="shrink-0"
              onClick={() => setZoom(null)}
              title="Fit the sheet to the window and keep it fitted"
            >
              Fit
            </Btn>
            <Btn size="sm" variant="primary" onClick={printPDF} className="hidden sm:inline-flex shrink-0"><Printer size={13} /> PDF</Btn>
          </div>

          <div ref={stageRef} className="cv-stage p-3 sm:p-6 lg:p-8 flex justify-center">
            <div className="print-fit" style={{ width: `calc(210mm * ${z})`, height: sheetH ? sheetH * z : "auto" }}>
            <div
              className="cv-scale"
              style={{ transform: `scale(${z})`, transformOrigin: "top left", width: "210mm" }}
            >
              <div className="cv-page" ref={pageRef}>
                <table className="print-frame">
                  <thead><tr><td><div className="print-gutter" /></td></tr></thead>
                  <tbody>
                    <tr>
                      <td>
                        <div ref={contentRef}>
                          <CVDocument data={data} flowSidebarInPrint={!sheetH || pageCount > 1} />
                        </div>
                      </td>
                    </tr>
                  </tbody>
                  <tfoot><tr><td><div className="print-gutter" /></td></tr></tfoot>
                </table>
                {pageGuides.map((i) => (
                  <div
                    key={i}
                    className="page-guide"
                    style={{ top: `calc(13mm + ${i} * (297mm - 26mm))` }}
                  >
                    <span>Page {i + 1}</span>
                  </div>
                ))}
              </div>
            </div>
            </div>
          </div>

          <div className="no-print pb-10 px-4 sm:px-8 flex justify-center">
            <p className="text-[11px] text-stone-500 max-w-md text-center leading-relaxed">
              Download PDF opens your browser print dialog. Choose "Save as PDF" and keep margins on
              Default. The page sets its own margins and suppresses the browser's date, title, URL and
              page number, so there is nothing else to switch off. The text stays selectable.
            </p>
          </div>
        </main>
      </div>

      {/* ---------- Mobile switcher ---------- */}
      <div className="no-print lg:hidden flex border-t border-stone-200 bg-white shrink-0">
        {[["edit", "Edit", Pencil], ["preview", "Preview", Eye]].map(([k, label, Icon]) => (
          <button
            key={k}
            ref={k === "preview" ? mobilePreviewRef : undefined}
            onClick={k === "edit" ? openMobileEditor : () => setMobileView("preview")}
            aria-pressed={k === (showMobileEditor ? "edit" : "preview")}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium"
            style={{ color: (showMobileEditor ? "edit" : "preview") === k ? C.accent : "#78716C" }}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {/* ---------- New CV, on a phone ---------- */}
      {/* Deliberately not while the browser is open: that has its own create
          row, which puts the new CV in the folder you are actually looking at. */}
      {!showTemplates && (
        <button
          type="button"
          onClick={() => setShowNewCV(true)}
          aria-label="New CV"
          // Clear of the Edit/Preview bar, and of the home indicator under it.
          className="no-print sm:hidden fixed right-4 bottom-16 z-40 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg transition-transform active:scale-95"
          style={{ background: C.accent }}
        >
          <Plus size={24} />
        </button>
      )}

      {showNewCV && <NewCVSheet items={newCVItems()} onClose={() => setShowNewCV(false)} />}

      {/* ---------- Toast ---------- */}
      {toast && (
        <div
          className="no-print fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm text-white shadow-lg"
          style={{ background: toast.tone === "warn" ? "#92400E" : C.ink }}
        >
          {toast.tone === "warn" ? <AlertTriangle size={14} /> : <Check size={14} />} {toast.msg}
        </div>
      )}

      {/* ---------- Templates modal ---------- */}
      <Modal open={showTemplates} title="Your CVs" onClose={closeLibrary} full scrollBody={false} inactive={!!(confirm || naming)}>
        <TemplateBrowser
          api={api}
          onSignOut={onSignOut}
          activeId={activeId}
          opening={opening}
          busy={busy}
          onOpen={openTemplate}
          onNewFolder={(folderId, trigger) => askName({
            kind: "create-folder", folderId, title: "New folder", label: "Folder name",
          }, "", trigger)}
          onRenameFolder={(f, trigger) => askName({ kind: "rename-folder", id: f.id, title: "Rename folder", label: "Folder name" }, f.name, trigger)}
          onDeleteFolder={deleteFolder}
          onRenameTemplate={(t, trigger) => askName({ kind: "rename-cv", id: t.id, title: "Rename CV", label: "CV name" }, t.name, trigger)}
          onDuplicate={(t) => run(`dup:${t.id}`, () => duplicateTemplate(t))}
          onDelete={deleteTemplate}
          onMove={(id, folderId, folderName) => run(`move:${id}`, () => moveTemplate(id, folderId, folderName))}
          newCVItems={newCVItems}
          view={libraryView}
          onViewChange={setLibraryView}
        />

        {!persistent && (
          <p className="shrink-0 text-xs text-amber-800 bg-amber-50 border-t border-amber-200 px-3 py-2">
            The last save did not reach the database, so recent changes exist only in this tab. Press Save to
            retry, and export your CV as JSON before closing if it keeps failing.
          </p>
        )}
      </Modal>

      {/* ---------- Name modal (rename a template, add or rename a folder) ---------- */}
      <Modal open={!!naming} title={naming?.title || ""} onClose={() => { if (busy !== "name") closeName(); }}>
        <form onSubmit={submitName} aria-busy={busy === "name"}>
          <Field label={naming?.label || "Name"}>
            <Text
              value={nameDraft}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => { setNameDraft(event.target.value); setNameError(""); }}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? "library-name-error" : undefined}
              readOnly={busy === "name"}
            />
          </Field>
          {nameError && <p id="library-name-error" role="alert" className="mb-3 text-sm text-red-700">{nameError}</p>}
          <div className="flex justify-end gap-2">
            <Btn type="button" variant="outline" onClick={closeName} disabled={busy === "name"}>Cancel</Btn>
            <Btn type="submit" variant="primary" loading={busy === "name"}
              disabled={!nameDraft.trim() || nameDraft.trim() === naming?.originalName}>
              {naming?.kind === "create-folder" ? "Create folder" : "Save name"}
            </Btn>
          </div>
        </form>
      </Modal>

      {/* ---------- Confirm modal ---------- */}
      <Modal open={!!confirm} title={confirm?.title || ""} onClose={() => setConfirm(null)}>
        <p className="text-sm text-stone-600 mb-5">{confirm?.body}</p>
        <div className="flex justify-end gap-2">
          <Btn variant="outline" onClick={() => setConfirm(null)} disabled={busy === "confirm"}>Cancel</Btn>
          <Btn
            variant={confirm?.danger ? "danger" : "primary"}
            loading={busy === "confirm"}
            // Awaited, so the dialog holds with a spinner until the write lands
            // rather than closing over an operation that might still fail.
            onClick={async () => {
              await run("confirm", async () => { await confirm?.onYes?.(); });
              setConfirm(null);
            }}
          >
            {confirm?.confirmLabel || "Confirm"}
          </Btn>
        </div>
      </Modal>

      {/* ---------- JSON guide ---------- */}
      {showTemplatePicker && (
        <TemplatePicker current={data.settings.templateId} onApply={applyTemplate} onClose={closeTemplatePicker} />
      )}

      <Modal open={showGuide} title="CV JSON format" onClose={() => setShowGuide(false)} wide>
        <p className="text-sm text-stone-600 mb-4">
          Every field is optional except the ones marked required. Arrays keep their order, so the order in
          the file is the order on the page.
        </p>
        <div className="overflow-x-auto border border-stone-200 rounded-lg mb-5">
          <table className="w-full text-xs">
            <thead className="bg-stone-50 text-stone-600">
              <tr>
                <th className="text-left font-semibold px-3 py-2">Field</th>
                <th className="text-left font-semibold px-3 py-2">Type</th>
                <th className="text-left font-semibold px-3 py-2">What it does</th>
              </tr>
            </thead>
            <tbody>
              {FIELD_GUIDE.map(([f, t, d]) => (
                <tr key={f} className="border-t border-stone-100 align-top">
                  <td className="px-3 py-1.5 font-mono text-[11px] text-stone-900 whitespace-nowrap">{f}</td>
                  <td className="px-3 py-1.5 text-stone-500 whitespace-nowrap">{t}</td>
                  <td className="px-3 py-1.5 text-stone-600">{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h4 className="text-xs font-semibold text-stone-700 mb-2">Markdown in text fields</h4>
        <p className="text-sm text-stone-600 mb-3">
          Every string is inline markdown and renders the same in the preview and the PDF. Structure
          stays in the schema, so headings and nested lists written into the text are not parsed,
          only the inline marks below.
        </p>
        <div className="overflow-x-auto border border-stone-200 rounded-lg mb-5">
          <table className="w-full text-xs">
            <tbody>
              {MD_GUIDE.map(([syntax, effect]) => (
                <tr key={syntax} className="border-t border-stone-100 first:border-t-0 align-top">
                  <td className="px-3 py-1.5 font-mono text-[11px] text-stone-900 whitespace-nowrap">{syntax}</td>
                  <td className="px-3 py-1.5 text-stone-600">{effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h4 className="text-xs font-semibold text-stone-700 mb-2">Example</h4>
        <pre className="text-[11px] leading-relaxed bg-stone-900 text-stone-100 rounded-lg p-3.5 overflow-x-auto">{MINI_EXAMPLE}</pre>
        <div className="flex gap-2 mt-4">
          <Btn variant="outline" onClick={() => downloadJSON(DEFAULT_DATA, "cv-sample.json")}>
            <Download size={14} /> Download sample JSON
          </Btn>
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Manual form                                                        */
/* ------------------------------------------------------------------ */

function ManualForm({
  data, openSections, toggle, setPersonal, setSummary, setSetting,
  listAdd, listSet, listMove, listRemove, askDelete,
}) {
  const rowProps = (key, item, i, list) => ({
    index: i,
    total: list.length,
    onUp: () => listMove(key, item.id, -1),
    onDown: () => listMove(key, item.id, 1),
  });

  return (
    <div>
      <p className="mx-4 mt-4 mb-1 rounded-md border border-stone-200 bg-stone-50 px-2.5 py-2 text-[11px] leading-relaxed text-stone-500">
        <span className="font-semibold text-stone-700">Markdown works in every text field</span> and
        carries through to the PDF: <code className="text-stone-700">**bold**</code>,{" "}
        <code className="text-stone-700">*italic*</code>, <code className="text-stone-700">`code`</code>,{" "}
        <code className="text-stone-700">~~strike~~</code>,{" "}
        <code className="text-stone-700">[text](url)</code>.
      </p>

      {/* Personal */}
      <Accordion title="Personal information" open={!!openSections.personal} onToggle={() => toggle("personal")}>
        <Field label="Full name"><Text value={data.personal.name} onChange={(e) => setPersonal("name", e.target.value)} placeholder="Zeeshan Tofiq" /></Field>
        <Field label="Professional title"><Text value={data.personal.title} onChange={(e) => setPersonal("title", e.target.value)} placeholder="Full Stack Developer | Node.js, React.js" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email"><Text value={data.personal.email} onChange={(e) => setPersonal("email", e.target.value)} placeholder="you@example.com" /></Field>
          <Field label="Phone"><Text value={data.personal.phone} onChange={(e) => setPersonal("phone", e.target.value)} placeholder="+92 000 0000000" /></Field>
        </div>
        <Field label="Portfolio URL"><Text value={data.personal.portfolio} onChange={(e) => setPersonal("portfolio", e.target.value)} placeholder="https://zeeshantofiq.com" /></Field>
        <Field label="Location" hint="Optional. Appended to the contact line after your phone number.">
          <Text value={data.personal.location} onChange={(e) => setPersonal("location", e.target.value)} placeholder="Lahore, Pakistan" />
        </Field>
      </Accordion>

      {/* Summary */}
      <Accordion title="Professional summary" open={!!openSections.summary} onToggle={() => toggle("summary")}>
        <Field label="Summary" hint={`Blank line starts a new paragraph. ${MD_HINT}`}><Area rows={8} value={data.summary.text} onChange={(e) => setSummary("text", e.target.value)} placeholder="Full Stack Developer with 5+ years of experience..." /></Field>
        <Field label="Certification" hint="Printed as a separate paragraph under the summary.">
          <Area rows={3} value={data.summary.certification} onChange={(e) => setSummary("certification", e.target.value)} placeholder="Anthropic Academy certified: Claude 101, AI Fluency..." />
        </Field>
      </Accordion>

      {/* Skills */}
      <Accordion title="Technical skills" count={data.skills.length} open={!!openSections.skills} onToggle={() => toggle("skills")}>
        {data.skills.map((s, i) => (
          <ItemCard
            key={s.id}
            title={mdPlain(s.category)}
            {...rowProps("skills", s, i, data.skills)}
            onDelete={() => askDelete(`the "${s.category || "untitled"}" skill row`, () => listRemove("skills", s.id))}
          >
            <Field label="Category"><Text value={s.category} onChange={(e) => listSet("skills", s.id, { category: e.target.value })} placeholder="Frontend" /></Field>
            <Field label="Skills" hint={`Comma separated. Shown in the right column. ${MD_HINT}`}><Area rows={2} value={s.items} onChange={(e) => listSet("skills", s.id, { items: e.target.value })} placeholder="React.js, Next.js, Tailwind CSS" /></Field>
          </ItemCard>
        ))}
        <Btn variant="outline" onClick={() => listAdd("skills", { category: "", items: "" })} className="w-full"><Plus size={14} /> Add skill category</Btn>
      </Accordion>

      {/* AI-Augmented Development */}
      <Accordion title="AI-Augmented Development" count={data.aiDevelopment.length} open={!!openSections.ai} onToggle={() => toggle("ai")}>
        {data.aiDevelopment.map((a, i) => (
          <ItemCard
            key={a.id}
            title={mdPlain(a.heading)}
            {...rowProps("aiDevelopment", a, i, data.aiDevelopment)}
            onDelete={() => askDelete(`"${a.heading || "this item"}"`, () => listRemove("aiDevelopment", a.id))}
          >
            <Field label="Heading"><Text value={a.heading} onChange={(e) => listSet("aiDevelopment", a.id, { heading: e.target.value })} placeholder="AI-Driven Code Review and Security Scanning" /></Field>
            <Field label="Paragraph"><Area rows={4} value={a.paragraph} onChange={(e) => listSet("aiDevelopment", a.id, { paragraph: e.target.value })} placeholder="Built automated pull request review pipelines..." /></Field>
          </ItemCard>
        ))}
        <Btn variant="outline" onClick={() => listAdd("aiDevelopment", { heading: "", paragraph: "" })} className="w-full"><Plus size={14} /> Add item</Btn>
      </Accordion>

      {/* Experience */}
      <Accordion title="Professional experience" count={data.experience.length} open={!!openSections.experience} onToggle={() => toggle("experience")}>
        {data.experience.map((e, i) => (
          <ItemCard
            key={e.id}
            title={mdPlain([e.company, e.role].filter(Boolean).join(" - "))}
            {...rowProps("experience", e, i, data.experience)}
            onDelete={() => askDelete(`"${e.company || "this role"}"`, () => listRemove("experience", e.id))}
          >
            <Field label="Company"><Text value={e.company} onChange={(ev) => listSet("experience", e.id, { company: ev.target.value })} placeholder="Technosoft Solutions" /></Field>
            <Field label="Role" hint="Printed in grey italics after the company name."><Text value={e.role} onChange={(ev) => listSet("experience", e.id, { role: ev.target.value })} placeholder="Full Stack Developer" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start date"><Text value={e.startDate} onChange={(ev) => listSet("experience", e.id, { startDate: ev.target.value })} placeholder="Feb 2023" /></Field>
              <Field label="End date"><Text value={e.endDate} onChange={(ev) => listSet("experience", e.id, { endDate: ev.target.value })} placeholder="Present" /></Field>
            </div>
            <Field label="Description" hint={`One bullet per line. ${MD_HINT}`}>
              <Area rows={7} value={arrToLines(e.bullets)} onChange={(ev) => listSet("experience", e.id, { bullets: linesToArr(ev.target.value) })} placeholder={"Design, develop and deploy production grade platforms...\nImplement RESTful and GraphQL API integrations..."} />
            </Field>
          </ItemCard>
        ))}
        <Btn variant="outline" onClick={() => listAdd("experience", { company: "", role: "", startDate: "", endDate: "", bullets: [] })} className="w-full"><Plus size={14} /> Add experience</Btn>
      </Accordion>

      {/* Education */}
      <Accordion title="Education" count={data.education.length} open={!!openSections.education} onToggle={() => toggle("education")}>
        {data.education.map((ed, i) => (
          <ItemCard
            key={ed.id}
            title={mdPlain(ed.degree)}
            {...rowProps("education", ed, i, data.education)}
            onDelete={() => askDelete(`"${ed.degree || "this entry"}"`, () => listRemove("education", ed.id))}
          >
            <Field label="Degree or title"><Text value={ed.degree} onChange={(e) => listSet("education", ed.id, { degree: e.target.value })} placeholder="Bachelor of Science in Computer Science (BSCS)" /></Field>
            <Field label="Institute"><Text value={ed.institute} onChange={(e) => listSet("education", ed.id, { institute: e.target.value })} placeholder="University of Engineering and Technology Lahore (UET)" /></Field>
            <Field label="Duration"><Text value={ed.duration} onChange={(e) => listSet("education", ed.id, { duration: e.target.value })} placeholder="2017 - 2021" /></Field>
          </ItemCard>
        ))}
        <Btn variant="outline" onClick={() => listAdd("education", { degree: "", institute: "", duration: "" })} className="w-full"><Plus size={14} /> Add education</Btn>
      </Accordion>

      {/* Projects */}
      <Accordion title="Key projects" count={data.projects.length} open={!!openSections.projects} onToggle={() => toggle("projects")}>
        {data.projects.map((p, i) => (
          <ItemCard
            key={p.id}
            title={mdPlain(p.name)}
            {...rowProps("projects", p, i, data.projects)}
            onDelete={() => askDelete(`"${p.name || "this project"}"`, () => listRemove("projects", p.id))}
          >
            <Field label="Project name"><Text value={p.name} onChange={(e) => listSet("projects", p.id, { name: e.target.value })} placeholder="Mejo (mymejo.com)" /></Field>
            <Field label="Role" hint="Printed in grey italics after the project name."><Text value={p.role} onChange={(e) => listSet("projects", p.id, { role: e.target.value })} placeholder="Full Stack Developer" /></Field>
            <Field label="Short description" hint="Printed in grey italics on the same line as the project name, next to the role.">
              <Text value={p.description} onChange={(e) => listSet("projects", p.id, { description: e.target.value })} placeholder="Digital health companion for patients and families" />
            </Field>
            <Field label="Bullet points" hint={`One bullet per line. ${MD_HINT}`}>
              <Area rows={6} value={arrToLines(p.bullets)} onChange={(e) => listSet("projects", p.id, { bullets: linesToArr(e.target.value) })} placeholder={"Built the Visual Narrative feature...\nImplemented React-based video rendering..."} />
            </Field>
            <Field label="Stack" hint="Optional. Printed as a final Stack bullet.">
              <Text value={p.stack} onChange={(e) => listSet("projects", p.id, { stack: e.target.value })} placeholder="React.js, Node.js, PostgreSQL, ffmpeg, AWS" />
            </Field>
          </ItemCard>
        ))}
        <Btn variant="outline" onClick={() => listAdd("projects", { name: "", role: "", description: "", bullets: [], stack: "" })} className="w-full"><Plus size={14} /> Add project</Btn>
      </Accordion>

      {/* Layout */}
      <Accordion title="Page layout" open={!!openSections.layout} onToggle={() => toggle("layout")}>
        <Field label="Header alignment">
          <div className="flex gap-2">
            {["left", "center"].map((v) => (
              <button
                key={v}
                onClick={() => setSetting("headerAlign", v)}
                className="flex-1 rounded-md border px-3 py-1.5 text-sm capitalize"
                style={{
                  borderColor: data.settings.headerAlign === v ? C.accent : "#D6D3D1",
                  background: data.settings.headerAlign === v ? C.accentSoft : "#fff",
                  color: data.settings.headerAlign === v ? C.accent : "#57534E",
                }}
              >
                {v}
              </button>
            ))}
          </div>
        </Field>
        <Field label={`Text size (${Math.round(data.settings.fontScale * 100)}%)`} hint="Nudge this down to pull a CV back onto fewer pages.">
          <input
            type="range" min="0.85" max="1.15" step="0.01"
            value={data.settings.fontScale}
            onChange={(e) => setSetting("fontScale", parseFloat(e.target.value))}
            className="w-full accent-teal-800"
          />
        </Field>
        <Field
          label={`Section spacing (${Math.round(data.settings.sectionGap * 100)}%)`}
          hint="The gap above every section heading, so Professional Summary, Technical Skills and the rest breathe more or less."
        >
          <input
            type="range" min="0.4" max="2.5" step="0.05"
            value={data.settings.sectionGap}
            onChange={(e) => setSetting("sectionGap", parseFloat(e.target.value))}
            className="w-full accent-teal-800"
          />
        </Field>
        <Field label="Technical skills layout" hint={SKILL_STYLES.find(([v]) => v === data.settings.skillsStyle)?.[2]}>
          <Select value={data.settings.skillsStyle} onChange={(e) => setSetting("skillsStyle", e.target.value)}>
            {SKILL_STYLES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
        </Field>
      </Accordion>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  JSON panel                                                         */
/* ------------------------------------------------------------------ */

function JsonPanel({ fileRef, handleFile, jsonText, setJsonText, applyImport, setImportReport, onGuide, onSample, onExport, report }) {
  const [drag, setDrag] = useState(false);

  const pasteImport = () => {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (e) {
      setImportReport({ ok: false, warnings: [], errors: [`That is not valid JSON. ${e.message}`] });
      return;
    }
    applyImport(parsed);
  };

  return (
    <div className="p-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handleFile(e.dataTransfer.files?.[0]); }}
        className="rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors"
        style={{ borderColor: drag ? C.accent : "#D6D3D1", background: drag ? C.accentSoft : "#FAFAF9" }}
      >
        <Upload size={22} className="mx-auto mb-2" style={{ color: C.accent }} />
        <p className="text-sm font-medium text-stone-800">Drop a CV JSON file here</p>
        <p className="text-xs text-stone-500 mt-1 mb-3">The file is checked against the schema before anything is replaced.</p>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ""; }}
        />
        <Btn variant="primary" onClick={() => fileRef.current?.click()}>Choose file</Btn>
      </div>

      {report && (
        <div
          className="mt-4 rounded-lg border px-3 py-2.5 text-xs"
          style={{
            borderColor: report.ok ? "#A7C4C4" : "#FCA5A5",
            background: report.ok ? C.accentSoft : "#FEF2F2",
          }}
        >
          <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: report.ok ? C.accent : C.danger }}>
            {report.ok ? <Check size={13} /> : <AlertTriangle size={13} />}
            {report.ok ? "Imported successfully" : "Import blocked"}
          </div>
          {report.errors.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-red-800">
              {report.errors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          )}
          {report.warnings.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-amber-800 mt-1">
              {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          {report.ok && report.warnings.length === 0 && (
            <p className="text-stone-600">All sections were populated. Switch to Manual to keep editing.</p>
          )}
        </div>
      )}

      <div className="mt-5">
        <h4 className="text-xs font-semibold tracking-wide text-stone-600 mb-2">Or paste JSON</h4>
        <Area rows={7} value={jsonText} onChange={(e) => setJsonText(e.target.value)} placeholder='{ "personal": { "name": "..." } }' />
        <Btn variant="outline" onClick={pasteImport} disabled={!jsonText.trim()} className="mt-2 w-full">
          <Upload size={14} /> Import pasted JSON
        </Btn>
      </div>

      <div className="mt-6 pt-4 border-t border-stone-200 space-y-2">
        <Btn variant="outline" onClick={onGuide} className="w-full justify-start"><Info size={14} /> View JSON format guide</Btn>
        <Btn variant="outline" onClick={onSample} className="w-full justify-start"><Download size={14} /> Download sample JSON</Btn>
        <Btn variant="outline" onClick={onExport} className="w-full justify-start"><FileJson size={14} /> Export current CV as JSON</Btn>
      </div>
    </div>
  );
}
