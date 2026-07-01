import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import type { UserProfile } from '@/types';
import { loadProfile, resetAll } from '@/lib/story-engine';
import { cancelPremium, purchasePremium, PREMIUM_PRICE_LABEL } from '@/lib/premium';
import { STYLE_LABELS } from '@/lib/styles';
import {
  fetchProviders,
  getSelectedProvider,
  setSelectedProvider,
  type AiProvider,
} from '@/lib/providers';
import { colors, spacing, typography } from '@/lib/theme';

export default function SettingsScreen() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [defaultProvider, setDefaultProvider] = useState('');
  const [selectedProvider, setSelected] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadProfile().then((p) => {
        if (active) setProfile(p);
      });
      void fetchProviders().then((list) => {
        if (!active) return;
        setProviders(list.providers);
        setDefaultProvider(list.defaultProvider);
      });
      void getSelectedProvider().then((id) => {
        if (active) setSelected(id);
      });
      return () => {
        active = false;
      };
    }, []),
  );

  // 실제 사용될 제공자 id (사용자 선택 우선, 없으면 서버 기본값)
  const activeProvider = selectedProvider ?? defaultProvider;

  const chooseProvider = (id: string) => {
    setSelected(id);
    void setSelectedProvider(id);
  };

  const confirmReset = () => {
    Alert.alert('데이터 초기화', '프로필과 모든 회차 기록이 삭제됩니다.', [
      { text: '취소', style: 'cancel' },
      {
        text: '초기화',
        style: 'destructive',
        onPress: () => {
          void resetAll().then(() => setProfile(null));
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>설정</Text>

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>프로필</Text>
        <View style={styles.card}>
          <Text style={styles.cardText}>
            {profile ? profile.name : '아직 회귀하지 않았습니다'}
          </Text>
          <Text style={styles.cardMeta}>
            {profile?.isPremium ? '프리미엄 회귀자 ✦' : '무료 플랜'}
            {profile ? ` · ${STYLE_LABELS[profile.style] ?? '한국 웹소설식'}` : ''}
          </Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>구독</Text>
        <View style={styles.card}>
          <Text style={styles.cardText}>프리미엄 — {PREMIUM_PRICE_LABEL}</Text>
          <Text style={styles.cardMeta}>
            AI 실시간 생성 · 10화+ · 모험 선택지 · 소설 내보내기 · 광고 제거 · 회귀
            무제한
          </Text>
          {profile?.isPremium ? (
            <Pressable
              style={styles.premiumOutlineButton}
              onPress={() => {
                Alert.alert('구독 해지', '프리미엄 혜택이 즉시 중단됩니다.', [
                  { text: '취소', style: 'cancel' },
                  {
                    text: '해지',
                    style: 'destructive',
                    onPress: () => {
                      void cancelPremium().then((r) => setProfile(r.profile));
                    },
                  },
                ]);
              }}
            >
              <Text style={styles.premiumOutlineText}>구독 해지</Text>
            </Pressable>
          ) : (
            <Pressable
              style={styles.premiumButton}
              onPress={() => {
                if (!profile) {
                  Alert.alert('알림', '먼저 온보딩에서 회귀를 시작해 주세요.');
                  return;
                }
                Alert.alert(
                  '프리미엄 구독',
                  `${PREMIUM_PRICE_LABEL} — 결제를 진행할까요?\n(개발 빌드에서는 모의 결제로 처리됩니다)`,
                  [
                    { text: '취소', style: 'cancel' },
                    {
                      text: '구독',
                      onPress: () => {
                        void purchasePremium().then((r) => {
                          if (r.success) {
                            setProfile(r.profile);
                            Alert.alert(
                              '✦ 프리미엄 활성화',
                              'AI 실시간 생성과 모험 선택지가 열렸습니다.',
                            );
                          }
                        });
                      },
                    },
                  ],
                );
              }}
            >
              <Text style={styles.premiumButtonText}>구독하기</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>AI 모델</Text>
        {providers.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardMeta}>
              연결된 AI가 없습니다. 서버에 제공자 API 키(OpenAI·Grok·Gemma 등)를
              설정하면 여기서 선택할 수 있습니다.
            </Text>
          </View>
        ) : (
          providers.map((p) => {
            const isActive = p.id === activeProvider;
            return (
              <Pressable
                key={p.id}
                style={[styles.providerCard, isActive && styles.providerCardActive]}
                onPress={() => chooseProvider(p.id)}
              >
                <View style={styles.providerHeader}>
                  <Text style={styles.cardText}>{p.label}</Text>
                  <View style={styles.providerBadges}>
                    <Text style={p.isLocal ? styles.localBadge : styles.onlineBadge}>
                      {p.isLocal ? '로컬' : '온라인'}
                    </Text>
                    {isActive && <Text style={styles.activeBadge}>사용 중</Text>}
                  </View>
                </View>
                <Text style={styles.cardMeta}>
                  {p.description} · {p.model}
                </Text>
              </Pressable>
            );
          })
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>데이터</Text>
        <Pressable style={[styles.card, styles.dangerCard]} onPress={confirmReset}>
          <Text style={styles.dangerText}>모든 데이터 초기화</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, padding: spacing.lg },
  title: { ...typography.title, marginBottom: spacing.lg },
  section: { marginBottom: spacing.lg },
  sectionLabel: {
    color: colors.textFaint,
    fontSize: 13,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.md,
    gap: spacing.xs,
  },
  cardText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  cardMeta: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  premiumButton: {
    backgroundColor: colors.gold,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  premiumButtonText: { color: '#0A0A0A', fontWeight: '700', fontSize: 15 },
  premiumOutlineButton: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  premiumOutlineText: { color: colors.textMuted, fontWeight: '600', fontSize: 15 },
  dangerCard: { borderColor: colors.danger },
  dangerText: { color: colors.danger, fontSize: 15, fontWeight: '600' },
  providerCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.md,
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  providerCardActive: { borderColor: colors.gold },
  providerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  providerBadges: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center' },
  onlineBadge: {
    color: colors.textMuted,
    fontSize: 11,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  localBadge: {
    color: colors.gold,
    fontSize: 11,
    borderWidth: 1,
    borderColor: colors.goldDim,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  activeBadge: {
    color: '#0A0A0A',
    backgroundColor: colors.gold,
    fontSize: 11,
    fontWeight: '700',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
});
