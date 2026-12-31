import type {
  AdminConfigView,
  AdminMcpStatusResponse,
  AdminProviderView,
  CompactionThresholdId,
  ContextMode,
  ModelDescriptor,
  ProviderId,
  ReasoningEffort,
} from '../types/contract';
import { apiRequest } from './client';

export function getAdminConfig(): Promise<AdminConfigView> {
  return apiRequest<AdminConfigView>('/api/admin/config');
}

export function patchAdminConfig(input: {
  defaultModelKey?: string;
  reasoningEffort?: ReasoningEffort;
  contextMode?: ContextMode;
  compactionThreshold?: CompactionThresholdId;
}): Promise<AdminConfigView> {
  return apiRequest<AdminConfigView>('/api/admin/config', {
    method: 'PATCH',
    body: input,
  });
}

export function putAdminProvider(
  providerId: ProviderId,
  input: {
    apiKey?: string | null;
    baseUrl?: string;
    models?: ModelDescriptor[];
  },
): Promise<{ provider: AdminProviderView }> {
  return apiRequest<{ provider: AdminProviderView }>(`/api/admin/providers/${encodeURIComponent(providerId)}`, {
    method: 'PUT',
    body: input,
  });
}

export function deleteAdminProviderKey(providerId: ProviderId): Promise<{ provider: AdminProviderView }> {
  return apiRequest<{ provider: AdminProviderView }>(
    `/api/admin/providers/${encodeURIComponent(providerId)}/key`,
    {
      method: 'DELETE',
    },
  );
}

export function getAdminMcpStatus(): Promise<AdminMcpStatusResponse> {
  return apiRequest<AdminMcpStatusResponse>('/api/admin/mcp/status');
}
