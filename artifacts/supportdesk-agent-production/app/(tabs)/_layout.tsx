import React from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { getMobileModuleAccess, type MobileModuleAccess } from '@/lib/sales-api';

// IMPORTANT: iOS 26 uses NativeTabs for native tabs with liquid glass support.
// NativeTabs intentionally does NOT use custom design tokens — liquid glass
// is a system-level appearance provided by iOS and cannot be overridden.
// Custom brand colors are applied only on the ClassicTabLayout path (older iOS / Android / web).
function NativeTabLayout({ access }: { access: MobileModuleAccess }) {
  return (
    <NativeTabs>
      {access.hasSalesDeskAccess ? (
        <NativeTabs.Trigger name="sales">
          <NativeTabs.Trigger.Icon sf={{ default: 'chart.bar', selected: 'chart.bar.fill' }} />
          <NativeTabs.Trigger.Label>Sales CRM</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ) : null}
      {access.isManager || !access.hasSalesDeskAccess ? (
        <>
          <NativeTabs.Trigger name="index">
            <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} />
            <NativeTabs.Trigger.Label>My queue</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="create-ticket">
            <NativeTabs.Trigger.Icon sf={{ default: 'plus.circle', selected: 'plus.circle.fill' }} />
            <NativeTabs.Trigger.Label>Create ticket</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="job-cards">
            <NativeTabs.Trigger.Icon sf={{ default: 'wrench.and.screwdriver', selected: 'wrench.and.screwdriver.fill' }} />
            <NativeTabs.Trigger.Label>Job Cards</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="stock">
            <NativeTabs.Trigger.Icon sf={{ default: 'shippingbox', selected: 'shippingbox.fill' }} />
            <NativeTabs.Trigger.Label>Stock</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        </>
      ) : null}
    </NativeTabs>
  );
}

function ClassicTabLayout({ access }: { access: MobileModuleAccess }) {
  const colors = useColors();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const isIOS = Platform.OS === 'ios';
  const isWeb = Platform.OS === 'web';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        headerShown: true,
        headerTitleStyle: {
          fontFamily: 'Inter_700Bold',
          color: colors.foreground,
        },
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        tabBarStyle: {
          position: 'absolute',
          backgroundColor: isIOS ? 'transparent' : colors.background,
          borderTopWidth: isWeb ? 1 : 0,
          borderTopColor: colors.border,
          elevation: 0,
          ...(isWeb ? { height: 84 } : {}),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView
              intensity={100}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
          ) : isWeb ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.background },
              ]}
            />
          ) : null,
      }}
    >
      {access.hasSalesDeskAccess ? (
        <Tabs.Screen
          name="sales"
          options={{
            title: 'Sales CRM',
            headerShown: false,
            tabBarIcon: ({ color }) => <Feather name="bar-chart-2" size={22} color={color} />,
          }}
        />
      ) : null}
      {access.isManager || !access.hasSalesDeskAccess ? (
        <>
          <Tabs.Screen
            name="index"
            options={{
              title: 'My queue',
              tabBarIcon: ({ color }) =>
                isIOS ? (
                  <SymbolView name="house" tintColor={color} size={24} />
                ) : (
                  <Feather name="home" size={22} color={color} />
                ),
            }}
          />
          <Tabs.Screen
            name="create-ticket"
            options={{
              title: 'Create ticket',
              headerShown: false,
              tabBarIcon: ({ color }) => <Feather name="plus-circle" size={22} color={color} />,
            }}
          />
          <Tabs.Screen
            name="job-cards"
            options={{
              title: 'Job Cards',
              headerShown: false,
              tabBarIcon: ({ color }) => <Feather name="tool" size={22} color={color} />,
            }}
          />
          <Tabs.Screen
            name="stock"
            options={{
              title: 'Stock',
              tabBarIcon: ({ color }) => <Feather name="archive" size={22} color={color} />,
            }}
          />
        </>
      ) : null}
    </Tabs>
  );
}

export default function TabLayout() {
  const [access, setAccess] = useState<MobileModuleAccess | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);

  const checkAccess = useCallback(async () => {
    setAccessError(null);
    setAccess(null);
    try {
      setAccess(await getMobileModuleAccess());
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to verify account access.';
      console.error('Unable to verify mobile module access:', error);
      setAccessError(message);
    }
  }, []);

  useEffect(() => {
    void checkAccess();
  }, [checkAccess]);

  if (accessError) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <Text style={{ fontFamily: 'Inter_700Bold', fontSize: 17, textAlign: 'center' }}>Unable to verify your account</Text>
        <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', marginTop: 8 }}>{accessError}</Text>
        <Pressable onPress={() => void checkAccess()} style={{ padding: 12, marginTop: 10 }}>
          <Text style={{ fontFamily: 'Inter_600SemiBold', color: '#1769E0' }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (access === null) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator /></View>;
  }
  if (isLiquidGlassAvailable()) {
    return <NativeTabLayout access={access} />;
  }
  return <ClassicTabLayout access={access} />;
}
