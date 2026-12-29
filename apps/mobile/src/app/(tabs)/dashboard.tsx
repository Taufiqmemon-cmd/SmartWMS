import React, { useState, useEffect } from 'react';
import { formatDateIST, formatDateTimeIST } from '@smartwms/shared-utils';
import { View, Text, ScrollView, RefreshControl, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useApi } from '../../context/Providers';
import { Ionicons } from '@expo/vector-icons';
import { assertResponseOk } from '../../lib/http';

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

interface DashboardData {
  totalProducts: number;
  warehouses: number;
  totalUnits: string;
  availableUnits: string;
  reservedUnits: string;
  pendingOrders: number;
  inventoryHealth: { healthy: number; lowStock: number; outOfStock: number; total: number };
  lowStockProducts: Array<{ id: string; name: string; sku: string; unit: string; available: number; minimum: number }>;
  movementTrend: Array<{ date: string; label: string; inbound: number; outbound: number }>;
  recentMovements: Array<{ id: string; type: string; quantity: string | number; reference?: string | null; note?: string | null; createdAt: string; product: { sku: string; name: string; unit: string } }>;
}

export default function DashboardScreen() {
  const { apiFetch } = useApi();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(() => new Date());

  const loadData = async () => {
    try {
      setError(null);
      const response = await apiFetch('/reports/dashboard');
      await assertResponseOk(response, 'Failed to load dashboard');
      const result = await response.json();
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  if (loading && !data) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scrollView}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <View>
            <Text style={styles.welcomeTitle}>Dashboard</Text>
            <Text style={styles.welcomeSubtitle}>Real-time warehouse overview</Text>
            <Text style={styles.welcomeSubtitle}>{formatDateTimeIST(currentTime)}</Text>
          </View>
          <TouchableOpacity style={styles.refreshButton} onPress={onRefresh} disabled={refreshing}>
            <Ionicons name={refreshing ? 'refresh-circle' : 'refresh-outline'} size={24} color={colors.primary} spin={refreshing} />
          </TouchableOpacity>
        </View>

        {error && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity onPress={onRefresh} style={styles.retryButton}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.statsGrid}>
          <StatCard title="Total Products" value={data?.totalProducts ?? 0} icon="cube" color={colors.info} />
          <StatCard title="Warehouses" value={data?.warehouses ?? 0} icon="business" color={colors.primary} />
          <StatCard title="Total Units" value={data?.totalUnits ?? '0'} icon="layers" color={colors.warning} />
          <StatCard title="Available" value={data?.availableUnits ?? '0'} icon="checkmark-circle" color={colors.primary} />
          <StatCard title="Reserved" value={data?.reservedUnits ?? '0'} icon="lock-closed" color={colors.warning} />
          <StatCard title="Pending Orders" value={data?.pendingOrders ?? 0} icon="time" color={colors.danger} />
        </View>

        <SectionTitle title="Inventory Health" />
        <View style={styles.healthCards}>
          <HealthCard label="Healthy" value={data?.inventoryHealth.healthy ?? 0} color="#16a34a" />
          <HealthCard label="Low Stock" value={data?.inventoryHealth.lowStock ?? 0} color="#f59e0b" />
          <HealthCard label="Out of Stock" value={data?.inventoryHealth.outOfStock ?? 0} color="#dc2626" />
        </View>

        {data?.lowStockProducts && data.lowStockProducts.length > 0 && (
          <>
            <SectionTitle title="Low Stock Alerts" />
            <View style={styles.alertList}>
              {data.lowStockProducts.slice(0, 5).map((item) => (
                <AlertItem key={item.id} item={item} />
              ))}
            </View>
          </>
        )}

        <SectionTitle title="Recent Movements" />
        <View style={styles.movementList}>
          {data?.recentMovements?.slice(0, 5).map((movement) => (
            <MovementItem key={movement.id} movement={movement} />
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function StatCard({ title, value, icon, color }: { title: string; value: number | string; icon: React.ComponentProps<typeof Ionicons>['name']; color: string }) {
  return (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: `${color}20` }]}>
        <Ionicons name={icon} size={24} color={color} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statTitle}>{title}</Text>
    </View>
  );
}

function HealthCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={styles.healthCard}>
      <View style={[styles.healthIndicator, { backgroundColor: color }]} />
      <Text style={[styles.healthValue, { color }]}>{value}</Text>
      <Text style={styles.healthLabel}>{label}</Text>
    </View>
  );
}

