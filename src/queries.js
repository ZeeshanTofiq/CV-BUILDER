import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "./api.js";

/* ------------------------------------------------------------------ */
/*  Server state                                                       */
/* ------------------------------------------------------------------ */

/* Two kinds of cached thing, and the split is the whole point:

     ["workspace"]        the index — folders, CV names, which one is open.
                          Small, always loaded.
     ["template", id]     one CV document. Fetched the first time something
                          opens that CV, and served from memory every time
                          after, so reopening a CV you have already looked at
                          costs nothing.

   Nothing here ever asks for every document at once. */

export const keys = {
  workspace: ["workspace"],
  template: (id) => ["template", id],
};

export function useWorkspace() {
  const qc = useQueryClient();

  return useQuery({
    queryKey: keys.workspace,
    queryFn: async () => {
      /* The first load asks for the open CV's document too, because the editor
         is about to render it and a second round trip would be dead time on
         screen. Later refetches do not: by then the document has its own cache
         entry and the index is just names. */
      const cold = !qc.getQueryData(keys.workspace);
      const { active, ...index } = await api.fetchWorkspace({ withActive: cold });
      if (active) qc.setQueryData(keys.template(active.id), active);
      return index;
    },
  });
}

export function useWorkspaceActions() {
  const qc = useQueryClient();

  const patchIndex = useCallback(
    (fn) => qc.setQueryData(keys.workspace, (prev) => (prev ? fn(prev) : prev)),
    [qc],
  );

  /* ---------------- reading a document ---------------- */

  /* fetchQuery answers from the cache when it can and makes exactly one request
     when it cannot, including when two things ask at the same moment. */
  const readTemplate = useCallback(
    (id) => qc.fetchQuery({ queryKey: keys.template(id), queryFn: () => api.fetchTemplate(id) }),
    [qc],
  );

  /* Warms a document before it is asked for — on hover, or on the click that
     selects a tile — so the double click that opens it usually finds it home.
     Failures are ignored on purpose: this is an optimisation, and the real
     open will surface any error properly. */
  const prefetchTemplate = useCallback(
    (id) => { qc.prefetchQuery({ queryKey: keys.template(id), queryFn: () => api.fetchTemplate(id) }); },
    [qc],
  );

  const cachedTemplate = useCallback((id) => qc.getQueryData(keys.template(id)), [qc]);

  /* ---------------- writing ---------------- */

  /* Structure: folders, names, filing, order, active id. Optimistic, because
     these are direct manipulations of things already on screen and waiting for
     the server to agree would make every one of them feel slow. The previous
     index is kept so a failed write puts the grid back as it was. */
  const structure = useMutation({
    mutationFn: api.saveStructure,
    onMutate: async (next) => {
      await qc.cancelQueries({ queryKey: keys.workspace });
      const prev = qc.getQueryData(keys.workspace);
      patchIndex((ws) => ({ ...ws, ...next }));
      return { prev };
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.workspace, ctx.prev);
    },
  });

  /* The open CV's document. Not optimistic: the editor already shows the new
     text, and pretending the save landed would be the one lie that matters. */
  const saveDoc = useMutation({
    mutationFn: ({ id, data, name, folderId }) => api.saveTemplate(id, { data, name, folderId }),
    onSuccess: (res, vars) => {
      qc.setQueryData(keys.template(vars.id), (prev) => ({
        ...(prev || { id: vars.id, name: vars.name ?? "", folderId: vars.folderId ?? null }),
        id: vars.id,
        data: vars.data,
        updatedAt: res.updatedAt,
      }));
      patchIndex((ws) => ({
        ...ws,
        templates: ws.templates.map((t) => (t.id === vars.id ? { ...t, updatedAt: res.updatedAt } : t)),
      }));
    },
  });

  const create = useMutation({
    mutationFn: api.createTemplate,
    onSuccess: (meta, vars) => {
      // The document is already in hand, so seed its cache entry rather than
      // fetching back what we just sent.
      qc.setQueryData(keys.template(meta.id), { ...meta, data: vars.data });
      patchIndex((ws) => ({
        ...ws,
        templates: [...ws.templates, meta],
        activeId: vars.makeActive ? meta.id : ws.activeId,
      }));
    },
  });

  const duplicate = useMutation({
    mutationFn: api.duplicateTemplate,
    onSuccess: (meta, vars) => {
      /* The copy was made server side, so its document was never downloaded.
         If the original happens to be cached the copy is identical, so hand it
         the same document; if not, the copy stays unfetched like any other CV
         nobody has opened. */
      const source = qc.getQueryData(keys.template(vars.from));
      if (source) qc.setQueryData(keys.template(meta.id), { ...meta, data: source.data });
      patchIndex((ws) => ({
        ...ws,
        templates: [...ws.templates, meta],
        activeId: vars.makeActive ? meta.id : ws.activeId,
      }));
    },
  });

  const remove = useMutation({
    mutationFn: (id) => api.deleteTemplate(id),
    onSuccess: (_res, id) => {
      qc.removeQueries({ queryKey: keys.template(id) });
      patchIndex((ws) => ({ ...ws, templates: ws.templates.filter((t) => t.id !== id) }));
    },
  });

  return {
    readTemplate,
    prefetchTemplate,
    cachedTemplate,
    saveStructure: structure.mutateAsync,
    saveDoc: saveDoc.mutateAsync,
    createTemplate: create.mutateAsync,
    duplicateTemplate: duplicate.mutateAsync,
    deleteTemplate: remove.mutateAsync,
  };
}
