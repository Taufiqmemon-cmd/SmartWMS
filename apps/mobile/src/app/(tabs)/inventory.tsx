import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, TextInput, ScrollView, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, RefreshControl, Alert, Modal, KeyboardAvoidingView, Platform } from 'react-native';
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

interface InventoryItem {
  id: string;
  quantity: string | number;
  reserved: string | number;
  updatedAt: string;
  product: { id: string; sku: string; name: string; unit: string; minimumStock: string | number | null; costPrice: string | number | null };
  location: { id: string; code: string; warehouseId: string; isActive: boolean; warehouse: { id: string; name: string; code: string } };
}

interface InventoryResponse {
  data: InventoryItem[];
  total: number;
  page: number;
  pageCount: number;
}

interface Product {
  id: string;
  sku: string;
  name: string;
  unit: string;
  minimumStock: string | number | null;
  costPrice: string | number | null;
}

interface Location {
  id: string;
  code: string;
  warehouseId: string;
  isActive: boolean;
  warehouse: { id: string; name: string; code: string };
}

interface Warehouse {
  id: string;
  name: string;
  code: string;
}

export default function InventoryScreen() {
  const { apiFetch, apiFetchAll } = useApi();
  const { user } = useAuth();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const [showModal, setShowModal] = useState<'adjust' | 'transfer' | null>(null);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [modalProductId, setModalProductId] = useState('');
  const [modalFromLocationId, setModalFromLocationId] = useState('');
  const [modalToLocationId, setModalToLocationId] = useState('');
  const [modalDirection, setModalDirection] = useState<'increase' | 'decrease'>('increase');
  const [modalQuantity, setModalQuantity] = useState('');
  const [modalReason, setModalReason] = useState('');
  const [modalSaving, setModalSaving] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        ...(search ? { search } : {}),
        ...(warehouseId ? { warehouseId } : {}),
        ...(locationId ? { locationId } : {}),
      });
      const [invRes, whRes] = await Promise.all([
        apiFetch(`/inventory?${params}`),
        warehouses.length ? Promise.resolve(null) : apiFetch('/warehouses'),
      ]);
      await assertResponseOk(invRes, 'Failed to load inventory');
      const invData = await invRes.json() as InventoryResponse;
      setItems((current) => page === 1 ? invData.data || [] : [...current, ...(invData.data || [])]);
      setPageCount(invData.pageCount || 1);
      if (whRes) {
        await assertResponseOk(whRes, 'Failed to load warehouses');
        setWarehouses(await whRes.json() as Warehouse[]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, search, warehouseId, locationId, warehouses.length, apiFetch]);

  const loadReferenceData = useCallback(async () => {
    try {
      const [productRows, locationRows, warehouseResponse] = await Promise.all([
        apiFetchAll<Product>('/products'),
        apiFetchAll<Location>('/locations'),
        apiFetch('/warehouses'),
      ]);
      await assertResponseOk(warehouseResponse, 'Failed to load warehouses');
      setProducts(productRows);
      setLocations(locationRows.filter((location) => location.isActive));
      setWarehouses(await warehouseResponse.json() as Warehouse[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load reference data');
    }
  }, [apiFetch, apiFetchAll]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableLocations = locations.filter(l => !warehouseId || l.warehouseId === warehouseId);

  const openAdjustModal = (item: InventoryItem) => {
    setSelectedItem(item);
    setModalProductId(item.product.id);
    setModalFromLocationId(item.location.id);
    setModalDirection('increase');
    setModalQuantity('1');
    setModalReason('');
    setShowModal('adjust');
  };

  const openTransferModal = (item: InventoryItem) => {
    setSelectedItem(item);
    setModalProductId(item.product.id);
    setModalFromLocationId(item.location.id);
    setModalToLocationId('');
    setModalQuantity('1');
    setModalReason('');
    setShowModal('transfer');
  };

  const closeModal = () => {
    setShowModal(null);
    setSelectedItem(null);
    setModalProductId('');
    setModalFromLocationId('');
    setModalToLocationId('');
    setModalDirection('increase');
    setModalQuantity('');
    setModalReason('');
  };

  const handleModalSubmit = async () => {
    const quantity = modalQuantity.trim();
    const numericQuantity = Number(quantity);
    if (!modalProductId || !modalFromLocationId || !Number.isFinite(numericQuantity) || numericQuantity <= 0 || !modalReason.trim()) {
      Alert.alert('Error', 'Please fill all required fields');
      return;
    }
    if (showModal === 'transfer' && !modalToLocationId) {
      Alert.alert('Error', 'Please select destination location');
      return;
    }
    if (showModal === 'transfer' && modalFromLocationId === modalToLocationId) {
      Alert.alert('Error', 'Source and destination must be different');
      return;
    }

    setModalSaving(true);
    const operationScope = `inventory-${showModal}-${modalProductId}-${modalFromLocationId}-${modalToLocationId}`;
    const fingerprint = JSON.stringify({
      productId: modalProductId,
      fromLocationId: modalFromLocationId,
      toLocationId: showModal === 'transfer' ? modalToLocationId : null,
      direction: showModal === 'adjust' ? modalDirection : null,
      quantity: numericQuantity,
      reason: modalReason.trim(),
    });
    try {
      if (!user) throw new Error('Sign in again before changing inventory');
      const operationKey = await getOperationKey(operationScope, fingerprint);
      let response: Response;
      if (showModal === 'adjust') {
        response = await apiFetch('/inventory/adjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: modalProductId,
            locationId: modalFromLocationId,
            createdById: user.id,
            operationKey,
            direction: modalDirection,
            quantity,
            reason: modalReason,
          }),
        });
      } else {
        response = await apiFetch('/inventory/transfer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: modalProductId,
            fromLocationId: modalFromLocationId,
            toLocationId: modalToLocationId,
            createdById: user.id,
            operationKey,
            quantity,
            note: modalReason,
          }),
        });
      }
      await assertResponseOk(response, 'Inventory operation failed');
      await clearOperationKey(operationScope);
      closeModal();
      void loadData(true);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Operation failed');
    } finally {
      setModalSaving(false);
    }
  };

  const renderItem = ({ item }: { item: InventoryItem }) => {
    const available = Number(item.quantity) - Number(item.reserved);
    const minimum = item.product.minimumStock ? Number(item.product.minimumStock) : null;
    const isLow = minimum !== null && available > 0 && available < minimum;
    const isOut = available <= 0;

    return (
      <TouchableOpacity style={styles.item} onPress={() => openAdjustModal(item)} activeOpacity={0.8}>
        <View style={styles.itemLeft}>
          <View style={[styles.statusDot, { backgroundColor: isOut ? colors.danger : isLow ? colors.warning : colors.primary }]} />
          <View style={styles.itemInfo}>
            <Text style={styles.itemName}>{item.product.name}</Text>
            <Text style={styles.itemSku}>{item.product.sku} · {item.product.unit}</Text>
          </View>
        </View>
        <View style={styles.itemRight}>
          <View style={styles.itemStock}>
            <Text style={[styles.stockValue, { color: isOut ? colors.danger : isLow ? colors.warning : colors.primary }]}>{available.toLocaleString()}</Text>
            <Text style={styles.stockLabel}>Available</Text>
          </View>
          <View style={styles.itemStock}>
            <Text style={styles.stockValue}>{Number(item.reserved).toLocaleString()}</Text>
            <Text style={styles.stockLabel}>Reserved</Text>
          </View>
          <View style={styles.itemLocation}>
            <Ionicons name="location" size={14} color={colors.textSecondary} />
            <Text style={styles.locationText}>{item.location.warehouse.name} / {item.location.code}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading && items.length === 0) {
    return <View style={styles.loadingContainer}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Inventory</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={() => { setRefreshing(true); loadData(true); }} disabled={refreshing}>
          <Ionicons name={refreshing ? 'refresh-circle' : 'refresh-outline'} size={24} color={colors.primary} spin={refreshing} />
        </TouchableOpacity>
      </View>

      {error && <View style={styles.errorBanner}><Text style={styles.errorText}>{error}</Text></View>}

      <View style={styles.filters}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search product, SKU, location..."
          value={search}
          onChangeText={(value) => { setSearch(value); setPage(1); }}
          onSubmitEditing={() => { setPage(1); loadData(); }}
        />
        <SelectField
          label="All Warehouses"
          value={warehouseId}
          onChange={(value) => { setWarehouseId(value); setLocationId(''); setPage(1); }}
          options={[{ label: 'All Warehouses', value: '' }, ...warehouses.map((warehouse) => ({ label: `${warehouse.name} (${warehouse.code})`, value: warehouse.id }))]}
        />
        <SelectField
          label="All Locations"
          value={locationId}
          onChange={(value) => { setLocationId(value); setPage(1); }}
          options={[{ label: 'All Locations', value: '' }, ...availableLocations.map((location) => ({ label: `${location.warehouse.name} (${location.warehouse.code}) / ${location.code}`, value: location.id }))]}
        />
      </View>

      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={item => item.id}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyState}>
              <Ionicons name="cube-outline" size={48} color={colors.textSecondary} />
              <Text style={styles.emptyText}>No inventory found</Text>
              <Text style={styles.emptySubtext}>Adjust filters or add stock</Text>
            </View>
          ) : undefined
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(true); }} colors={[colors.primary]} />}
        onEndReached={() => { if (page < pageCount) setPage(p => p + 1); }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={styles.listContent}
      />

      {showModal && (
        <Modal visible={showModal !== null} animationType="slide" transparent={true} onRequestClose={closeModal}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay} keyboardVerticalOffset={0}>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{showModal === 'adjust' ? 'Adjust Stock' : 'Transfer Stock'}</Text>
                <TouchableOpacity onPress={closeModal} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={styles.modalContent}>
                <View style={styles.modalField}>
                  <Text style={styles.modalLabel}>Product</Text>
                  <SelectField
                    label="Select product"
                    value={modalProductId}
                    onChange={setModalProductId}
                    options={products.map((product) => ({ label: `${product.name} (${product.sku})`, value: product.id }))}
                  />
                </View>

                {showModal === 'adjust' ? (
                  <>
                    <View style={styles.modalField}>
                      <Text style={styles.modalLabel}>Location</Text>
                      <SelectField label="Select location" value={modalFromLocationId} onChange={setModalFromLocationId} options={locations.map((location) => ({ label: `${location.warehouse.name} (${location.warehouse.code}) / ${location.code}`, value: location.id }))} />
                    </View>
                    <View style={styles.modalField}>
                      <Text style={styles.modalLabel}>Direction</Text>
                      <SelectField label="Direction" value={modalDirection} onChange={(value) => setModalDirection(value as 'increase' | 'decrease')} options={[{ label: 'Increase', value: 'increase' }, { label: 'Decrease', value: 'decrease' }]} />
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.modalField}>
                      <Text style={styles.modalLabel}>Source Location</Text>
                      <SelectField label="Source location" value={modalFromLocationId} onChange={setModalFromLocationId} options={locations.map((location) => ({ label: `${location.warehouse.name} (${location.warehouse.code}) / ${location.code}`, value: location.id }))} />
                    </View>
                    <View style={styles.modalField}>
                      <Text style={styles.modalLabel}>Destination Location</Text>
                      <SelectField label="Destination location" value={modalToLocationId} onChange={setModalToLocationId} options={locations.filter((location) => location.id !== modalFromLocationId).map((location) => ({ label: `${location.warehouse.name} (${location.warehouse.code}) / ${location.code}`, value: location.id }))} />
                    </View>
                  </>
                )}

                <View style={styles.modalField}>
                  <Text style={styles.modalLabel}>Quantity</Text>
                  <TextInput style={styles.modalInput} value={modalQuantity} onChangeText={setModalQuantity} placeholder="Enter quantity" keyboardType="decimal-pad" />
                </View>

                <View style={styles.modalField}>
                  <Text style={styles.modalLabel}>Reason / Note</Text>
                  <TextInput style={[styles.modalInput, { minHeight: 80 }]} value={modalReason} onChangeText={setModalReason} placeholder="Enter reason" multiline textAlignVertical="top" />
                </View>
              </ScrollView>
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelButton} onPress={closeModal} disabled={modalSaving}>
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.confirmButton} onPress={handleModalSubmit} disabled={modalSaving}>
                  {modalSaving ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.confirmButtonText}>{showModal === 'adjust' ? 'Adjust' : 'Transfer'}</Text>}
                </TouchableOpacity>
              </View>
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
  filters: { padding: 16, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  searchInput: { backgroundColor: colors.background, borderRadius: 10, padding: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border, marginBottom: 12 },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surface, padding: 16, marginHorizontal: 16, marginTop: 8, borderRadius: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  itemLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginRight: 12 },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 15, fontWeight: '600', color: colors.text },
  itemSku: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  itemRight: { alignItems: 'flex-end' },
  itemStock: { alignItems: 'flex-end', marginRight: 16 },
  stockValue: { fontSize: 16, fontWeight: '700' },
  stockLabel: { fontSize: 10, color: colors.textSecondary, textTransform: 'uppercase' },
  itemLocation: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  locationText: { fontSize: 12, color: colors.textSecondary, marginLeft: 4 },
  listContent: { paddingBottom: 20 },
  emptyState: { alignItems: 'center', padding: 40 },
  emptyText: { fontSize: 16, fontWeight: '600', color: colors.text, marginTop: 12 },
  emptySubtext: { fontSize: 13, color: colors.textSecondary, marginTop: 4 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 16 },
  modalContainer: { backgroundColor: colors.surface, borderRadius: 16, maxHeight: '90%', width: '100%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: 18, fontWeight: '600', color: colors.text },
  closeButton: { padding: 4 },
  modalContent: { padding: 16 },
  modalField: { marginBottom: 16 },
  modalLabel: { fontSize: 13, fontWeight: '500', color: colors.text, marginBottom: 8 },
  modalInput: { backgroundColor: colors.background, borderRadius: 10, padding: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border },
  modalActions: { flexDirection: 'row', padding: 16, borderTopWidth: 1, borderTopColor: colors.border },
  cancelButton: { flex: 1, backgroundColor: colors.background, borderRadius: 10, padding: 14, alignItems: 'center', marginRight: 8 },
  cancelButtonText: { color: colors.text, fontWeight: '600', fontSize: 15 },
  confirmButton: { flex: 1, backgroundColor: colors.primary, borderRadius: 10, padding: 14, alignItems: 'center' },
  confirmButtonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});