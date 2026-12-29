import { Redirect, Tabs } from 'expo-router';
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/Providers';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const colors = {
  primary: '#166534',
  primaryLight: '#dcfce7',
  background: '#f8fafc',
  surface: '#fff',
  text: '#1e293b',
  textSecondary: '#64748b',
  border: '#e2e8f0',
  danger: '#dc2626',
  warning: '#f59e0b',
  info: '#3b82f6',
};

function TabBarIcon({ color, size, name }: { focused: boolean; color: NonNullable<React.ComponentProps<typeof Ionicons>['color']>; size: number; name: IconName }) {
  return <Ionicons name={name} size={size} color={color} />;
}

export default function TabsLayout() {
  const { user } = useAuth();
  if (!user) return <Redirect href="/(auth)/login" />;

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface, borderBottomWidth: 0, elevation: 0 },
        headerTitleStyle: { fontWeight: '600', color: colors.text },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingBottom: 8,
          height: 64,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'home' : 'home-outline'} />,
        }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: 'Inventory',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'cube' : 'cube-outline'} />,
        }}
      />
      <Tabs.Screen
        name="receiving"
        options={{
          title: 'Receiving',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'cube' : 'cube-outline'} />,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Orders',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'clipboard' : 'clipboard-outline'} />,
        }}
      />
      <Tabs.Screen
        name="shipments"
        options={{
          title: 'Shipments',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'car' : 'car-outline'} />,
        }}
      />
      <Tabs.Screen
        name="replenishment"
        options={{
          title: 'Replenish',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'refresh' : 'refresh-outline'} />,
        }}
      />
      <Tabs.Screen
        name="scanner"
        options={{
          title: 'Scanner',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'qr-code' : 'qr-code-outline'} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused, color, size }) => <TabBarIcon focused={focused} color={typeof color === 'number' || color == null ? colors.primary : color} size={size} name={focused ? 'person' : 'person-outline'} />,
        }}
      />
    </Tabs>
  );
}