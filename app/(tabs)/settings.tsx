import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import type { UserProfile } from '@/types';
import { loadProfile, resetAll } from '@/lib/story-engine';
import { cancelPremium, purchasePremium, PREMIUM_PRICE_LABEL } from '@/lib/premium';
import { STYLE_LABELS } from '@/lib/styles';
import {
  getAllConfigs,
  getSelectedProvider,
  isDirectReady,
  PROVIDER_CATALOG,
  saveProviderConfig,
  setSelectedProvider,
  testConnection,
  toEffective,
  type ProviderConfig,
} from '@/lib/providers';
import { colors, spacing, typography } from '@/lib/theme';

interface TestState {
  loading: boolean;
  result: { ok: boolean; message: string } | null;
}

export default function SettingsScreen() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [configs, setConfigs] = useState<Record<string, ProviderConfig>>({});
  // 현재 편집 중인(펼쳐진) 제공자의 입력 필드
  const [keyInput, setKeyInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [test, setTest] = useState<TestState>({ loading: false, result: null });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadProfile().then((p) => active && setProfile(p));
      void getAllConfigs().then((c) => active && setConfigs(c));
      void getSelectedProvider().then((id) => active && setSelectedId(id));
      return () => {
        active = false;
      };
    }, []),
  );

  const openEditor = (id: string) => {
    setSelectedId(id);
    void setSelectedProvider(id);
    const cfg = configs[id] ?? {};
    setKeyInput(cfg.apiKey ?? '');
    setUrlInput(cfg.baseUrl ?? '');
    setModelInput(cfg.model ?? '');
    setTest({ loading: false, result: null });
  };

  const persist = async (patch: ProviderConfig) => {
    if (!selectedId) return;
    await saveProviderConfig(selectedId, patch);
    setConfigs(await getAllConfigs());
  };

  const runTest = async () => {
    const cat = PROVIDER_CATALOG.find((p) => p.id === selectedId);
    if (!cat) return;
    setTest({ loading: true, result: null });
    const eff = toEffective(cat, {
      apiKey: keyInput,
      baseUrl: urlInput,
      model: modelInput,
    });
    const result = await testConnection(eff);
    setTest({ loading: false, result });
  };

  const confirmReset = () => {
    Alert.alert('데이터 초기화', '프로필과 모든 회차 기록이 삭제됩니다.', [
      { text: '취소', style: 'cancel' },
      {
        text: '초기화',
        style: 'destructive',
        onPress: () => void resetAll().then(() => setProfile(null)),
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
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
                      onPress: () =>
                        void cancelPremium().then((r) => setProfile(r.profile)),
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
                        onPress: () =>
                          void purchasePremium().then((r) => {
                            if (r.success) {
                              setProfile(r.profile);
                              Alert.alert(
                                '✦ 프리미엄 활성화',
                                'AI 실시간 생성과 모험 선택지가 열렸습니다.',
                              );
                            }
                          }),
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
          <Text style={styles.sectionHint}>
            API 키를 입력하거나 로컬 AI를 연결하면 서버 없이 바로 실시간 생성을 쓸 수
            있습니다. 키·주소는 이 기기에만 저장됩니다.
          </Text>
          {PROVIDER_CATALOG.map((p) => {
            const cfg = configs[p.id] ?? {};
            const eff = toEffective(p, cfg);
            const ready = isDirectReady(eff);
            const isOpen = selectedId === p.id;
            return (
              <View
                key={p.id}
                style={[styles.providerCard, isOpen && styles.providerCardActive]}
              >
                <Pressable style={styles.providerHeader} onPress={() => openEditor(p.id)}>
                  <View style={styles.providerTitleWrap}>
                    <Text style={styles.cardText}>{p.label}</Text>
                    <Text style={styles.cardMeta}>{p.description}</Text>
                  </View>
                  <View style={styles.providerBadges}>
                    <Text style={p.isLocal ? styles.localBadge : styles.onlineBadge}>
                      {p.isLocal ? '로컬' : '온라인'}
                    </Text>
                    {ready ? (
                      <Text style={styles.readyBadge}>사용 가능</Text>
                    ) : (
                      <Text style={styles.needKeyBadge}>키 필요</Text>
                    )}
                  </View>
                </Pressable>

                {isOpen && (
                  <View style={styles.editor}>
                    {p.requiresKey && (
                      <View style={styles.field}>
                        <View style={styles.fieldLabelRow}>
                          <Text style={styles.fieldLabel}>API 키</Text>
                          {p.keyUrl && (
                            <Pressable onPress={() => void Linking.openURL(p.keyUrl!)}>
                              <Text style={styles.linkText}>키 발급하기 ↗</Text>
                            </Pressable>
                          )}
                        </View>
                        <TextInput
                          style={styles.input}
                          value={keyInput}
                          onChangeText={setKeyInput}
                          onEndEditing={() => void persist({ apiKey: keyInput })}
                          placeholder="sk-..."
                          placeholderTextColor={colors.textFaint}
                          secureTextEntry
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                      </View>
                    )}

                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>
                        서버 주소{p.isLocal ? '' : ' (선택)'}
                      </Text>
                      <TextInput
                        style={styles.input}
                        value={urlInput}
                        onChangeText={setUrlInput}
                        onEndEditing={() => void persist({ baseUrl: urlInput })}
                        placeholder={p.defaultBaseUrl}
                        placeholderTextColor={colors.textFaint}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="url"
                      />
                    </View>

                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>모델 (선택)</Text>
                      <TextInput
                        style={styles.input}
                        value={modelInput}
                        onChangeText={setModelInput}
                        onEndEditing={() => void persist({ model: modelInput })}
                        placeholder={p.defaultModel}
                        placeholderTextColor={colors.textFaint}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </View>

                    <View style={styles.editorActions}>
                      <Pressable
                        style={styles.testButton}
                        disabled={test.loading}
                        onPress={() => void runTest()}
                      >
                        {test.loading ? (
                          <ActivityIndicator color={colors.text} size="small" />
                        ) : (
                          <Text style={styles.testButtonText}>연결 테스트</Text>
                        )}
                      </Pressable>
                      {test.result && (
                        <Text
                          style={test.result.ok ? styles.testOk : styles.testFail}
                        >
                          {test.result.message}
                        </Text>
                      )}
                    </View>
                    {p.isLocal && (
                      <Text style={styles.localHint}>
                        실기기에서는 localhost 대신 PC의 LAN IP(예:
                        http://192.168.0.5:{p.id === 'ollama' ? '11434' : '1234'}/v1)를
                        입력하세요.
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>데이터</Text>
          <Pressable style={[styles.card, styles.dangerCard]} onPress={confirmReset}>
            <Text style={styles.dangerText}>모든 데이터 초기화</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xl },
  title: { ...typography.title, marginBottom: spacing.lg },
  section: { marginBottom: spacing.lg },
  sectionLabel: {
    color: colors.textFaint,
    fontSize: 13,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  sectionHint: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: spacing.md,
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
    marginBottom: spacing.sm,
  },
  providerCardActive: { borderColor: colors.gold },
  providerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  providerTitleWrap: { flex: 1, gap: 2 },
  providerBadges: { alignItems: 'flex-end', gap: spacing.xs },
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
  readyBadge: {
    color: '#0A0A0A',
    backgroundColor: colors.gold,
    fontSize: 11,
    fontWeight: '700',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  needKeyBadge: {
    color: colors.textFaint,
    fontSize: 11,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  editor: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.md,
  },
  field: { gap: spacing.xs },
  fieldLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fieldLabel: { color: colors.textMuted, fontSize: 13 },
  linkText: { color: colors.gold, fontSize: 13 },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 14,
  },
  editorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  testButton: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    minWidth: 96,
    alignItems: 'center',
  },
  testButtonText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  testOk: { color: colors.gold, fontSize: 13, flex: 1 },
  testFail: { color: colors.danger, fontSize: 13, flex: 1 },
  localHint: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
});
