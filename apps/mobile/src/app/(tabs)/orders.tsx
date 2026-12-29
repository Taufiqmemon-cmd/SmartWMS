import React, { useState, useEffect, useCallback } from 'react';
import { formatDateIST, formatDateTimeIST } from '@smartwms/shared-utils';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, RefreshControl, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { useApi } from '../../context/Providers';
import { Ionicons } from '@expo/vector-icons';
import { SelectField } from '../../components/SelectField';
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

type OrderKind = 'purchase' | 'sales';

interface OrderItem {
  id: string;
  product: { name: string; sku: string; unit: string };
  quantity: string | number;
  unitCost?: string | number;
  unitPrice?: string | number;
  receivedQuantity?: string | number;
  shippedQuantity?: string | number;
}

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  supplier?: { name: string };
  customer?: { name: string };
  warehouse: { name: string };
  items: OrderItem[];
}

export default function OrdersScreen() {
  const { apiFetch } = useApi();
  const [kind, setKind] = useState<OrderKind>('purchase');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const loadData = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20', ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const response = await apiFetch(`/orders?kind=${kind}&${params}`);
      await assertResponseOk(response, 'Failed to load orders');
      const data = await response.json();
      setOrders((current) => page === 1 ? data.data || [] : [...current, ...(data.data || [])]);
      setPageCount(data.pageCount || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load orders');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [kind, page, search, status, apiFetch]);

  useEffect(() => { void loadData(); }, [loadData]);

  const statusColors: Record<string, string> = {
    DRAFT: colors.textSecondary,
    SUBMITTED: colors.info,
    CONFIRMED: colors.primary,
    PARTIALLY_RECEIVED: colors.warning,
    RECEIVED: colors.primary,
    PARTIALLY_SHIPPED: colors.warning,
    SHIPPED: colors.primary,
    CANCELLED: colors.danger,
  };

  const renderItem = ({ item }: { item: Order }) => (
    <TouchableOpacity style={styles.item} onPress={() => setSelectedOrder(item)} activeOpacity={0.8}>
      <View style={styles.itemHeader}>
        <Text style={styles.orderNumber}>{item.orderNumber}</Text>
        <View style={[styles.statusBadge, { backgroundColor: `${statusColors[item.status] || colors.textSecondary}20` }]}>
          <Text style={[styles.statusText, { color: statusColors[item.status] || colors.textSecondary }]}>{item.status.replace('_', ' ')}</Text>
        </View>
      </View>
      <View style={styles.itemDetails}>
        <Text style={styles.partyName}>{kind === 'purchase' ? item.supplier?.name : item.customer?.name}</Text>
        <Text style={styles.warehouse}>{item.warehouse.name}</Text>
        <Text style={styles.date}>{formatDateIST(item.createdAt)}</Text>
        <Text style={styles.itemCount}>{item.items.length} lines · {item.items.reduce((sum, i) => sum + Number(i.quantity), 0)} units</Text>
      </View>
    </TouchableOpacity>
  );

  if (loading && orders.length === 0) {
    return <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Orders</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={() => { setRefreshing(true); loadData(true); }} disabled={refreshing}>
          <Ionicons name={refreshing ? 'refresh-circle' : 'refresh-outline'} size={24} color={colors.primary} spin={refreshing} />
        </TouchableOpacity>
      </View>

      {error && <View style={styles.errorBanner}><Text style={styles.errorText}>{error}</Text></View>}

      <View style={styles.segmentContainer}>
        <TouchableOpacity style={[styles.segmentButton, kind === 'purchase' && styles.segmentActive]} onPress={() => { setKind('purchase'); setStatus(''); setSearch(''); setPage(1); }}>
          <Text style={[styles.segmentText, kind === 'purchase' && styles.segmentTextActive]}>Purchase</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.segmentButton, kind === 'sales' && styles.segmentActive]} onPress={() => { setKind('sales'); setStatus(''); setSearch(''); setPage(1); }}>
          <Text style={[styles.segmentText, kind === 'sales' && styles.segmentTextActive]}>Sales</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchBar}>
        <TextInput style={styles.searchInput} placeholder={`Search ${kind} orders...`} value={search} onChangeText={(value) => { setSearch(value); setPage(1); }} onSubmitEditing={() => { setPage(1); void loadData(); }} />
      </View>

      <SelectField
        label="All statuses"
        value={status}
        onChange={(value) => { setStatus(value); setPage(1); }}
        options={[
          { label: 'All statuses', value: '' },
          ...(kind === 'purchase'
            ? ['DRAFT', 'SUBMITTED', 'CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED']
            : ['DRAFT', 'CONFIRMED', 'PARTIALLY_SHIPPED', 'SHIPPED', 'CANCELLED']
          ).map((value) => ({ label: value.replace('_', ' '), value })),
        ]}
      />

      <FlatList
        data={orders}
        renderItem={renderItem}
        keyExtractor={item => item.id}
        ListEmptyComponent={!loading ? <View style={styles.emptyState}><Ionicons name="clipboard-outline" size={48} color={colors.textSecondary} /><Text style={styles.emptyText}>No {kind} orders found</Text></View> : undefined}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(true); }} colors={[colors.primary]} />}
        onEndReached={() => { if (page < pageCount) setPage(p => p + 1); }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={styles.listContent}
      />

      {selectedOrder && (
        <Modal visible={!!selectedOrder} animationType="slide" transparent={true} onRequestClose={() => setSelectedOrder(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay} keyboardVerticalOffset={0}>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{selectedOrder.orderNumber}</Text>
                <TouchableOpacity onPress={() => setSelectedOrder(null)} style={styles.closeButton}><Ionicons name="close" size={24} color={colors.textSecondary} /></TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={styles.modalContent}>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Type</Text><Text style={styles.detailValue}>{kind === 'purchase' ? 'Purchase Order' : 'Sales Order'}</Text></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Status</Text><View style={[styles.statusBadge, { backgroundColor: `${statusColors[selectedOrder.status] || colors.textSecondary}20` }]}><Text style={[styles.statusText, { color: statusColors[selectedOrder.status] || colors.textSecondary }]}>{selectedOrder.status.replace('_', ' ')}</Text></View></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>{kind === 'purchase' ? 'Supplier' : 'Customer'}</Text><Text style={styles.detailValue}>{kind === 'purchase' ? selectedOrder.supplier?.name : selectedOrder.customer?.name}</Text></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Warehouse</Text><Text style={styles.detailValue}>{selectedOrder.warehouse.name}</Text></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Created</Text><Text style={styles.detailValue}>{formatDateTimeIST(selectedOrder.createdAt)}</Text></View>
                <Text style={styles.sectionTitle}>Items</Text>
                {selectedOrder.items.map((line) => (
                  <View key={line.id} style={styles.lineItem}>
                    <View style={styles.lineLeft}>
                      <Text style={styles.lineProduct}>{line.product.name}</Text>
                      <Text style={styles.lineSku}>{line.product.sku} · {line.product.unit}</Text>
                    </View>
                    <View style={styles.lineRight}>
                      <Text style={styles.lineQty}>Qty: {line.quantity}</Text>
                      {kind === 'purchase' && line.receivedQuantity !== undefined && <Text style={styles.lineSub}>Received: {line.receivedQuantity}</Text>}
                      {kind === 'sales' && line.shippedQuantity !== undefined && <Text style={styles.lineSub}>Shipped: {line.shippedQuantity}</Text>}
                      {(kind === 'purchase' ? line.unitCost : line.unitPrice) !== undefined && <Text style={styles.lineCost}>₹{Number(kind === 'purchase' ? line.unitCost : line.unitPrice).toFixed(2)}/unit</Text>}
                    </View>
                  </View>
                ))}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  refreshButton: { padding: 8 },
  errorBanner: { backgroundColor: '#fef2f2', padding: 12, margin: 16, borderRadius: 8, borderWidth: 1, borderColor: '#fecaca' },
  errorText: { color: colors.danger, fontSize: 14 },
  segmentContainer: { flexDirection: 'row', backgroundColor: colors.surface, padding: 4, marginHorizontal: 16, marginTop: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  segmentButton: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 8 },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  segmentTextActive: { color: '#fff' },
  searchBar: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.surface },
  searchInput: { backgroundColor: colors.background, borderRadius: 10, padding: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border },
  item: { backgroundColor: colors.surface, padding: 16, marginHorizontal: 16, marginTop: 8, borderRadius: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  orderNumber: { fontSize: 16, fontWeight: '700', color: colors.text },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  statusText: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  itemDetails: { marginBottom: 8 },
  partyName: { fontSize: 14, fontWeight: '500', color: colors.text },
  warehouse: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  date: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  itemCount: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  listContent: { paddingBottom: 20 },
  emptyState: { alignItems: 'center', padding: 40 },
  emptyText: { fontSize: 16, fontWeight: '600', color: colors.text, marginTop: 12 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 16 },
  modalContainer: { backgroundColor: colors.surface, borderRadius: 16, maxHeight: '90%', width: '100%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: 18, fontWeight: '600', color: colors.text },
  closeButton: { padding: 4 },
  modalContent: { padding: 16 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  detailLabel: { fontSize: 13, color: colors.textSecondary },
  detailValue: { fontSize: 13, fontWeight: '600', color: colors.text },
  sectionTitle: { fontSize: 15, fontWeight: '600', color: colors.text, marginTop: 12, marginBottom: 8 },
  lineItem: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  lineLeft: { flex: 1 },
  lineProduct: { fontSize: 14, fontWeight: '500', color: colors.text },
  lineSku: { fontSize: 12, color: colors.textSecondary },
  lineRight: { alignItems: 'flex-end' },
  lineQty: { fontSize: 13, fontWeight: '600', color: colors.text },
  lineSub: { fontSize: 12, color: colors.textSecondary },
  lineCost: { fontSize: 12, color: colors.textSecondary },
});