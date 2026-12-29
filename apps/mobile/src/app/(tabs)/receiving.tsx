import React, { useState, useEffect, useCallback } from 'react';
import { formatDateIST, formatDateTimeIST } from '@smartwms/shared-utils';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, RefreshControl, Alert, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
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

interface ReceiptLine {
  id: string;
  quantity: string | number;
  unitCost: string | number;
  product: { name: string; sku: string };
  location: { code: string };
}

interface Receipt {
  id: string;
  grnNumber: string;
  receivedAt: string;
  purchaseOrder: { orderNumber: string; supplier: { name: string }; warehouse: { name: string } };
  receivedBy: { name: string };
  items: ReceiptLine[];
}

interface ReceiptsResponse {
  data: Receipt[];
  total: number;
  page: number;
  pageCount: number;
}

interface PurchaseOrderItem {
  id: string;
  quantity: string | number;
  receivedQuantity: string | number;
  product: { id: string; name: string; sku: string; unit: string };
}

interface PurchaseOrder {
  id: string;
  orderNumber: string;
  status: string;
  warehouse: { id: string; name: string; code: string };
  supplier: { name: string };
  items: PurchaseOrderItem[];
}

interface Location {
  id: string;
  code: string;
  name: string | null;
  warehouse: { code: string; name: string };
}

interface ReceiptEntry {
  quantity: string;
  locationId: string;
}

