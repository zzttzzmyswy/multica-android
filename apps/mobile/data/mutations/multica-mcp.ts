/**
 * Multica MCP OAuth 2.1 grant & static fallback token mutations.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  AuthorizeMcpOAuthRequest,
  CreatePersonalAccessTokenRequest,
  McpOAuthGrant,
} from "@multica/core/types";
import { api } from "@/data/api";
import { multicaMcpKeys } from "@/data/queries/multica-mcp";
import { tokenKeys } from "@/data/queries/tokens";

export function useRevokeMcpOAuthGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeMcpOAuthGrant(id),
    onSuccess: (_data, id) => {
      qc.setQueryData<McpOAuthGrant[]>(multicaMcpKeys.grants(), (old) =>
        old ? old.filter((g) => g.id !== id) : old,
      );
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: multicaMcpKeys.grants() });
    },
  });
}

export function useCreateMcpStaticToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePersonalAccessTokenRequest) =>
      api.createPersonalAccessToken(body),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: tokenKeys.all() });
    },
  });
}

export function useRevokeMcpStaticToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokePersonalAccessToken(id),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: tokenKeys.all() });
    },
  });
}

export function useAuthorizeMcpOAuth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AuthorizeMcpOAuthRequest) => api.authorizeMcpOAuth(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: multicaMcpKeys.grants() });
    },
  });
}
