import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Plus, Trash2, ChevronUp, ChevronDown, ChevronRight, Download, Upload,
  Save, Copy, Pencil, X, AlertTriangle, Info, Printer, FileJson, FileText,
  RotateCcw, Check, Layers, PanelLeft, Eye, Minus, Folder, FolderPlus, LogOut, LoaderCircle,
  ArrowLeft, FolderOpen, MoreVertical,
} from "lucide-react";
import { useWorkspace, useWorkspaceActions } from "./queries.js";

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
  settings: { headerAlign: "left", fontScale: 1, sectionGap: 1, skillsStyle: "columns", accentRule: true },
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

const Section = ({ title, children }) => (
  <section className="cv-sec">
    <h2 className="cv-sec-title">{title}</h2>
    <div className="cv-rule" />
    {children}
  </section>
);

function SkillsBlock({ rows, style }) {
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

function CVDocument({ data }) {
  const { personal: p, summary, settings } = data;
  const align = settings.headerAlign;
  // Location rides the contact line rather than sitting on its own row, so the
  // header stays three lines deep however much of it is filled in.
  const contactBits = [p.email, p.phone, p.location].filter(Boolean);

  return (
    <div className="cv-root" style={{ "--fs": settings.fontScale, "--gap": settings.sectionGap }}>
      <header style={{ textAlign: align }}>
        <h1 className="cv-name">{p.name ? <Md text={p.name} /> : <span className="cv-empty">Your name</span>}</h1>
        {p.title && <div className="cv-title"><Md text={p.title} /></div>}
        {contactBits.length > 0 && <div className="cv-contact"><Md text={contactBits.join(" | ")} /></div>}
        {p.portfolio && (
          <div className="cv-contact">
            Portfolio: <a href={p.portfolio}>{p.portfolio}</a>
          </div>
        )}
      </header>

      {(summary.text || summary.certification) && (
        <Section title="Professional Summary">
          {summary.text && <MdParagraphs text={summary.text} className="cv-para" />}
          {summary.certification && (
            <MdParagraphs text={summary.certification} className="cv-para" lastStyle={{ marginBottom: 0 }} />
          )}
        </Section>
      )}

      {data.skills.length > 0 && (
        <Section title="Technical Skills">
          <SkillsBlock rows={data.skills} style={settings.skillsStyle} />
        </Section>
      )}

      {data.aiDevelopment.length > 0 && (
        <Section title="AI-Augmented Development">
          <ul className="cv-list">
            {data.aiDevelopment.map((a) => (
              <li key={a.id} className="cv-block">
                <span className="cv-ai-head"><Md text={a.heading} /></span>
                {a.paragraph && <div><Md text={a.paragraph} /></div>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {data.experience.length > 0 && (
        <Section title="Professional Experience">
          {data.experience.map((e) => {
            const dates = [e.startDate, e.endDate].filter(Boolean).join(" \u2013 ");
            return (
              <div key={e.id} className="cv-block">
                <div className="cv-entry-head">
                  <Md text={e.company} />
                  {e.role && <span className="cv-meta">{" \u2014 "}<Md text={e.role} /></span>}
                  {dates && <span className="cv-meta">{" | "}<Md text={dates} /></span>}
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
      )}

      {data.education.length > 0 && (
        <Section title="Education">
          {data.education.map((ed) => (
            <div key={ed.id} className="cv-block">
              <div className="cv-entry-head"><Md text={ed.degree} /></div>
              {(ed.institute || ed.duration) && (
                <div><Md text={[ed.institute, ed.duration].filter(Boolean).join(": ")} /></div>
              )}
            </div>
          ))}
        </Section>
      )}

      {data.projects.length > 0 && (
        <Section title="Key Projects">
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
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Small UI primitives                                                */
/* ------------------------------------------------------------------ */

const Btn = ({ variant = "ghost", size = "md", className = "", loading = false, disabled, children, ...rest }) => {
  /* `hidden` and `inline-flex` are both display utilities, and CSS resolves
     them by stylesheet order, not by the order they appear in the attribute.
     Tailwind emits .inline-flex after .hidden, so a baked in inline-flex would
     silently beat any `hidden md:inline-flex` a caller passes and the button
     would never hide. Stand the base display down when the caller is managing
     it. */
  const managesDisplay = /(^|\s)hidden(\s|$)/.test(className);
  const base = `${managesDisplay ? "" : "inline-flex"} items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:opacity-40 disabled:cursor-not-allowed`;
  const sizes = { sm: "text-xs px-2 py-1", md: "text-sm px-3 py-1.5", icon: "p-1.5" };
  const styles = {
    primary: "text-white",
    solid: "bg-stone-900 text-white hover:bg-stone-700",
    outline: "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50",
    ghost: "text-stone-600 hover:bg-stone-100 hover:text-stone-900",
    danger: "text-white",
  };
  const inline =
    variant === "primary" ? { background: C.accent } :
    variant === "danger" ? { background: C.danger } : undefined;
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      // A loading button is disabled, but disabled:opacity-40 would wash the
      // spinner out until it reads as broken rather than working. Inline style
      // beats the class, so put the opacity back and say "wait", not "no".
      style={{ ...inline, ...(loading ? { opacity: 1, cursor: "wait" } : null), ...(rest.style || {}) }}
      className={`${base} ${sizes[size]} ${styles[variant] || styles.ghost} ${className}`}
    >
      {loading && <LoaderCircle size={size === "sm" ? 12 : 14} className="animate-spin shrink-0" />}
      {/* display:contents keeps the flex gap and the label exactly where they
          were, while the button's own icon steps aside for the spinner. The
          button never changes width mid-save. */}
      <span className={loading ? "contents [&>svg]:hidden" : "contents"}>{children}</span>
    </button>
  );
};

const Field = ({ label, hint, children }) => (
  <label className="block mb-3">
    <span className="block text-xs font-semibold tracking-wide text-stone-600 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-stone-400 mt-1">{hint}</span>}
  </label>
);

const inputCls =
  "w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-200";

const Text = (props) => <input type="text" {...props} className={inputCls} />;
const Select = (props) => <select {...props} className={`${inputCls} cursor-pointer`} />;
const Area = ({ rows = 3, ...props }) => <textarea rows={rows} {...props} className={`${inputCls} resize-y leading-relaxed`} />;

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

function Modal({ open, title, onClose, children, wide, full }) {
  useEffect(() => {
    if (!open) return;
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className={`no-print fixed inset-0 z-50 flex ${full ? "" : "items-center justify-center p-4"}`}
      style={{ background: "rgba(28,25,23,.45)" }}
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`bg-white flex flex-col ${
          full
            ? "w-full h-full"
            : `rounded-xl shadow-2xl w-full ${wide ? "max-w-3xl" : "max-w-md"} max-h-[85vh]`
        }`}
      >
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-stone-200">
          <h3 className="text-sm font-semibold text-stone-900 flex-1">{title}</h3>
          <Btn size="icon" onClick={onClose} aria-label="Close"><X size={16} /></Btn>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">{children}</div>
      </div>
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
  "settings": { "headerAlign": "left", "fontScale": 1, "sectionGap": 1, "skillsStyle": "columns" },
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

/* Folders in creation order, then everything that is not in one. A folder is a
   label on a template rather than a container that owns it, so a template
   pointing at a folder that no longer exists simply falls back to loose rather
   than disappearing from the list. The trailing loose group is dropped when it
   is empty and folders exist, so a fully filed workspace has no stray heading. */
function groupTemplates(templates, folders) {
  const buckets = new Map(folders.map((f) => [f.id, []]));
  const loose = [];
  templates.forEach((t) => (buckets.get(t.folderId) || loose).push(t));
  const out = folders.map((f) => ({ folder: f, items: buckets.get(f.id) }));
  if (loose.length || !folders.length) out.push({ folder: null, items: loose });
  return out;
}

/* ------------------------------------------------------------------ */
/*  Folder browser                                                     */
/* ------------------------------------------------------------------ */

/* A touch screen has no hover and no double click, so it gets the convention
   that actually works there: one tap opens, and a tile's actions sit behind a
   button. A mouse gets the desktop convention it already expects from every
   file manager: one click selects and reveals the actions, double click opens. */
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const onChange = (e) => setCoarse(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return coarse;
}

const Skeleton = ({ className = "" }) => (
  <div className={`animate-pulse motion-reduce:animate-none rounded bg-stone-200 ${className}`} />
);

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
      if (e.key !== "Escape") return;
      // Captured and stopped, so the Escape that closes this menu does not also
      // close the modal it may be sitting in.
      e.stopPropagation();
      setOpen(false);
      wrapRef.current?.querySelector("button")?.focus();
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

  return { open, close: () => setOpen(false), up, wrapRef, menuRef, toggle };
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

/* Every folder and every CV carries one of these, so there is a single place to
   look for "what can I do with this", on a mouse and on a touch screen alike.
   Opening is the double click or the tap; this is everything else. */
function TileMenu({ label, items }) {
  const { open, close, up, wrapRef, menuRef, toggle } = useMenu();

  return (
    <div ref={wrapRef} className="absolute right-1 top-1 z-20">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Options for ${label}`}
        className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-300"
      >
        <MoreVertical size={14} />
      </button>

      {open && (
        <div ref={menuRef} role="menu" aria-label={label} className={`absolute right-0 ${up ? "bottom-8" : "top-8"} ${MENU_PANEL}`}>
          <MenuItems items={items} close={close} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Starting a new CV                                                  */
/* ------------------------------------------------------------------ */

/* The + in the header, for a mouse. */
function NewCVMenu({ items, busy }) {
  const { open, close, up, wrapRef, menuRef, toggle } = useMenu({ flipAt: 200 });

  return (
    <div ref={wrapRef} className="relative shrink-0 hidden sm:block">
      <Btn
        variant="outline"
        size="icon"
        onClick={toggle}
        loading={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="New CV"
        title="New CV"
      >
        <Plus size={14} />
      </Btn>

      {open && (
        <div ref={menuRef} role="menu" aria-label="New CV" className={`absolute left-0 ${up ? "bottom-10" : "top-10"} w-56 ${MENU_PANEL}`}>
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

/* The face is a real button, so Enter opens a tile and the focus ring lands
   where it should. Nothing here is selectable: a single click on a mouse does
   nothing at all, because opening is the double click and every other action
   lives in the tile's own menu. */
function Tile({ coarse, label, onOpen, onPrefetch, menu, children }) {
  return (
    <div className="relative rounded-xl border border-stone-200 bg-white text-center transition-colors hover:border-stone-300">
      <button
        type="button"
        aria-label={label}
        onClick={() => { if (coarse) onOpen(); }}
        onDoubleClick={() => { if (!coarse) onOpen(); }}
        onMouseEnter={onPrefetch}
        onFocus={onPrefetch}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onOpen(); } }}
        className="w-full rounded-xl px-2 pt-4 pb-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-300"
      >
        {children}
      </button>
      {menu}
    </div>
  );
}

/* Two levels, deliberately: folders, then the CVs inside one. No nesting, so
   there is never a path to get lost in.

   Nothing here reads a CV document. The tiles are drawn from the index — name,
   folder, when it was last saved — and a document is fetched only when a tile
   is opened, which is what onOpen does and what the skeleton on that tile is
   waiting for. */
function TemplateBrowser({
  folders, templates, activeId, opening, busy,
  onOpen, onPrefetch, onNewFolder, onRenameFolder, onDeleteFolder,
  onRenameTemplate, onDuplicate, onDelete, onMove, onCreate,
}) {
  const coarse = useCoarsePointer();
  const [at, setAt] = useState(null);      // null = the folder grid, else a folder id or "loose"

  const groups = useMemo(() => groupTemplates(templates, folders), [templates, folders]);
  const keyOf = (g) => (g.folder ? g.folder.id : "loose");
  /* Where you are is derived from what still exists, not tracked separately: a
     folder deleted while you were standing inside it simply stops matching, and
     the next render is the grid again. No effect, no correcting pass. */
  const here = groups.find((g) => keyOf(g) === at) ?? null;

  const go = (next) => setAt(next);
  const openHint = coarse ? "Tap to open." : "Double click to open.";

  /* A new CV lands wherever you are standing: in this folder, or unfiled when
     you are looking at the grid. Shown at both levels, so an empty workspace
     is never a dead end. */
  const folderId = here?.folder?.id ?? null;
  const createRow = (
    <div className="mt-auto flex flex-wrap gap-2 border-t border-stone-200 pt-3">
      <Btn variant="outline" loading={busy === "new:current"} onClick={() => onCreate("current", folderId)}>
        <Copy size={14} /> New from current
      </Btn>
      <Btn variant="outline" loading={busy === "new:blank"} onClick={() => onCreate("blank", folderId)}>
        <Plus size={14} /> New blank
      </Btn>
      <Btn variant="outline" loading={busy === "new:example"} onClick={() => onCreate("example", folderId)}>
        <RotateCcw size={14} /> New from example
      </Btn>
    </div>
  );

  const tiles = groups.filter((g) => g.folder || g.items.length);

  const body = !here ? (
    /* ---------------- the folder grid ---------------- */
    <>
      <div className="flex items-center gap-2 mb-3">
        <p className="flex-1 text-[11px] text-stone-500">
          {openHint} Rename, move and delete live behind each tile's options button.
          Folders are labels, not containers: deleting one never deletes the CVs in it.
        </p>
        <Btn variant="outline" size="sm" onClick={onNewFolder}>
          <FolderPlus size={14} /> New folder
        </Btn>
      </div>

      {tiles.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-300 px-3 py-8 text-center text-xs text-stone-400">
          No CVs yet. Create one below.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {tiles.map((g) => {
            const k = keyOf(g);
            const name = g.folder ? g.folder.name : "Unfiled";
            const holdsActive = g.items.some((t) => t.id === activeId);
            return (
              <Tile
                key={k}
                coarse={coarse}
                label={`${name}, ${g.items.length} ${g.items.length === 1 ? "CV" : "CVs"}`}
                onOpen={() => go(k)}
                menu={
                  <TileMenu
                    label={name}
                    items={[
                      { label: "Open", icon: <FolderOpen size={12} />, onClick: () => go(k) },
                      // The unfiled tile is not a real folder, so there is
                      // nothing on it to rename or delete.
                      ...(g.folder ? [
                        { label: "Rename", icon: <Pencil size={12} />, onClick: () => onRenameFolder(g.folder) },
                        { label: "Delete folder", icon: <Trash2 size={12} />, danger: true, onClick: () => onDeleteFolder(g.folder.id) },
                      ] : []),
                    ]}
                  />
                }
              >
                {g.folder
                  ? <Folder size={30} className="mx-auto mb-2" style={{ color: C.accent }} />
                  : <FolderOpen size={30} className="mx-auto mb-2 text-stone-300" />}
                <div className="truncate text-xs font-semibold text-stone-800">{name}</div>
                <div className="text-[11px] text-stone-400 tabular-nums">
                  {g.items.length} {g.items.length === 1 ? "CV" : "CVs"}
                </div>
                {holdsActive && (
                  <span
                    className="mt-1 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                    style={{ background: C.accentSoft, color: C.accent }}
                  >
                    Open now
                  </span>
                )}
              </Tile>
            );
          })}
        </div>
      )}

    </>
  ) : (
    /* ---------------- inside one folder ---------------- */
    <>
      <div className="flex items-center gap-2 mb-3">
        <Btn variant="outline" size="sm" onClick={() => go(null)}>
          <ArrowLeft size={14} /> All folders
        </Btn>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Folder size={13} className="shrink-0 text-stone-400" />
          <span className="truncate text-xs font-semibold text-stone-700">
            {here.folder ? here.folder.name : "Unfiled"}
          </span>
          <span className="shrink-0 text-[11px] text-stone-400 tabular-nums">({here.items.length})</span>
        </div>
      </div>

      {here.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-300 px-3 py-8 text-center text-xs text-stone-400">
          This folder is empty. Create a CV here, or move one in from its tile.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {here.items.map((t) => {
            const isOpen = t.id === activeId;
            const isOpening = opening === t.id;
            return (
              <Tile
                key={t.id}
                coarse={coarse}
                label={`${t.name}. ${openHint}`}
                onOpen={() => onOpen(t.id)}
                onPrefetch={() => onPrefetch(t.id)}
                menu={
                  <TileMenu
                    label={t.name}
                    items={[
                      { label: "Open", icon: <FileText size={12} />, onClick: () => onOpen(t.id) },
                      { label: "Rename", icon: <Pencil size={12} />, onClick: () => onRenameTemplate(t) },
                      {
                        label: busy === `dup:${t.id}` ? "Duplicating..." : "Duplicate",
                        icon: <Copy size={12} />,
                        disabled: busy === `dup:${t.id}`,
                        onClick: () => onDuplicate(t.id),
                      },
                      /* Moving used to be a dropdown inside a row of buttons.
                         Inside a menu the folders are just more menu items,
                         with the one it is already in marked and inert. */
                      { heading: "Move to" },
                      {
                        label: "Unfiled",
                        icon: <FolderOpen size={12} />,
                        checked: !t.folderId,
                        disabled: !t.folderId || busy === `move:${t.id}`,
                        onClick: () => onMove(t.id, ""),
                      },
                      ...folders.map((f) => ({
                        label: f.name,
                        icon: <Folder size={12} />,
                        checked: t.folderId === f.id,
                        disabled: t.folderId === f.id || busy === `move:${t.id}`,
                        onClick: () => onMove(t.id, f.id),
                      })),
                      { divider: true },
                      { label: "Delete", icon: <Trash2 size={12} />, danger: true, onClick: () => onDelete(t.id) },
                    ]}
                  />
                }
              >
                <div className="relative mx-auto mb-2 w-fit">
                  <FileText
                    size={26}
                    className={isOpen ? "" : "text-stone-400"}
                    style={isOpen ? { color: C.accent } : undefined}
                  />
                  {isOpening && (
                    <LoaderCircle size={14} className="absolute -right-2.5 -top-1 animate-spin text-stone-500" />
                  )}
                </div>
                <div className="truncate text-xs font-medium text-stone-900">{t.name}</div>

                {/* The document is on its way. Until it lands there is nothing
                    truthful to put here, so show the shape of it rather than a
                    date that is about to be replaced. */}
                {isOpening ? (
                  <div className="mt-1.5 flex flex-col items-center gap-1" aria-live="polite">
                    <Skeleton className="h-2 w-16" />
                    <Skeleton className="h-2 w-10" />
                    <span className="sr-only">Opening {t.name}</span>
                  </div>
                ) : (
                  <div className="text-[11px] text-stone-400">
                    {isOpen ? "Open now" : `Saved ${new Date(t.updatedAt).toLocaleDateString()}`}
                  </div>
                )}
              </Tile>
            );
          })}
        </div>
      )}

    </>
  );

  /* Full height, so the create row sits at the bottom of a full screen modal
     rather than floating under a short grid. */
  return (
    <div className="flex min-h-full flex-col">
      {body}
      {createRow}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  App                                                                */
/* ------------------------------------------------------------------ */

export default function CVBuilder({ authEmail = "", onSignOut = () => {} }) {
  const [data, setData] = useState(() => normalizeCV(DEFAULT_DATA));
  const [activeId, setActiveId] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const [bootError, setBootError] = useState(null);
  // Which CV is being fetched right now, so its own tile can show a skeleton
  // rather than the whole browser locking up behind one request.
  const [opening, setOpening] = useState(null);

  /* ---------- server state ---------- */
  /* The index and nothing else: folders, CV names, which one is open. A CV
     document is fetched by id when something opens it, and react-query keeps
     every document already seen, so going back to one is free. */
  const { data: ws, isError: indexFailed, error: indexError, refetch: reloadIndex } = useWorkspace();
  const {
    readTemplate, prefetchTemplate, cachedTemplate,
    saveStructure, saveDoc,
    createTemplate: createRemote,
    duplicateTemplate: duplicateRemote,
    deleteTemplate: deleteRemote,
  } = useWorkspaceActions();

  const templates = ws?.templates ?? [];
  const folders = ws?.folders ?? [];
  // There is an editor once a document is in hand, which is what `ready` has
  // always meant here.
  const ready = !!activeId;

  const [tab, setTab] = useState("manual");
  const [openSections, setOpenSections] = useState({ personal: true });
  /* null means "track the container": the preview stays fitted to whatever
     width it has, across a resize or a phone rotation. Zooming in or out pins
     an explicit number, and Fit hands control back. */
  const [zoom, setZoom] = useState(null);
  const [fitZoom, setFitZoom] = useState(0.82);
  const [mobileView, setMobileView] = useState("edit");
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [showGuide, setShowGuide] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showNewCV, setShowNewCV] = useState(false);
  /* Which single write is in flight, as a key the buttons compare against.
     One at a time is the truth here: every one of them ends in the same full
     workspace PUT, so there is nothing to run in parallel. */
  const [busy, setBusy] = useState(null);
  const [naming, setNaming] = useState(null);
  const [nameDraft, setNameDraft] = useState("");
  const [importReport, setImportReport] = useState(null);
  const [jsonText, setJsonText] = useState("");
  const [pageCount, setPageCount] = useState(1);
  const [sheetH, setSheetH] = useState(0);

  const fileRef = useRef(null);
  const pageRef = useRef(null);
  const contentRef = useRef(null);
  const stageRef = useRef(null);

  /* ---------- open whichever CV the index says is open ---------- */
  /* Runs once, when the index lands. The document for the open CV travelled
     with that index and is already in the query cache, so this is normally a
     handover into the editor with no second request; readTemplate is the
     fallback for the case where it is not.

     The one rule here, unchanged: never seed a fresh workspace because a load
     failed. Only a genuinely empty index seeds; anything else stops and offers
     a retry, so an unreachable database can never be written over with an
     empty one. */
  const bootedRef = useRef(false);
  useEffect(() => {
    if (!ws || bootedRef.current) return;
    bootedRef.current = true;

    (async () => {
      if (!ws.templates.length) {
        const seed = normalizeCV(DEFAULT_DATA);
        setData(seed);
        setDirty(false);
        try {
          const meta = await createRemote({
            name: "Full Stack Developer - Main CV",
            folderId: null,
            data: seed,
            makeActive: true,
          });
          setActiveId(meta.id);
        } catch (e) {
          if (e.unauthorized) { onSignOut(); return; }
          // The editor still opens on the seed, but nothing has been stored.
          setActiveId(uid());
          setPersistent(false);
        }
        return;
      }

      const id = ws.templates.some((t) => t.id === ws.activeId) ? ws.activeId : ws.templates[0].id;
      try {
        const doc = cachedTemplate(id) ?? (await readTemplate(id));
        setData(normalizeCV(doc.data));
        setDirty(false);
        setActiveId(id);
      } catch (e) {
        if (e.unauthorized) { onSignOut(); return; }
        bootedRef.current = false;
        setBootError(e.message);
      }
    })();
  }, [ws, cachedTemplate, readTemplate, createRemote, onSignOut]);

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

  /* ---------- persistence ---------- */
  // Callers pass the whole workspace explicitly rather than leaning on the
  // closure, so a stale templates or folders array can never overwrite a fresh
  // one when two updates land in the same tick. The server reconciles what it
  // is given against the tables, so this one call covers create, update and
  // delete in a single transaction.
  const persist = useCallback(async (list, active, folderList) => {
    try {
      await saveStructure({ activeId: active, templates: list, folders: folderList });
      setPersistent(true);
      return true;
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return false; }
      setPersistent(false);
      return false;
    }
  }, [onSignOut, saveStructure]);

  // Wrapped here rather than at the call site because Cmd/Ctrl+S reaches it too
  // and should light the same button up.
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
      const mmToPx = 96 / 25.4;
      const perPage = (297 - 26) * mmToPx;
      setPageCount(Math.max(1, Math.ceil(el.getBoundingClientRect().height / perPage - 0.01)));
      if (pageRef.current) setSheetH(pageRef.current.getBoundingClientRect().height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data, ready]);

  /* ---------- mutation helpers ---------- */
  const mutate = useCallback((fn) => {
    setData((d) => { const next = fn(structuredClone(d)); return next; });
    setDirty(true);
  }, []);

  const setPersonal = (k, v) => mutate((d) => { d.personal[k] = v; return d; });
  const setSummary = (k, v) => mutate((d) => { d.summary[k] = v; return d; });
  const setSetting = (k, v) => mutate((d) => { d.settings[k] = v; return d; });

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
  /* The only place in the app that fetches a CV document. Everything else
     works from the index, which is why the browser can list every CV you own
     without downloading a single one of them. */
  const loadInto = useCallback(async (id) => {
    setOpening(id);
    try {
      const doc = await readTemplate(id);
      setData(normalizeCV(doc.data));
      setDirty(false);
      setActiveId(id);
      setShowTemplates(false);
      // Only the pointer moved, so this sends `{ activeId }` and nothing else:
      // opening a CV does not rewrite the name and position of every other one.
      saveStructure({ activeId: id }).catch(() => setPersistent(false));
      return true;
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return false; }
      flash(e.status === 404 ? "That CV no longer exists." : "Could not open that CV.", "warn");
      return false;
    } finally {
      setOpening(null);
    }
  }, [readTemplate, saveStructure, flash, onSignOut]);

  const openTemplate = (id) => {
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
  const createTemplate = async (name, seed, folderId) => {
    const inherited = folderId !== undefined ? folderId : (templates.find((t) => t.id === activeId)?.folderId ?? null);
    const doc = normalizeCV(seed);
    try {
      const meta = await createRemote({
        name: name.trim() || "Untitled CV",
        folderId: inherited,
        data: doc,
        makeActive: true,
      });
      setData(doc);
      setDirty(false);
      setActiveId(meta.id);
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
  const startNewCV = (kind, folderId) => run(`new:${kind}`, () => createTemplate(
    `CV ${templates.length + 1}`,
    kind === "blank" ? EMPTY_DATA : kind === "example" ? DEFAULT_DATA : data,
    folderId,
  ));

  const newCVItems = (folderId) => [
    { key: "current", label: "New from current", hint: "A copy of the CV you have open", icon: <Copy size={14} />, onClick: () => startNewCV("current", folderId) },
    { key: "blank", label: "New blank", hint: "Nothing filled in yet", icon: <Plus size={14} />, onClick: () => startNewCV("blank", folderId) },
    { key: "example", label: "New from example", hint: "The sample CV, ready to edit", icon: <RotateCcw size={14} />, onClick: () => startNewCV("example", folderId) },
  ];

  const creating = typeof busy === "string" && busy.startsWith("new:");

  /* The copy is made inside the database, so this costs nothing to send and
     works on a CV that has never been opened in this tab. It also leaves you
     where you are: the copy appears beside the original rather than yanking
     the editor onto it. */
  const duplicateTemplate = async (id) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    try {
      await duplicateRemote({ from: id, name: `${t.name} (copy)` });
      setPersistent(true);
      flash(`Copied "${t.name}"`);
    } catch (e) {
      if (e.unauthorized) { onSignOut(); return; }
      setPersistent(false);
      flash("Could not duplicate that CV.", "warn");
    }
  };

  const moveTemplate = async (id, folderId) => {
    const target = folderId || null;
    const list = templates.map((t) => (t.id === id ? { ...t, folderId: target } : t));
    const ok = await persist(list, activeId, folders);
    const f = folders.find((x) => x.id === target);
    if (!ok) return flash("Could not move that CV.", "warn");
    flash(f ? `Moved to "${f.name}"` : "Moved out of folders");
  };

  const deleteTemplate = (id) => {
    const t = templates.find((x) => x.id === id);
    setConfirm({
      title: `Delete "${t?.name}"?`,
      body: "The saved CV data for this template is removed permanently.",
      confirmLabel: "Delete template",
      danger: true,
      onYes: async () => {
        const rest = templates.filter((x) => x.id !== id);
        try {
          await deleteRemote(id);
        } catch (e) {
          if (e.unauthorized) { onSignOut(); return; }
          setPersistent(false);
          flash("Could not delete that CV.", "warn");
          return;
        }
        flash("Template deleted");

        // Deleting the CV you were editing has to land you somewhere: the next
        // one along, or a fresh blank if that was the last one standing.
        if (id === activeId) {
          setDirty(false);
          if (rest.length) await loadInto(rest[0].id);
          else await createTemplate("Untitled CV", EMPTY_DATA, null);
        }
      },
    });
  };

  /* ---------- folders ---------- */
  /* A folder is a label on the template, not a container that owns it, so
     deleting one never takes a CV with it. */
  const deleteFolder = (id) => {
    const f = folders.find((x) => x.id === id);
    const n = templates.filter((t) => t.folderId === id).length;
    setConfirm({
      title: `Delete folder "${f?.name}"?`,
      body: n
        ? `${n} ${n === 1 ? "template moves" : "templates move"} out of folders and stay in your workspace. Only the folder itself is removed.`
        : "The folder is empty, so nothing else changes.",
      confirmLabel: "Delete folder",
      danger: true,
      onYes: async () => {
        const nextFolders = folders.filter((x) => x.id !== id);
        const list = templates.map((t) => (t.folderId === id ? { ...t, folderId: null } : t));
        const ok = await persist(list, activeId, nextFolders);
        flash(ok ? "Folder deleted" : "Could not delete that folder.", ok ? "ok" : "warn");
      },
    });
  };

  /* ---------- naming (templates and folders share one prompt) ---------- */
  const askName = (cfg, current = "") => { setNameDraft(current); setNaming(cfg); };

  const submitName = () => run("name", async () => {
    const name = nameDraft.trim();
    if (!naming || !name) { setNaming(null); return; }
    if (naming.kind === "template") {
      const list = templates.map((t) => (t.id === naming.id ? { ...t, name } : t));
      const ok = await persist(list, activeId, folders);
      flash(ok ? "Renamed" : "Could not rename that CV.", ok ? "ok" : "warn");
    } else if (naming.kind === "folder-new") {
      const next = [...folders, { id: uid(), name, createdAt: Date.now() }];
      const ok = await persist(templates, activeId, next);
      flash(ok ? `Folder "${name}" created` : "Could not create that folder.", ok ? "ok" : "warn");
    } else if (naming.kind === "folder-rename") {
      const next = folders.map((f) => (f.id === naming.id ? { ...f, name } : f));
      const ok = await persist(templates, activeId, next);
      flash(ok ? "Folder renamed" : "Could not rename that folder.", ok ? "ok" : "warn");
    }
    setNaming(null);
  });

  /* ---------- JSON ---------- */
  const applyImport = (raw) => {
    const { errors, warnings } = validateCV(raw);
    if (errors.length) {
      setImportReport({ errors, warnings, ok: false });
      return;
    }
    setData(normalizeCV(raw));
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
    const name = templates.find((t) => t.id === activeId)?.name || data.personal.name;
    downloadJSON(data, `${slug(name)}.json`);
    flash("JSON exported");
  };

  const activeTemplate = templates.find((t) => t.id === activeId);
  const activeName = activeTemplate?.name || "Untitled CV";
  const activeFolder = folders.find((f) => f.id === activeTemplate?.folderId);
  const renameActive = () => askName({ kind: "template", id: activeId, title: "Rename template", label: "Template name" }, activeName);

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
  if (indexFailed || bootError) {
    return (
      <div className="h-screen flex items-center justify-center px-4" style={{ background: C.workspace }}>
        <div className="max-w-sm text-center">
          <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-800 mb-3">
            <AlertTriangle size={18} />
          </div>
          <h1 className="text-sm font-semibold text-stone-900 mb-1">Could not load your workspace</h1>
          <p className="text-xs text-stone-500 mb-4">{indexError?.message || bootError}</p>
          <p className="text-[11px] text-stone-400 mb-5">
            Nothing has been changed. Your saved CVs are still in the database.
          </p>
          <div className="flex justify-center gap-2">
            <Btn variant="primary" onClick={() => { setBootError(null); bootedRef.current = false; reloadIndex(); }}>
              <RotateCcw size={14} /> Try again
            </Btn>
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
    <div className="app-shell h-screen flex flex-col overflow-hidden" style={{ background: C.workspace, color: C.ink }}>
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
          onClick={() => setShowTemplates(true)}
          className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 rounded-md border border-stone-300 px-2 sm:px-2.5 py-1.5 text-sm hover:bg-stone-50 sm:max-w-xs"
        >
          <Layers size={14} className="text-stone-500 shrink-0" />
          {activeFolder && (
            <span className="hidden md:inline shrink-0 text-stone-500 max-w-[9rem] truncate">{activeFolder.name} /</span>
          )}
          <span className="truncate">{activeName}</span>
          {dirty && <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: C.accent }} title="Unsaved changes" />}
          <ChevronDown size={14} className="text-stone-400 shrink-0" />
        </button>

        <Btn size="icon" variant="outline" className="shrink-0" onClick={renameActive} aria-label="Rename this template" title="Rename this template">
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
          className={`no-print w-full lg:w-[420px] xl:w-[460px] shrink-0 min-w-0 bg-white border-r border-stone-200 flex-col ${mobileView === "edit" ? "flex" : "hidden"} lg:flex`}
        >
          <div className="flex border-b border-stone-200 shrink-0">
            {[["manual", "Manual", PanelLeft], ["json", "Upload JSON", FileJson]].map(([k, label, Icon]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium border-b-2 transition-colors"
                style={{
                  borderColor: tab === k ? C.accent : "transparent",
                  color: tab === k ? C.accent : "#78716C",
                }}
              >
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto">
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
        <main className={`preview-scroll flex-1 min-w-0 overflow-auto ${mobileView === "preview" ? "block" : "hidden"} lg:block`}>
          <div className="no-print sticky top-0 z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 bg-white/85 backdrop-blur border-b border-stone-200">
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

          <div ref={stageRef} className="p-3 sm:p-6 lg:p-8 flex justify-center">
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
                          <CVDocument data={data} />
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
            onClick={() => setMobileView(k)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium"
            style={{ color: mobileView === k ? C.accent : "#78716C" }}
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
          className="no-print fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm text-white shadow-lg"
          style={{ background: toast.tone === "warn" ? "#92400E" : C.ink }}
        >
          {toast.tone === "warn" ? <AlertTriangle size={14} /> : <Check size={14} />} {toast.msg}
        </div>
      )}

      {/* ---------- Templates modal ---------- */}
      <Modal open={showTemplates} title="Your CVs" onClose={() => setShowTemplates(false)} full>
        <TemplateBrowser
          folders={folders}
          templates={templates}
          activeId={activeId}
          opening={opening}
          busy={busy}
          onOpen={openTemplate}
          onPrefetch={prefetchTemplate}
          onNewFolder={() => askName({ kind: "folder-new", title: "New folder", label: "Folder name" })}
          onRenameFolder={(f) => askName({ kind: "folder-rename", id: f.id, title: "Rename folder", label: "Folder name" }, f.name)}
          onDeleteFolder={deleteFolder}
          onRenameTemplate={(t) => askName({ kind: "template", id: t.id, title: "Rename template", label: "Template name" }, t.name)}
          onDuplicate={(id) => run(`dup:${id}`, () => duplicateTemplate(id))}
          onDelete={deleteTemplate}
          onMove={(id, folderId) => run(`move:${id}`, () => moveTemplate(id, folderId))}
          onCreate={startNewCV}
        />

        {!persistent && (
          <p className="mt-4 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2">
            The last save did not reach the database, so recent changes exist only in this tab. Press Save to
            retry, and export your CV as JSON before closing if it keeps failing.
          </p>
        )}
      </Modal>

      {/* ---------- Name modal (rename a template, add or rename a folder) ---------- */}
      <Modal open={!!naming} title={naming?.title || ""} onClose={() => setNaming(null)}>
        <Field label={naming?.label || "Name"}>
          <Text
            value={nameDraft}
            autoFocus
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitName()}
            placeholder={naming?.kind === "template" ? "Frontend Developer - UK applications" : "UK applications"}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Btn variant="outline" onClick={() => setNaming(null)} disabled={busy === "name"}>Cancel</Btn>
          <Btn variant="primary" onClick={submitName} loading={busy === "name"} disabled={!nameDraft.trim()}>
            {busy === "name"
              ? (naming?.kind === "folder-new" ? "Creating" : "Saving")
              : (naming?.kind === "folder-new" ? "Create folder" : "Save name")}
          </Btn>
        </div>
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
