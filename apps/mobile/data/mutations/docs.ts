/**
 * TanStack Query mutations for Workspace Docs.
 *
 * Mirrors `packages/core/docs/mutations.ts` from the web reference
 * (`v0.17.4-myswy.1`), adapted to mobile's workspace store, auth store,
 * and global write-failure reporting channel (`WRITE_FAILURE_TITLE_KEY`).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  CreateDocCommentRequest,
  CreateDocFolderRequest,
  CreateDocRequest,
  Doc,
  DocTree,
  DocVisibility,
  ReorderDocTreeRequest,
  UpdateDocRequest,
} from "@multica/core/types";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { docKeys } from "@/data/queries/docs";
import { useWorkspaceStore } from "@/data/workspace-store";
import { canMoveFolder } from "@/lib/docs/tree";
import {
  WRITE_FAILURE_HANDLED_KEY,
  WRITE_FAILURE_TITLE_KEY,
} from "@/lib/write-failure";

function useDocTreeCache() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const update = (fn: (tree: DocTree) => DocTree) =>
    qc.setQueryData<DocTree>(docKeys.tree(wsId), (old) =>
      old ? fn(old) : old,
    );
  return { qc, wsId, update };
}

export function useCreateDoc() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: (data: CreateDocRequest) => api.createDoc(data),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.save" },
    onSuccess: (doc) => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
      qc.setQueryData(docKeys.detail(wsId, doc.id), doc);
      update((tree) => ({
        ...tree,
        docs: [...tree.docs.filter((d) => d.id !== doc.id), doc],
      }));
    },
  });
}

export function useUpdateDoc(options?: { handledByCaller?: boolean }) {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string } & UpdateDocRequest) =>
      api.updateDoc(id, data),
    meta: {
      [WRITE_FAILURE_TITLE_KEY]: "docs.errors.save",
      ...(options?.handledByCaller ? { [WRITE_FAILURE_HANDLED_KEY]: true } : {}),
    },
    onMutate: ({ id, title }) => {
      if (title === undefined) {
        return {
          prevTree: undefined as DocTree | undefined,
          prevDetail: undefined as Doc | undefined,
        };
      }
      const prevTree = qc.getQueryData<DocTree>(docKeys.tree(wsId));
      const prevDetail = qc.getQueryData<Doc>(docKeys.detail(wsId, id));
      update((tree) => ({
        ...tree,
        docs: tree.docs.map((d) => (d.id === id ? { ...d, title } : d)),
      }));
      if (prevDetail) {
        qc.setQueryData<Doc>(docKeys.detail(wsId, id), {
          ...prevDetail,
          title,
        });
      }
      void qc.cancelQueries({ queryKey: docKeys.tree(wsId) });
      void qc.cancelQueries({ queryKey: docKeys.detail(wsId, id) });
      return { prevTree, prevDetail };
    },
    onError: (_err, { id }, ctx) => {
      if (ctx?.prevTree !== undefined) {
        qc.setQueryData(docKeys.tree(wsId), ctx.prevTree);
      }
      if (ctx?.prevDetail !== undefined) {
        qc.setQueryData(docKeys.detail(wsId, id), ctx.prevDetail);
      }
    },
    onSuccess: (doc) => {
      qc.setQueryData<Doc>(docKeys.detail(wsId, doc.id), doc);
      update((tree) => ({
        ...tree,
        docs: tree.docs.map((d) => (d.id === doc.id ? { ...d, ...doc } : d)),
      }));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    },
  });
}

export function useMoveDoc() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: ({
      id,
      folderId,
      visibility,
    }: {
      id: string;
      folderId: string | null;
      visibility?: DocVisibility;
    }) =>
      visibility
        ? api.moveDoc(id, folderId, visibility)
        : api.moveDoc(id, folderId),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.move" },
    onMutate: ({ id, folderId, visibility }) => {
      const prevTree = qc.getQueryData<DocTree>(docKeys.tree(wsId));
      const prevDetail = qc.getQueryData<Doc>(docKeys.detail(wsId, id));
      const visPatch = visibility
        ? {
            visibility,
            ownerId:
              visibility === "private"
                ? (useAuthStore.getState().user?.id ?? null)
                : null,
          }
        : {};
      update((tree) => ({
        ...tree,
        docs: tree.docs.map((d) =>
          d.id === id ? { ...d, folderId, ...visPatch } : d,
        ),
      }));
      if (prevDetail) {
        qc.setQueryData<Doc>(docKeys.detail(wsId, id), {
          ...prevDetail,
          folderId,
          ...visPatch,
        });
      }
      void qc.cancelQueries({ queryKey: docKeys.tree(wsId) });
      void qc.cancelQueries({ queryKey: docKeys.detail(wsId, id) });
      return { prevTree, prevDetail };
    },
    onError: (_err, { id }, ctx) => {
      if (ctx?.prevTree !== undefined) {
        qc.setQueryData(docKeys.tree(wsId), ctx.prevTree);
      }
      if (ctx?.prevDetail !== undefined) {
        qc.setQueryData(docKeys.detail(wsId, id), ctx.prevDetail);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    },
  });
}

export function useDeleteDoc() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: (id: string) => api.deleteDoc(id),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.delete" },
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
      update((tree) => ({
        ...tree,
        docs: tree.docs.filter((d) => d.id !== id),
      }));
      qc.removeQueries({ queryKey: docKeys.detail(wsId, id) });
    },
  });
}

export function useCreateDocFolder() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: (data: CreateDocFolderRequest) => api.createDocFolder(data),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.save" },
    onSuccess: (folder) => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
      update((tree) => ({
        ...tree,
        folders: [...tree.folders.filter((f) => f.id !== folder.id), folder],
      }));
    },
  });
}

export function useRenameDocFolder() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api.renameDocFolder(id, title),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.save" },
    onMutate: ({ id, title }) => {
      const prevTree = qc.getQueryData<DocTree>(docKeys.tree(wsId));
      update((tree) => ({
        ...tree,
        folders: tree.folders.map((f) => (f.id === id ? { ...f, title } : f)),
      }));
      void qc.cancelQueries({ queryKey: docKeys.tree(wsId) });
      return { prevTree };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevTree !== undefined) {
        qc.setQueryData(docKeys.tree(wsId), ctx.prevTree);
      }
    },
    onSuccess: (folder) => {
      update((tree) => ({
        ...tree,
        folders: tree.folders.map((f) => (f.id === folder.id ? folder : f)),
      }));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    },
  });
}

export function useMoveDocFolder() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: ({
      id,
      parentId,
      visibility,
    }: {
      id: string;
      parentId: string | null;
      visibility?: DocVisibility;
    }) =>
      visibility
        ? api.moveDocFolder(id, parentId, visibility)
        : api.moveDocFolder(id, parentId),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.move" },
    onMutate: ({ id, parentId, visibility }) => {
      const prevTree = qc.getQueryData<DocTree>(docKeys.tree(wsId));
      update((tree) => {
        if (!canMoveFolder(tree.folders, id, parentId)) return tree;
        const subtreeIds = new Set([id]);
        if (visibility) {
          let grew = true;
          while (grew) {
            grew = false;
            for (const f of tree.folders) {
              if (
                f.parentId &&
                subtreeIds.has(f.parentId) &&
                !subtreeIds.has(f.id)
              ) {
                subtreeIds.add(f.id);
                grew = true;
              }
            }
          }
        }
        const visPatch = visibility
          ? {
              visibility,
              ownerId:
                visibility === "private"
                  ? (useAuthStore.getState().user?.id ?? null)
                  : null,
            }
          : {};
        return {
          ...tree,
          folders: tree.folders.map((f) => {
            if (f.id === id) return { ...f, parentId, ...visPatch };
            if (visibility && subtreeIds.has(f.id)) return { ...f, ...visPatch };
            return f;
          }),
          docs: visibility
            ? tree.docs.map((d) =>
                d.folderId && subtreeIds.has(d.folderId)
                  ? { ...d, ...visPatch }
                  : d,
              )
            : tree.docs,
        };
      });
      void qc.cancelQueries({ queryKey: docKeys.tree(wsId) });
      return { prevTree };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevTree !== undefined) {
        qc.setQueryData(docKeys.tree(wsId), ctx.prevTree);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    },
  });
}

export function useDeleteDocFolder() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: (id: string) => api.deleteDocFolder(id),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.delete" },
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
      update((tree) => ({
        ...tree,
        folders: tree.folders.filter((f) => f.id !== id),
      }));
    },
  });
}

export function useReorderDocTree() {
  const { qc, wsId, update } = useDocTreeCache();
  return useMutation({
    mutationFn: (req: ReorderDocTreeRequest) => api.reorderDocTree(req),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.errors.reorder" },
    onMutate: (req) => {
      void qc.cancelQueries({ queryKey: docKeys.tree(wsId) });
      const prevTree = qc.getQueryData<DocTree>(docKeys.tree(wsId));
      const rank = new Map(req.orderedIds.map((id, i) => [id, i]));
      const offset = req.orderedIds.length + 1;
      const targetVis = req.visibility ?? "workspace";
      update((tree) => {
        if (req.kind === "folder") {
          return {
            ...tree,
            folders: tree.folders.map((folder) => {
              const pos = rank.get(folder.id);
              if (pos !== undefined) {
                return { ...folder, parentId: req.parentId, position: pos };
              }
              if (
                folder.parentId === req.parentId &&
                (req.parentId !== null || folder.visibility === targetVis) &&
                folder.position != null
              ) {
                return {
                  ...folder,
                  position: Math.max(folder.position, 0) + offset,
                };
              }
              return folder;
            }),
          };
        }
        return {
          ...tree,
          docs: tree.docs.map((doc) => {
            const pos = rank.get(doc.id);
            if (pos !== undefined) {
              return { ...doc, folderId: req.parentId, position: pos };
            }
            if (
              doc.folderId === req.parentId &&
              (req.parentId !== null || doc.visibility === targetVis) &&
              doc.position != null
            ) {
              return {
                ...doc,
                position: Math.max(doc.position, 0) + offset,
              };
            }
            return doc;
          }),
        };
      });
      return { prevTree };
    },
    onError: (_err, _req, ctx) => {
      if (ctx?.prevTree !== undefined) {
        qc.setQueryData(docKeys.tree(wsId), ctx.prevTree);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.all(wsId) });
    },
  });
}

export function useCreateDocComment(docId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (data: CreateDocCommentRequest) =>
      api.createDocComment(docId, data),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.comments.errors.save" },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.comments(wsId, docId) });
      void qc.invalidateQueries({ queryKey: docKeys.tasks(wsId, docId) });
    },
  });
}

export function useSetDocCommentResolved(docId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: ({
      commentId,
      resolved,
    }: {
      commentId: string;
      resolved: boolean;
    }) => api.setDocCommentResolved(docId, commentId, resolved),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.comments.errors.resolve" },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.comments(wsId, docId) });
    },
  });
}

export function useDeleteDocComment(docId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (commentId: string) => api.deleteDocComment(docId, commentId),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.comments.errors.delete" },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.comments(wsId, docId) });
    },
  });
}

export function useCancelDocTaskRun(docId: string) {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  return useMutation({
    mutationFn: (taskId: string) => api.cancelTaskById(taskId),
    meta: { [WRITE_FAILURE_TITLE_KEY]: "docs.comments.errors.cancelRun" },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: docKeys.tasks(wsId, docId) });
    },
  });
}
