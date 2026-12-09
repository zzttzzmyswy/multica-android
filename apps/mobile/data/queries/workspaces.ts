import { queryOptions } from "@tanstack/react-query";
import { api } from "@/data/api";
import { getDisplayBaseUrl } from "@/data/server-config";
import { writeSessionSnapshot } from "@/data/disk-cache";

export const workspaceListOptions = () =>
  queryOptions({
    queryKey: ["workspaces"] as const,
    queryFn: async ({ signal }) => {
      const workspaces = await api.listWorkspaces({ signal });
      const baseUrl = getDisplayBaseUrl();
      if (baseUrl && workspaces.length > 0) {
        writeSessionSnapshot(baseUrl, { workspaces });
      }
      return workspaces;
    },
  });
