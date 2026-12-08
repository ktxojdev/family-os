import type { HomeAssistantEntity } from '@family-os/shared';
import { getDecryptedSetting, getHouseholdSettings } from '../db/database.js';

function getHaConfig(): { baseUrl: string; token: string } {
  const s = getHouseholdSettings();
  const baseUrl = s.homeAssistantUrl.trim().replace(/\/$/, '');
  const token = getDecryptedSetting('ha_token');
  if (!baseUrl || !token) {
    throw new Error('Home Assistant URL and Long-Lived Access Token are not configured');
  }
  return { baseUrl, token };
}

export async function fetchHomeAssistantEntities(): Promise<HomeAssistantEntity[]> {
  const { baseUrl, token } = getHaConfig();
  const res = await fetch(`${baseUrl}/api/states`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new Error(`Home Assistant returned ${res.status}`);
  }
  const states = (await res.json()) as {
    entity_id: string;
    state: string;
    attributes?: Record<string, unknown>;
  }[];

  const allowedDomains = new Set([
    'light',
    'switch',
    'climate',
    'lock',
    'sensor',
    'camera',
    'media_player',
  ]);

  return states
    .map((item) => {
      const domainRaw = item.entity_id.split('.')[0] || 'other';
      const domain = (allowedDomains.has(domainRaw) ? domainRaw : 'other') as HomeAssistantEntity['domain'];
      return {
        entityId: item.entity_id,
        domain,
        friendlyName: String(item.attributes?.friendly_name || item.entity_id),
        state: item.state,
        attributes: item.attributes ?? {},
      };
    })
    .filter((e) => e.domain !== 'other');
}

export async function callHomeAssistantService(params: {
  domain: string;
  service: string;
  entityId: string;
  serviceData?: Record<string, unknown>;
}): Promise<void> {
  const { baseUrl, token } = getHaConfig();
  const res = await fetch(
    `${baseUrl}/api/services/${encodeURIComponent(params.domain)}/${encodeURIComponent(params.service)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        entity_id: params.entityId,
        ...(params.serviceData ?? {}),
      }),
      signal: AbortSignal.timeout(8_000),
    }
  );
  if (!res.ok) {
    throw new Error(`Home Assistant service call failed (${res.status})`);
  }
}

export async function fetchHomeAssistantCameraSnapshot(entityId: string): Promise<{
  buffer: Buffer;
  contentType: string;
}> {
  const { baseUrl, token } = getHaConfig();
  const res = await fetch(`${baseUrl}/api/camera_proxy/${encodeURIComponent(entityId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Camera snapshot failed (${res.status})`);
  const arr = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    contentType: res.headers.get('content-type') || 'image/jpeg',
  };
}
