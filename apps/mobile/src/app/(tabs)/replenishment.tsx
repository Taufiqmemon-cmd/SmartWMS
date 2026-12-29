import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useApi } from '../../context/Providers';
import { SelectField } from '../../components/SelectField';
import { assertResponseOk } from '../../lib/http';

interface Warehouse {
  id: string;
  name: string;
  code: string;
}

interface Recommendation {
  product: { id: string; name: string; sku: string; unit: string };
  warehouse: Warehouse | null;
  supplier: { name: string; code: string } | null;
  availableQuantity: string;
  minimumStock: string;
  recommendedQuantity: string;
  status: string;
}

export default function ReplenishmentScreen() {
  const { apiFetch, apiFetchAll } = useApi();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWarehouses = useCallback(async () => {
    const response = await apiFetch('/warehouses');
    await assertResponseOk(response, 'Failed to load warehouses');
    setWarehouses(await response.json() as Warehouse[]);
  }, [apiFetch]);

  const loadRecommendations = useCallback(async () => {
    setError(null);
    try {
      const path = `/replenishment${warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : ''}`;
      setRecommendations(await apiFetchAll<Recommendation>(path));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to load replenishment recommendations');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [apiFetchAll, warehouseId]);

  useEffect(() => {
    void loadWarehouses().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Failed to load warehouses'));
  }, [loadWarehouses]);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Replenishment</Text>
      <SelectField
        label="All warehouses"
        value={warehouseId}
        onChange={setWarehouseId}
        options={[
          { label: 'All warehouses', value: '' },
          ...warehouses.map((warehouse) => ({
            label: `${warehouse.name} (${warehouse.code})`,
            value: warehouse.id,
          })),
        ]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && recommendations.length === 0 ? (
        <View style={styles.loading}><ActivityIndicator size="large" color="#166534" /></View>
      ) : (
        <FlatList
          data={recommendations}
          keyExtractor={(item) => `${item.product.id}-${item.warehouse?.id ?? 'all'}`}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void loadRecommendations(); }} />}
          ListEmptyComponent={<Text style={styles.empty}>No replenishment recommendations</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.product}>{item.product.name}</Text>
              <Text style={styles.meta}>{item.product.sku} · {item.product.unit}</Text>
              <Text style={styles.meta}>{item.warehouse ? `${item.warehouse.name} (${item.warehouse.code})` : 'All warehouses'}</Text>
              <Text style={styles.meta}>Supplier: {item.supplier?.name ?? 'Not available'}</Text>
              <Text style={styles.stock}>Available {item.availableQuantity} / Minimum {item.minimumStock}</Text>
              <Text style={styles.recommended}>Suggested: {item.recommendedQuantity} {item.product.unit}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#f8fafc', flex: 1, padding: 16 },
  title: { color: '#1e293b', fontSize: 22, fontWeight: '700', marginBottom: 12 },
  card: { backgroundColor: '#fff', borderColor: '#e2e8f0', borderRadius: 12, borderWidth: 1, marginTop: 10, padding: 14 },
  product: { color: '#1e293b', fontSize: 16, fontWeight: '700' },
  meta: { color: '#64748b', fontSize: 13, marginTop: 4 },
  stock: { color: '#1e293b', fontSize: 14, marginTop: 10 },
  recommended: { color: '#166534', fontSize: 14, fontWeight: '700', marginTop: 4 },
  error: { color: '#b91c1c', marginTop: 10 },
  empty: { color: '#64748b', padding: 24, textAlign: 'center' },
  loading: { alignItems: 'center', flex: 1, justifyContent: 'center' },
});
