import React from "react";
import "./cv-templates.css";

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

export const DocStyles = () => (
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

export function PrintFrame({ children }) {
  return (
    <table className="print-frame">
      <thead><tr><td><div className="print-gutter" /></td></tr></thead>
      <tbody><tr><td>{children}</td></tr></tbody>
      <tfoot><tr><td><div className="print-gutter" /></td></tr></tfoot>
    </table>
  );
}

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

function SkillsBlock({ rows, style, grouped, inSidebar }) {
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
  if (inSidebar || (style === "columns" && grouped)) {
    return (
      <dl className={style === "ruled" ? "cv-skill-groups cv-skill-groups--ruled" : "cv-skill-groups"}>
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
  meridian: { main: ["summary", "experience", "skills", "projects", "education", "ai"], roleFirst: true },
  studio: { main: ["summary", "projects", "experience", "ai"], sidebar: ["skills", "education"], roleFirst: true },
  monograph: { main: ["summary", "experience", "education", "projects", "skills", "ai"], roleFirst: true },
};

export function CVDocument({ data, design, flowSidebarInPrint = false }) {
  const { personal: p, summary, settings } = data;
  const align = settings.headerAlign;
  const contactBits = [p.email, p.phone, p.location].filter(Boolean);

  const templateId = design?.preset ?? settings.templateId;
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
        <SkillsBlock rows={data.skills} style={settings.skillsStyle} grouped={layout.groupSkills} inSidebar={layout.sidebar?.includes("skills")} />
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
    <div className={`cv-root cv-${templateId}${flowSidebarInPrint ? " cv-print-flow" : ""}${design?.palette?.accent ? " cv-custom-accent" : ""}`}
      style={{ "--fs": settings.fontScale, "--gap": settings.sectionGap, "--cv-custom-accent": design?.palette?.accent }}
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
            {p.portfolio && <div className="cv-contact">Portfolio: <a href={mdHref(p.portfolio)}>{p.portfolio}</a></div>}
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
