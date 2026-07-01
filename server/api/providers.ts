// GET /api/providers — 현재 사용 가능한 AI 제공자 목록.
//
// 클라이언트 설정 화면이 "연결된 AI"만 골라 보여줄 수 있도록,
// API 키가 설정된 온라인 제공자와 로컬 제공자를 반환한다.
// 키 자체는 절대 노출하지 않는다.

import { getDefaultProviderId, listAvailableProviders } from '../lib/providers.js';

export const config = { runtime: 'edge' };

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'GET만 지원합니다.' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const providers = listAvailableProviders().map((p) => ({
    id: p.id,
    label: p.label,
    description: p.description,
    model: p.defaultModel,
    isLocal: p.isLocal,
  }));
  return new Response(
    JSON.stringify({ providers, defaultProvider: getDefaultProviderId() }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}