export default function ReceivingScreen() {
  const { apiFetch, apiFetchAll } = useApi();
  const { user } = useAuth();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<Receipt | null>(null);
  const [mode, setMode] = useState<'history' | 'receive'>('history');
  const [openOrders, setOpenOrders] = useState<PurchaseOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [locations, setLocations] = useState<Location[]>([]);
  const [receiptEntries, setReceiptEntries] = useState<Record<string, ReceiptEntry>>({});
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptSaving, setReceiptSaving] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20', ...(search ? { search } : {}) });
      const response = await apiFetch(`/orders/receipts?${params}`);
      await assertResponseOk(response, 'Failed to load receipts');
      const data = await response.json();
      setReceipts((current) => page === 1 ? data.data || [] : [...current, ...(data.data || [])]);
      setPageCount(data.pageCount || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load receipts');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, search, apiFetch]);

  useEffect(() => { void loadData(); }, [loadData]);

  const selectedOrder = openOrders.find((order) => order.id === selectedOrderId) ?? null;

  const loadOpenOrders = async () => {
    setReceiptLoading(true);
    setError(null);
    try {
      const orders = await apiFetchAll<PurchaseOrder>('/orders?kind=purchase');
      setOpenOrders(orders.filter((order) => ['CONFIRMED', 'PARTIALLY_RECEIVED'].includes(order.status)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to load receivable purchase orders');
    } finally {
      setReceiptLoading(false);
    }
  };

  const selectOrder = async (orderId: string) => {
    setSelectedOrderId(orderId);
    setReceiptEntries({});
    setLocations([]);
    const order = openOrders.find((item) => item.id === orderId);
    if (!order) return;
    setReceiptLoading(true);
    setError(null);
    try {
      const rows = await apiFetchAll<Location>(`/locations?warehouseId=${encodeURIComponent(order.warehouse.id)}&status=active`);
      setLocations(rows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to load receiving locations');
    } finally {
      setReceiptLoading(false);
    }
  };

  const submitReceipt = async () => {
    if (!selectedOrder || !user) {
      setError('Select a purchase order and sign in before receiving stock');
      return;
    }
    const items = selectedOrder.items
      .map((item) => ({ item, entry: receiptEntries[item.id] }))
      .filter(({ entry }) => entry && entry.quantity.trim() !== '')
      .map(({ item, entry }) => ({
        purchaseOrderItemId: item.id,
        locationId: entry!.locationId,
        quantity: entry!.quantity.trim(),
        remaining: Number(item.quantity) - Number(item.receivedQuantity),
      }));
    if (!items.length || items.some((item) => !item.locationId || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || Number(item.quantity) > item.remaining)) {
      setError('Enter a positive quantity within each line’s remaining amount and select a location');
      return;
    }

    const payload = items.map(({ purchaseOrderItemId, locationId, quantity }) => ({ purchaseOrderItemId, locationId, quantity }));
    const fingerprint = JSON.stringify({
      purchaseOrderId: selectedOrder.id,
      items: [...payload].sort((a, b) => a.purchaseOrderItemId.localeCompare(b.purchaseOrderItemId)),
    });
    const scope = `receipt-${selectedOrder.id}`;
    setReceiptSaving(true);
    setError(null);
    try {
      const idempotencyKey = await getOperationKey(scope, fingerprint);
      const response = await apiFetch(`/orders/purchase/${selectedOrder.id}/receive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ createdById: user.id, idempotencyKey, items: payload }),
      });
      await assertResponseOk(response, 'Receipt failed');
      await clearOperationKey(scope);
      setReceiptEntries({});
      setSelectedOrderId('');
      setMode('history');
      setPage(1);
      void loadData(true);
      void loadOpenOrders();
      Alert.alert('Receipt recorded', 'Inventory and receipt history were updated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Receipt failed');
    } finally {
      setReceiptSaving(false);
    }
  };

  const renderItem = ({ item }: { item: Receipt }) => (
    <TouchableOpacity style={styles.item} onPress={() => setSelectedReceipt(item)} activeOpacity={0.8}>
      <View style={styles.itemHeader}>
        <Text style={styles.grnNumber}>{item.grnNumber}</Text>
        <Text style={styles.receivedDate}>{formatDateIST(item.receivedAt)}</Text>
      </View>
      <View style={styles.itemDetails}>
        <Text style={styles.poNumber}>PO: {item.purchaseOrder.orderNumber}</Text>
        <Text style={styles.supplier}>{item.purchaseOrder.supplier.name}</Text>
        <Text style={styles.warehouse}>{item.purchaseOrder.warehouse.name}</Text>
        <Text style={styles.receivedBy}>Received by: {item.receivedBy.name}</Text>
      </View>
      <View style={styles.itemSummary}>
        {item.items.length > 0 && (
          <Text style={styles.itemCount}>{item.items.length} line(s) · {item.items.reduce((sum, i) => sum + Number(i.quantity), 0)} units</Text>
        )}
      </View>
    </TouchableOpacity>
  );

  if (loading && receipts.length === 0) {
    return <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Receiving</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={() => { setRefreshing(true); loadData(true); }} disabled={refreshing}>
          <Ionicons name={refreshing ? 'refresh-circle' : 'refresh-outline'} size={24} color={colors.primary} spin={refreshing} />
        </TouchableOpacity>
      </View>

      <View style={styles.modeButtons}>
        <TouchableOpacity style={[styles.modeButton, mode === 'history' && styles.modeButtonActive]} onPress={() => setMode('history')}>
          <Text style={[styles.modeButtonText, mode === 'history' && styles.modeButtonTextActive]}>Receipt history</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.modeButton, mode === 'receive' && styles.modeButtonActive]} onPress={() => { setMode('receive'); void loadOpenOrders(); }}>
          <Text style={[styles.modeButtonText, mode === 'receive' && styles.modeButtonTextActive]}>Receive stock</Text>
        </TouchableOpacity>
      </View>

      {error && <View style={styles.errorBanner}><Text style={styles.errorText}>{error}</Text></View>}

      {mode === 'receive' ? (
        <ScrollView contentContainerStyle={styles.receiveContent} keyboardShouldPersistTaps="handled">
          {receiptLoading ? <ActivityIndicator color={colors.primary} /> : null}
          <SelectField
            label="Select purchase order"
            value={selectedOrderId}
            onChange={(value) => { void selectOrder(value); }}
            options={[
              { label: 'Select purchase order', value: '' },
              ...openOrders.map((order) => ({ label: `${order.orderNumber} · ${order.supplier.name} · ${order.warehouse.code}`, value: order.id })),
            ]}
          />
          {selectedOrder ? (
            <View>
              <Text style={styles.receiveSummary}>{selectedOrder.supplier.name} · {selectedOrder.warehouse.name}</Text>
              {selectedOrder.items.map((item) => {
                const remaining = Number(item.quantity) - Number(item.receivedQuantity);
                if (remaining <= 0) return null;
                const entry = receiptEntries[item.id] ?? { quantity: '', locationId: '' };
                return (
                  <View key={item.id} style={styles.receiveLine}>
                    <Text style={styles.receiveProduct}>{item.product.name} ({item.product.sku})</Text>
                    <Text style={styles.receiveRemaining}>Remaining: {remaining} {item.product.unit}</Text>
                    <TextInput
                      keyboardType="decimal-pad"
                      onChangeText={(quantity) => setReceiptEntries((current) => ({ ...current, [item.id]: { ...entry, quantity } }))}
                      placeholder="Quantity to receive"
                      style={styles.searchInput}
                      value={entry.quantity}
                    />
                    <SelectField
                      label="Select warehouse location"
                      value={entry.locationId}
                      onChange={(locationId) => setReceiptEntries((current) => ({ ...current, [item.id]: { ...entry, locationId } }))}
                      options={[
                        { label: 'Select warehouse location', value: '' },
                        ...locations.map((location) => ({ label: `${location.warehouse.name} (${location.warehouse.code}) / ${location.code}`, value: location.id })),
                      ]}
                    />
                  </View>
                );
              })}
              <TouchableOpacity disabled={receiptSaving} onPress={() => { void submitReceipt(); }} style={styles.submitButton}>
                {receiptSaving ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitButtonText}>Post receipt</Text>}
              </TouchableOpacity>
            </View>
          ) : null}
          {!receiptLoading && !openOrders.length ? <Text style={styles.emptyText}>No confirmed purchase orders are ready to receive.</Text> : null}
        </ScrollView>
      ) : (
      <>
      <View style={styles.searchBar}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search GRN, PO, Supplier..."
          value={search}
          onChangeText={(value) => { setSearch(value); setPage(1); }}
          onSubmitEditing={() => { setPage(1); loadData(); }}
        />
      </View>

      <FlatList
        data={receipts}
        renderItem={renderItem}
        keyExtractor={item => item.id}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyState}>
              <Ionicons name="cube-outline" size={48} color={colors.textSecondary} />
              <Text style={styles.emptyText}>No goods receipts found</Text>
            </View>
          ) : undefined
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(true); }} colors={[colors.primary]} />}
        onEndReached={() => { if (page < pageCount) setPage(p => p + 1); }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={styles.listContent}
      />

      {selectedReceipt && (
        <Modal visible={!!selectedReceipt} animationType="slide" transparent={true} onRequestClose={() => setSelectedReceipt(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay} keyboardVerticalOffset={0}>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>GRN Details: {selectedReceipt.grnNumber}</Text>
                <TouchableOpacity onPress={() => setSelectedReceipt(null)} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={styles.modalContent}>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>PO Number</Text>
                  <Text style={styles.detailValue}>{selectedReceipt.purchaseOrder.orderNumber}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Supplier</Text>
                  <Text style={styles.detailValue}>{selectedReceipt.purchaseOrder.supplier.name}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Warehouse</Text>
                  <Text style={styles.detailValue}>{selectedReceipt.purchaseOrder.warehouse.name}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Received</Text>
                  <Text style={styles.detailValue}>{formatDateTimeIST(selectedReceipt.receivedAt)}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Received By</Text>
                  <Text style={styles.detailValue}>{selectedReceipt.receivedBy.name}</Text>
                </View>
                <Text style={styles.sectionTitle}>Items</Text>
                {selectedReceipt.items.map((line, idx) => (
                  <View key={idx} style={styles.lineItem}>
                    <View style={styles.lineLeft}>
                      <Text style={styles.lineProduct}>{line.product.name}</Text>
                      <Text style={styles.lineSku}>{line.product.sku}</Text>
                    </View>
                    <View style={styles.lineRight}>
                      <Text style={styles.lineQty}>Qty: {line.quantity}</Text>
                      <Text style={styles.lineCost}>₹{Number(line.unitCost).toFixed(2)}/unit</Text>
                      <Text style={styles.lineLocation}>{line.location.code}</Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
      </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  modeButtons: { flexDirection: 'row', gap: 8, padding: 12 },
  modeButton: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 8, borderWidth: 1, flex: 1, padding: 10 },
  modeButtonActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeButtonText: { color: colors.textSecondary, fontWeight: '600' },
  modeButtonTextActive: { color: '#fff' },
  receiveContent: { gap: 12, padding: 16 },
  receiveSummary: { color: colors.text, fontWeight: '600', marginTop: 12 },
  receiveLine: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 10, borderWidth: 1, gap: 8, marginTop: 12, padding: 12 },
  receiveProduct: { color: colors.text, fontWeight: '700' },
  receiveRemaining: { color: colors.textSecondary },
  submitButton: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 10, marginTop: 16, padding: 14 },
  submitButtonText: { color: '#fff', fontWeight: '700' },
  refreshButton: { padding: 8 },
  errorBanner: { backgroundColor: '#fef2f2', padding: 12, margin: 16, borderRadius: 8, borderWidth: 1, borderColor: '#fecaca' },
  errorText: { color: colors.danger, fontSize: 14 },
  searchBar: { padding: 16, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  searchInput: { backgroundColor: colors.background, borderRadius: 10, padding: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border },
  item: { backgroundColor: colors.surface, padding: 16, marginHorizontal: 16, marginTop: 8, borderRadius: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  grnNumber: { fontSize: 16, fontWeight: '700', color: colors.primary },
  receivedDate: { fontSize: 12, color: colors.textSecondary },
  itemDetails: { marginBottom: 8 },
  poNumber: { fontSize: 13, fontWeight: '500', color: colors.text },
  supplier: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  warehouse: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  receivedBy: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  itemSummary: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  itemCount: { fontSize: 12, color: colors.textSecondary },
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
  lineCost: { fontSize: 12, color: colors.textSecondary },
  lineLocation: { fontSize: 11, color: colors.textSecondary },
});