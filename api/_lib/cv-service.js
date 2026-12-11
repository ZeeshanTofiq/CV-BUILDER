import { randomUUID } from "node:crypto";
import * as db from "./db.js";
import { EMPTY_DATA, normalizeCV, validateCV } from "../../shared/cv-document.js";
import { CV_TEMPLATES, DEFAULT_TEMPLATE_ID, isCustomLayoutId, isLayoutId, isTemplateId } from "../../shared/cv-templates.js";

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const id = () => randomUUID().replaceAll("-", "");
const missingCv = () => new AppError(404, "That CV could not be found.");

export async function getCv(userId, cvId) {
  const cv = await db.loadTemplate(userId, cvId);
  if (!cv) throw missingCv();
  return cv;
}

export async function createCv(userId, { name, folderId, data, numberedName, makeActive, importing = false }) {
  let document = data;
  let warnings = [];
  if (importing) {
    const report = validateCV(data);
    if (report.errors.length) throw new AppError(400, report.errors.join(" "));
    warnings = report.warnings;
    document = normalizeCV(data);
  }
  document ??= structuredClone(EMPTY_DATA);
  const problem = db.validateDoc({ data: document, name, folderId });
  if (problem) throw new AppError(400, problem);
  const created = await db.createTemplate(userId, {
    id: id(), name: name?.trim() || (numberedName ? null : "Untitled CV"),
    folderId, data: document, makeActive,
  });
  if (!created) throw new AppError(404, "That folder could not be found.");
  return { ...created, ...(importing ? { warnings } : {}) };
}

export async function duplicateCv(userId, { cvId, name, makeActive }) {
  const copy = await db.copyTemplate(userId, { fromId: cvId, id: id(), name: name?.trim() || "Untitled CV", makeActive });
  if (!copy) throw missingCv();
  return copy;
}

export async function saveCv(userId, cvId, input) {
  const problem = db.validateDoc(input);
  if (problem) throw new AppError(400, problem);
  if (input.expectedUpdatedAt !== undefined &&
      (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0)) {
    throw new AppError(400, "Use the CV version returned by the last read.");
  }
  if (input.folderId != null && !(await db.loadFolder(userId, input.folderId))) {
    throw new AppError(404, "That folder could not be found.");
  }
  const updatedAt = await db.saveTemplate(userId, cvId, input);
  if (updatedAt !== null) return { ok: true, id: cvId, updatedAt };
  await getCv(userId, cvId);
  if (input.folderId != null && !(await db.loadFolder(userId, input.folderId))) {
    throw new AppError(404, "That folder could not be found.");
  }
  const layoutId = input.data.settings?.templateId;
  if (layoutId && !isTemplateId(layoutId)) await getLayout(userId, layoutId);
  throw new AppError(409, "This CV changed since it was opened. Read the latest version and try again.");
}

export async function changeCv(userId, cvId, change, expectedUpdatedAt) {
  const current = await getCv(userId, cvId);
  if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== current.updatedAt) {
    throw new AppError(409, "This CV changed since it was opened. Read the latest version and try again.");
  }
  return saveCv(userId, cvId, { ...change(current), expectedUpdatedAt: current.updatedAt });
}

export async function deleteCv(userId, cvId) {
  if (!(await db.deleteTemplate(userId, cvId))) throw missingCv();
  return { ok: true, id: cvId };
}

export async function changeLibrary(userId, change) {
  const problem = db.validateLibraryChange(change);
  if (problem) throw new AppError(400, problem);
  if (!(await db.updateLibrary(userId, change))) throw new AppError(404, "That CV or folder could not be found.");
  return { ok: true, id: change.id };
}

export async function listLayouts(userId) {
  const { layouts, defaultId } = await db.loadLayouts(userId);
  return {
    layouts: [
      ...CV_TEMPLATES.map((template) => ({ ...template, preset: template.id, custom: false })),
      ...layouts.map((layout) => ({ ...layout, custom: true })),
    ],
    defaultId,
  };
}

export async function getLayout(userId, layoutId) {
  const builtIn = CV_TEMPLATES.find((layout) => layout.id === layoutId);
  if (builtIn) return { ...builtIn, preset: builtIn.id, custom: false };
  if (isCustomLayoutId(layoutId)) {
    const layout = (await db.loadLayouts(userId)).layouts.find((item) => item.id === layoutId);
    if (layout) return { ...layout, custom: true };
  }
  throw new AppError(404, "That template could not be found.");
}

export async function writeLayout(userId, input, layoutId) {
  const create = layoutId === undefined;
  if (!create && !isCustomLayoutId(layoutId)) throw new AppError(403, "Only custom templates can be edited.");
  const current = create ? {} : await getLayout(userId, layoutId);
  const layout = {
    name: input.name ?? current.name,
    description: input.description ?? current.description ?? "",
    preset: input.preset ?? current.preset,
    palette: input.palette === null ? null : { ...current.palette, ...input.palette },
  };
  if (!layout.name?.trim() || layout.name.length > 100 || !isTemplateId(layout.preset)) {
    throw new AppError(400, "Choose a name and a built-in layout for the custom template.");
  }
  layout.name = layout.name.trim();
  if (layout.palette?.accent) {
    const color = layout.palette.accent;
    const linear = (channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    if (!/^#[a-f\d]{6}$/i.test(color)) throw new AppError(400, "Use a six-digit hex accent color.");
    const [red, green, blue] = color.slice(1).match(/../g).map((part) => linear(parseInt(part, 16) / 255));
    if (1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05) < 4.5) {
      throw new AppError(400, "Choose a darker accent color for readable text on white.");
    }
  }
  const key = layoutId ?? `custom-${id()}`;
  if (!(await db.storeLayout(userId, key, layout, create))) throw new AppError(404, "That template could not be found.");
  return { id: key, ...layout, custom: true };
}

export async function deleteLayout(userId, layoutId) {
  if (!isCustomLayoutId(layoutId)) throw new AppError(403, "Only custom templates can be deleted.");
  if (!(await db.removeLayout(userId, layoutId))) throw new AppError(404, "That template could not be found.");
  return { ok: true, id: layoutId, replacementId: DEFAULT_TEMPLATE_ID };
}

export async function chooseDefaultLayout(userId, layoutId) {
  if (!isLayoutId(layoutId) || !(await db.setDefaultLayout(userId, layoutId))) {
    throw new AppError(404, "That template could not be found.");
  }
  return { defaultId: layoutId };
}
