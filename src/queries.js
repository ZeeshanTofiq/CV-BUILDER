import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const keys = {
  current: ["current-cv"],
  library: ["library"],
  folder: (id) => ["library", "folder", id],
  search: (term) => ["library", "search", term],
  template: (id) => ["template", id],
};

export function useWorkspace(api, enabled = true) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.current,
    enabled,
    queryFn: async () => {
      const result = await api.fetchCurrent();
      if (result.active) qc.setQueryData(keys.template(result.active.id), result.active);
      return result;
    },
    staleTime: Infinity,
  });
}

export function useLibraryFolder(api, id, enabled = true) {
  return useQuery({
    queryKey: keys.folder(id),
    enabled,
    queryFn: ({ signal }) => api.fetchFolder(id, signal),
  });
}

export function useLibrarySearch(api, term) {
  return useQuery({
    queryKey: keys.search(term),
    queryFn: ({ signal }) => api.searchLibrary(term, signal),
    enabled: Boolean(term),
  });
}

export function useWorkspaceActions(api) {
  const qc = useQueryClient();
  const refreshLibrary = () => {
    return qc.invalidateQueries({ queryKey: keys.library });
  };

  const readTemplate = useCallback(
    (id) => qc.fetchQuery({ queryKey: keys.template(id), queryFn: () => api.fetchTemplate(id) }),
    [api, qc],
  );

  const rememberTemplate = useCallback((doc) => {
    qc.setQueryData(keys.template(doc.id), doc);
    qc.setQueryData(keys.current, { active: doc, activeId: doc.id });
  }, [qc]);

  const structure = useMutation({ mutationFn: api.saveStructure });

  const library = useMutation({
    mutationFn: api.changeLibrary,
    onSuccess: (_res, change) => {
      // Cached documents also carry metadata, which may have changed.
      const key = change.action.endsWith("-cv") ? keys.template(change.id) : ["template"];
      void qc.invalidateQueries({ queryKey: key });
      return refreshLibrary();
    },
  });

  const saveDoc = useMutation({
    mutationFn: ({ id, data }) => api.saveTemplate(id, { data }),
    onSuccess: (res, vars) => {
      qc.setQueryData(keys.template(vars.id), (prev) =>
        prev && { ...prev, data: vars.data, updatedAt: res.updatedAt },
      );
      refreshLibrary();
    },
  });

  const create = useMutation({
    mutationFn: api.createTemplate,
    onSuccess: (meta, vars) => {
      const doc = { ...meta, data: vars.data };
      qc.setQueryData(keys.template(meta.id), doc);
      if (vars.makeActive) rememberTemplate(doc);
      refreshLibrary();
    },
  });

  const duplicate = useMutation({
    mutationFn: api.duplicateTemplate,
    onSuccess: refreshLibrary,
  });

  const remove = useMutation({
    mutationFn: api.deleteTemplate,
    onSuccess: (_res, id) => {
      qc.removeQueries({ queryKey: keys.template(id) });
      refreshLibrary();
    },
  });

  return {
    readTemplate,
    rememberTemplate,
    saveStructure: structure.mutateAsync,
    changeLibrary: library.mutateAsync,
    saveDoc: saveDoc.mutateAsync,
    createTemplate: create.mutateAsync,
    duplicateTemplate: duplicate.mutateAsync,
    deleteTemplate: remove.mutateAsync,
  };
}
