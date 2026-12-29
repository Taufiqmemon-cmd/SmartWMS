import React, { useState, useEffect, useCallback } from 'react';
import { formatDateIST, formatDateTimeIST } from '@smartwms/shared-utils';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, RefreshControl, Modal, TextInput, KeyboardAvoidingView, Platform, Alert } from 'react-native';
import { useApi, useAuth } from '../../context/Providers';
import { Ionicons } from '@expo/vector-icons';
import { SelectField } from '../../components/SelectField';
import { assertResponseOk } from '../../lib/http';
import { clearOperationKey, getOperationKey } from '../../lib/idempotency';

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

interface ShipmentItem {
  id: string;
  salesOrderItem: { product: { name: string; sku: string; unit: string } };
  location: { code: string; warehouse: { name: string } };
  quantity: string | number;
  pickedQuantity: string | number;
  packedQuantity: string | number;
}

interface Shipment {
  id: string;
  shipmentNumber: string;
  status: string;
  createdAt: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  salesOrder: { orderNumber: string; customer: { name: string }; warehouse: { name: string } };
  carrier?: string;
  trackingNumber?: string;
  items: ShipmentItem[];
}

interface ShipmentsResponse {
  data: Shipment[];
  total: number;
  page: number;
  pageCount: number;
}

export default function ShipmentsScreen() {
  const { apiFetch } = useApi();
  const { user } = useAuth();
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [selectedShipment, setSelectedShipment] = useState<Shipment | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20', ...(search ? { search } : {}), ...(status ? { status } : {}) });
      const response = await apiFetch(`/shipments?${params}`);
      await assertResponseOk(response, 'Failed to load shipments');
      const data = await response.json();
      setShipments((current) => page === 1 ? data.data || [] : [...current, ...(data.data || [])]);
      setPageCount(data.pageCount || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load shipments');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, search, status, apiFetch]);

  useEffect(() => { void loadData(); }, [loadData]);

  const statusColors: Record<string, string> = {
    READY: colors.info,
    PICKING: colors.warning,
    PACKED: colors.primary,
    DISPATCHED: colors.info,
    IN_TRANSIT: colors.warning,
    DELIVERED: colors.primary,
    CANCELLED: colors.danger,
  };

  const statusOrder = ['READY', 'PICKING', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'];

  const canPick = (s: Shipment) => ['READY', 'PICKING'].includes(s.status);
  const canPack = (s: Shipment) => ['PICKING', 'PACKED'].includes(s.status);
  const canDispatch = (s: Shipment) => s.status === 'PACKED';

  const handleAction = async (shipment: Shipment, action: 'pick' | 'pack' | 'dispatch') => {
    setSelectedShipment(shipment);
    setActionLoading(true);
    try {
      if (action === 'pick' || action === 'pack') {
        const items = shipment.items.filter(i => Number(i.quantity) > Number(action === 'pick' ? i.pickedQuantity : i.packedQuantity));
        if (items.length === 0) { Alert.alert('Error', 'All items already processed'); return; }
        if (!user) throw new Error('Sign in again before processing shipments');
        const lines = items.map((item) => ({
          shipmentItemId: item.id,
          quantity: Number(item.quantity) - Number(action === 'pick' ? item.pickedQuantity : item.packedQuantity),
        })).sort((a, b) => a.shipmentItemId.localeCompare(b.shipmentItemId));
        const scope = `shipment-${shipment.id}-${action}`;
        const fingerprint = JSON.stringify({ action, lines });
        const idempotencyKey = await getOperationKey(scope, fingerprint);
        const response = await apiFetch(`/shipments/${shipment.id}/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            createdById: user.id,
            idempotencyKey,
            items: lines,
          }),
        });
        await assertResponseOk(response, 'Shipment action failed');
        await clearOperationKey(scope);
      } else if (action === 'dispatch') {
        if (!user) throw new Error('Sign in again before dispatching shipments');
        const response = await apiFetch(`/shipments/${shipment.id}/dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ createdById: user.id }),
        });
        await assertResponseOk(response, 'Dispatch failed');
      }
      setSelectedShipment(null);
      void loadData(true);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const renderItem = ({ item }: { item: Shipment }) => (
    <TouchableOpacity style={styles.item} onPress={() => setSelectedShipment(item)} activeOpacity={0.8}>
      <View style={styles.itemHeader}>
        <Text style={styles.shipmentNumber}>{item.shipmentNumber}</Text>
        <View style={[styles.statusBadge, { backgroundColor: `${statusColors[item.status] || colors.textSecondary}20` }]}>
          <Text style={[styles.statusText, { color: statusColors[item.status] || colors.textSecondary }]}>{item.status.replace('_', ' ')}</Text>
        </View>
      </View>
      <View style={styles.itemDetails}>
        <Text style={styles.soNumber}>SO: {item.salesOrder.orderNumber}</Text>
        <Text style={styles.customer}>{item.salesOrder.customer.name}</Text>
        <Text style={styles.warehouse}>{item.salesOrder.warehouse.name}</Text>
        <Text style={styles.date}>{formatDateIST(item.createdAt)}</Text>
        <Text style={styles.itemCount}>{item.items.length} lines · {item.items.reduce((sum, i) => sum + Number(i.quantity), 0)} units</Text>
      </View>
      <View style={styles.actions}>
        {canPick(item) && <TouchableOpacity style={styles.actionButton} onPress={() => handleAction(item, 'pick')} disabled={actionLoading}><Text style={styles.actionText}>Pick</Text></TouchableOpacity>}
        {canPack(item) && <TouchableOpacity style={styles.actionButton} onPress={() => handleAction(item, 'pack')} disabled={actionLoading}><Text style={styles.actionText}>Pack</Text></TouchableOpacity>}
        {canDispatch(item) && <TouchableOpacity style={[styles.actionButton, styles.actionPrimary]} onPress={() => handleAction(item, 'dispatch')} disabled={actionLoading}><Text style={styles.actionTextPrimary}>Dispatch</Text></TouchableOpacity>}
      </View>
    </TouchableOpacity>
  );

  if (loading && shipments.length === 0) {
    return <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Shipments</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={() => { setRefreshing(true); loadData(true); }} disabled={refreshing}>
          <Ionicons name={refreshing ? 'refresh-circle' : 'refresh-outline'} size={24} color={colors.primary} spin={refreshing} />
        </TouchableOpacity>
      </View>

      {error && <View style={styles.errorBanner}><Text style={styles.errorText}>{error}</Text></View>}

      <View style={styles.searchBar}>
        <TextInput style={styles.searchInput} placeholder="Search shipment, SO, customer..." value={search} onChangeText={(value) => { setSearch(value); setPage(1); }} onSubmitEditing={() => { setPage(1); void loadData(); }} />
      </View>

        <SelectField
          label="All statuses"
          value={status}
          onChange={(value) => { setStatus(value); setPage(1); }}
          options={[{ label: 'All statuses', value: '' }, ...statusOrder.map((value) => ({ label: value.replace('_', ' '), value }))]}
        />

      <FlatList
        data={shipments}
        renderItem={renderItem}
        keyExtractor={item => item.id}
        ListEmptyComponent={!loading ? <View style={styles.emptyState}><Ionicons name="car-outline" size={48} color={colors.textSecondary} /><Text style={styles.emptyText}>No shipments found</Text></View> : undefined}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(true); }} colors={[colors.primary]} />}
        onEndReached={() => { if (page < pageCount) setPage(p => p + 1); }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={styles.listContent}
      />

      {selectedShipment && (
        <Modal visible={!!selectedShipment} animationType="slide" transparent={true} onRequestClose={() => setSelectedShipment(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay} keyboardVerticalOffset={0}>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{selectedShipment.shipmentNumber}</Text>
                <TouchableOpacity onPress={() => setSelectedShipment(null)} style={styles.closeButton}><Ionicons name="close" size={24} color={colors.textSecondary} /></TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={styles.modalContent}>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Status</Text><View style={[styles.statusBadge, { backgroundColor: `${statusColors[selectedShipment.status] || colors.textSecondary}20` }]}><Text style={[styles.statusText, { color: statusColors[selectedShipment.status] || colors.textSecondary }]}>{selectedShipment.status.replace('_', ' ')}</Text></View></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Sales Order</Text><Text style={styles.detailValue}>{selectedShipment.salesOrder.orderNumber}</Text></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Customer</Text><Text style={styles.detailValue}>{selectedShipment.salesOrder.customer.name}</Text></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Warehouse</Text><Text style={styles.detailValue}>{selectedShipment.salesOrder.warehouse.name}</Text></View>
                <View style={styles.detailRow}><Text style={styles.detailLabel}>Created</Text><Text style={styles.detailValue}>{formatDateTimeIST(selectedShipment.createdAt)}</Text></View>
                {selectedShipment.dispatchedAt && <View style={styles.detailRow}><Text style={styles.detailLabel}>Dispatched</Text><Text style={styles.detailValue}>{formatDateTimeIST(selectedShipment.dispatchedAt)}</Text></View>}
                {selectedShipment.deliveredAt && <View style={styles.detailRow}><Text style={styles.detailLabel}>Delivered</Text><Text style={styles.detailValue}>{formatDateTimeIST(selectedShipment.deliveredAt)}</Text></View>}
                {selectedShipment.carrier && <View style={styles.detailRow}><Text style={styles.detailLabel}>Carrier</Text><Text style={styles.detailValue}>{selectedShipment.carrier}</Text></View>}
                {selectedShipment.trackingNumber && <View style={styles.detailRow}><Text style={styles.detailLabel}>Tracking</Text><Text style={styles.detailValue}>{selectedShipment.trackingNumber}</Text></View>}
                <Text style={styles.sectionTitle}>Items</Text>
                {selectedShipment.items.map((line, idx) => (
                  <View key={idx} style={styles.lineItem}>
                    <View style={styles.lineLeft}>
                      <Text style={styles.lineProduct}>{line.salesOrderItem.product.name}</Text>
                      <Text style={styles.lineSku}>{line.salesOrderItem.product.sku} · {line.salesOrderItem.product.unit}</Text>
                    </View>
                    <View style={styles.lineRight}>
                      <Text style={styles.lineQty}>Qty: {line.quantity}</Text>
                      <Text style={styles.linePicked}>Picked: {line.pickedQuantity}</Text>
                      <Text style={styles.linePacked}>Packed: {line.packedQuantity}</Text>
                      <Text style={styles.lineLocation}>{line.location.warehouse.name} / {line.location.code}</Text>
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
  searchBar: { padding: 16, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  searchInput: { backgroundColor: colors.background, borderRadius: 10, padding: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border },
  item: { backgroundColor: colors.surface, padding: 16, marginHorizontal: 16, marginTop: 8, borderRadius: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  shipmentNumber: { fontSize: 16, fontWeight: '700', color: colors.text },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  statusText: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  itemDetails: { marginBottom: 8 },
  soNumber: { fontSize: 13, fontWeight: '500', color: colors.text },
  customer: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  warehouse: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  date: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  itemCount: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  actionButton: { backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 8, borderWidth: 1, borderColor: colors.border },
  actionPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionText: { fontSize: 12, fontWeight: '600', color: colors.text },
  actionTextPrimary: { fontSize: 12, fontWeight: '600', color: '#fff' },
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
  linePicked: { fontSize: 12, color: colors.textSecondary },
  linePacked: { fontSize: 12, color: colors.textSecondary },
  lineLocation: { fontSize: 11, color: colors.textSecondary },
});