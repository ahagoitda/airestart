// AI 제공자 선택 (클라이언트) — 서버가 알려주는 "연결된 AI" 목록을 받아오고,
// 사용자가 고른 제공자를 기기에 저장한다. 실제 API 키는 서버에만 있으므로
// 여기서는 id/이름/모델 같은 표시용 메타데이터만 다룬다.

import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = process.env.EXPO_PUBLIC_API_URL;
const SELECTED_KEY = 'regressor.ai.provider';

export interface AiProvider {
  id: string;
  label: string;
  description: string;
  model: string;
  isLocal: boolean;
}

export interface ProviderList {
  providers: AiProvider[];
  /** 서버 기본 제공자 id (사용자가 따로 고르지 않으면 이걸 쓴다) */
  defaultProvider: string;
}

/** 서버에 설정되어 실제로 사용 가능한 제공자 목록을 가져온다 */
export async function fetchProviders(): Promise<ProviderList> {
  const empty: ProviderList = { providers: [], defaultProvider: '' };
  if (!API_URL) return empty;
  try {
    const res = await fetch(`${API_URL}/providers`);
    if (!res.ok) return empty;
    const data = (await res.json()) as ProviderList;
    return {
      providers: Array.isArray(data.providers) ? data.providers : [],
      defaultProvider: data.defaultProvider ?? '',
    };
  } catch {
    return empty;
  }
}

/** 사용자가 고른 제공자 id (미선택 시 null → 서버 기본값 사용) */
export async function getSelectedProvider(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

/** 제공자 선택 저장 (null이면 선택 해제 → 서버 기본값) */
export async function setSelectedProvider(id: string | null): Promise<void> {
  try {
    if (id) await AsyncStorage.setItem(SELECTED_KEY, id);
    else await AsyncStorage.removeItem(SELECTED_KEY);
  } catch {
    // 저장 실패는 조용히 무시 — 다음 생성 시 서버 기본값으로 동작
  }
}