function AlertItem({ item }: { item: { id: string; name: string; sku: string; unit: string; available: number; minimum: number } }) {
  return (
    <View style={styles.alertItem}>
      <View style={styles.alertInfo}>
        <Text style={styles.alertName}>{item.name}</Text>
        <Text style={styles.alertSku}>{item.sku} · {item.unit}</Text>
      </View>
      <View style={styles.alertStock}>
        <Text style={styles.alertAvailable}>Avail: {item.available}</Text>
        <Text style={styles.alertMinimum}>Min: {item.minimum}</Text>
      </View>
    </View>
  );
}

function MovementItem({ movement }: { movement: { id: string; type: string; quantity: string | number; reference?: string | null; note?: string | null; createdAt: string; product: { sku: string; name: string; unit: string } } }) {
  const typeColors: Record<string, string> = {
    INBOUND: '#16a34a',
    OUTBOUND: '#dc2626',
    TRANSFER: '#3b82f6',
    ADJUSTMENT: '#f59e0b',
    RECEIPT: '#16a34a',
    RETURN: '#8b5cf6',
  };
  const color = typeColors[movement.type] || colors.textSecondary;

  return (
    <View style={styles.movementItem}>
      <View style={[styles.movementTypeDot, { backgroundColor: color }]} />
      <View style={styles.movementDetails}>
        <View style={styles.movementHeader}>
          <Text style={styles.movementProduct}>{movement.product.name}</Text>
          <Text style={styles.movementTime}>{formatDateTimeIST(movement.createdAt)}</Text>
        </View>
        <View style={styles.movementMeta}>
          <Text style={styles.movementSku}>{movement.product.sku} · {movement.product.unit}</Text>
          <Text style={[styles.movementQty, { color }]}>{movement.type} · {movement.quantity} {movement.product.unit}</Text>
        </View>
        {(movement.reference || movement.note) && (
          <Text style={styles.movementRef}>{movement.reference || movement.note}</Text>
        )}
      </View>
    </View>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <Text style={styles.sectionTitle}>{title}</Text>;
}

const styles = StyleSheet.create({
  scrollView: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, paddingBottom: 32 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  welcomeTitle: { fontSize: 24, fontWeight: '700', color: colors.text },
  welcomeSubtitle: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  refreshButton: { padding: 8 },
  errorBanner: {
    backgroundColor: '#fef2f2',
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: { color: colors.danger, fontSize: 14 },
  retryButton: { padding: 4 },
  retryText: { color: colors.danger, fontWeight: '600' },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  statCard: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  statIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  statValue: { fontSize: 20, fontWeight: '700', color: colors.text },
  statTitle: { fontSize: 11, color: colors.textSecondary, textAlign: 'center', marginTop: 2 },
  healthCards: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  healthCard: {
    width: '30%',
    alignItems: 'center',
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  healthIndicator: { width: 8, height: 8, borderRadius: 4, marginBottom: 8 },
  healthValue: { fontSize: 20, fontWeight: '700' },
  healthLabel: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: colors.text, marginBottom: 12, marginTop: 8 },
  alertList: { marginBottom: 20 },
  alertItem: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  alertInfo: { flex: 1 },
  alertName: { fontSize: 15, fontWeight: '600', color: colors.text },
  alertSku: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  alertStock: { alignItems: 'flex-end' },
  alertAvailable: { fontSize: 14, fontWeight: '600', color: colors.warning },
  alertMinimum: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  movementList: { marginBottom: 20 },
  movementItem: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
    flexDirection: 'row',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  movementTypeDot: { width: 10, height: 10, borderRadius: 5, marginRight: 12, marginTop: 4 },
  movementDetails: { flex: 1 },
  movementHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  movementProduct: { fontSize: 15, fontWeight: '600', color: colors.text },
  movementTime: { fontSize: 11, color: colors.textSecondary },
  movementMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  movementSku: { fontSize: 12, color: colors.textSecondary },
  movementQty: { fontSize: 13, fontWeight: '600' },
  movementRef: { fontSize: 11, color: colors.textSecondary, marginTop: 4 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background },
});