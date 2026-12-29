import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { ActivityIndicator, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApi } from '../../context/Providers';

interface ProductMatch {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  category?: string | null;
  availableStock?: number | string;
  reservedStock?: number | string;
}

interface LocationMatch {
  id: string;
  code: string;
  name: string | null;
  warehouse: { id: string; code: string; name: string };
}

interface WarehouseMatch {
  id: string;
  code: string;
  name: string;
}

export default function ScannerScreen() {
  const { apiFetch, apiFetchAll } = useApi();
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraActive, setCameraActive] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [query, setQuery] = useState('');
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseMatch[]>([]);
  const [products, setProducts] = useState<ProductMatch[]>([]);
  const [locations, setLocations] = useState<LocationMatch[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processingRef = useRef(false);

  const visibleLocations = useMemo(
    () => locations.filter((location) => !warehouseId || location.warehouse.id === warehouseId),
    [locations, warehouseId],
  );

  useFocusEffect(useCallback(() => () => {
    setCameraActive(false);
  }, []));

  useEffect(() => {
    let active = true;
    void apiFetchAll<WarehouseMatch>('/warehouses')
      .then((rows) => { if (active) setWarehouses(rows); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load warehouses');
      });
    return () => { active = false; };
  }, [apiFetchAll]);

  const lookup = useCallback(async (value: string) => {
    const term = value.trim();
    if (!term || processingRef.current) return;
    if (term.length > 256 || /[\u0000-\u001f\u007f]/.test(term)) {
      setError('Code must be 256 characters or fewer and cannot contain control characters.');
      return;
    }
    const smartWmsQr = /^SMARTWMS:(PRODUCT|LOCATION):([A-Za-z0-9_-]{1,128})$/i.exec(term);
    if (/^SMARTWMS:/i.test(term) && !smartWmsQr) {
      setError('This QR code type is not supported.');
      return;
    }
    const lookupValue = smartWmsQr?.[2] ?? term;
    const qrType = smartWmsQr?.[1].toUpperCase();
    processingRef.current = true;
    setQuery(term);
    setLoading(true);
    setError(null);
    setCameraActive(false);
    setSelectedLocationId(null);
    try {
      if (smartWmsQr) {
        const response = await apiFetch('/qr-codes/resolve', { method: 'POST', body: JSON.stringify({ payload: term }) });
        const result = await response.json().catch(() => null) as { status?: string; type?: string; message?: string | string[] } | null;
        if (!response.ok) throw new Error(Array.isArray(result?.message) ? result.message.join(', ') : result?.message || 'QR lookup failed. Check your connection and try again.');
        if (result?.status === 'INACTIVE') throw new Error('This QR label has been deactivated.');
        if (result?.status !== 'SUCCESS' || result.type !== qrType) throw new Error('The QR service returned an invalid resolution result.');
      }
      const encoded = encodeURIComponent(lookupValue);
      const [productRows, locationRows] = await Promise.all([
        apiFetchAll<ProductMatch>(`/products?search=${encoded}`),
        apiFetchAll<LocationMatch>(`/locations?search=${encoded}`),
      ]);
      const matchedProducts = productRows.filter((product) => product.sku.toLowerCase() === lookupValue.toLowerCase() || product.barcode?.toLowerCase() === lookupValue.toLowerCase() || product.id === lookupValue);
      const matchedLocations = locationRows.filter((location) => location.code.toLowerCase() === lookupValue.toLowerCase() || location.id === lookupValue);
      const productAllowedByQrType = !qrType || qrType === 'PRODUCT';
      const locationAllowedByQrType = !qrType || qrType === 'LOCATION';
      if (qrType === 'PRODUCT') setLocations([]);
      if (qrType === 'LOCATION') setProducts([]);
      const finalProducts = productAllowedByQrType ? matchedProducts : [];
      const finalLocations = locationAllowedByQrType ? matchedLocations : [];
      if (finalProducts.length > 1) throw new Error('This code matches multiple products. Search using the product SKU.');
      setProducts(finalProducts);
      setLocations(finalLocations);
      if (!finalProducts.length && !finalLocations.length) setError('No matching product or location was found');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lookup failed');
    } finally {
      setLoading(false);
      processingRef.current = false;
    }
  }, [apiFetch, apiFetchAll]);

  const onBarcodeScanned = ({ data }: BarcodeScanningResult) => {
    if (!processingRef.current && cameraActive) void lookup(data);
  };

  const startCamera = async () => {
    setError(null);
    if (!permission?.granted) {
      try {
        const result = await requestPermission();
        if (!result.granted) {
          setError('Camera permission was denied. Allow camera access to scan; manual lookup remains available.');
          return;
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Camera permission could not be requested.');
        return;
      }
    }
    setCameraActive(true);
  };

  const selectedLocation = locations.find((location) => location.id === selectedLocationId);

  if (!permission) {
    return <View style={styles.center}><ActivityIndicator color="#166534" /></View>;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Barcode scanner</Text>
      <Text style={styles.message}>Scan products or location labels. Camera access is requested only when you start the camera; manual lookup never needs camera permission.</Text>
      {cameraActive && permission.granted ? (
        <CameraView
          key={facing}
          facing={facing}
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'] }}
          onBarcodeScanned={onBarcodeScanned}
          onMountError={(event) => {
            setCameraActive(false);
            setError(`Camera could not start: ${event.message}`);
          }}
          style={styles.camera}
        />
      ) : (
        <View style={styles.cameraControls}>
          <TouchableOpacity style={styles.button} onPress={() => { void startCamera(); }}>
            <Text style={styles.buttonText}>{permission.granted ? 'Start Camera' : 'Grant Permission & Start Camera'}</Text>
          </TouchableOpacity>
        </View>
      )}
      {cameraActive && permission.granted ? (
        <View style={styles.cameraControls}>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => { setCameraActive(false); }}>
            <Text style={styles.secondaryButtonText}>Stop Camera</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => setFacing((current) => current === 'back' ? 'front' : 'back')}>
            <Text style={styles.secondaryButtonText}>{facing === 'back' ? 'Front Camera' : 'Rear Camera'}</Text>
          </TouchableOpacity>
          <Text style={styles.resultText}>Scanning with the {facing === 'back' ? 'rear' : 'front'} camera</Text>
        </View>
      ) : null}
      <View style={styles.manual}>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setQuery}
          onSubmitEditing={() => { void lookup(query); }}
          maxLength={256}
          placeholder="Enter SKU, barcode, or location code"
          returnKeyType="search"
          style={styles.input}
          value={query}
        />
        <TouchableOpacity style={styles.button} disabled={loading} onPress={() => { void lookup(query); }}>
          <Text style={styles.buttonText}>{loading ? 'Searching…' : 'Search'}</Text>
        </TouchableOpacity>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {warehouseId ? (
        <View style={styles.warehouseFilters}>
          <Text style={styles.section}>Warehouse filter</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => setWarehouseId(null)}>
            <Text style={styles.secondaryButtonText}>All Warehouses</Text>
          </TouchableOpacity>
          {warehouses.map((warehouse) => (
            <TouchableOpacity key={warehouse.id} style={[styles.secondaryButton, warehouseId === warehouse.id && styles.selectedResult]} onPress={() => setWarehouseId(warehouse.id)}>
              <Text style={styles.secondaryButtonText}>{warehouse.name} ({warehouse.code})</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : warehouses.length ? (
        <View style={styles.warehouseFilters}>
          <Text style={styles.section}>Filter locations by warehouse</Text>
          <TouchableOpacity style={styles.secondaryButton} onPress={() => setWarehouseId(null)}>
            <Text style={styles.secondaryButtonText}>All Warehouses</Text>
          </TouchableOpacity>
          {warehouses.map((warehouse) => (
            <TouchableOpacity key={warehouse.id} style={styles.secondaryButton} onPress={() => setWarehouseId(warehouse.id)}>
              <Text style={styles.secondaryButtonText}>{warehouse.name} ({warehouse.code})</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      <FlatList
        data={products}
        keyExtractor={(item) => `product-${item.id}`}
        ListHeaderComponent={products.length || locations.length ? <Text style={styles.section}>Products</Text> : undefined}
        renderItem={({ item }) => (
          <View style={styles.result}>
            <Text style={styles.resultTitle}>{item.name}</Text>
            <Text style={styles.resultText}>{item.sku}{item.barcode ? ` · ${item.barcode}` : ''} · {item.unit}</Text>
            {item.category ? <Text style={styles.resultText}>{item.category}</Text> : null}
            <Text style={styles.resultText}>Available {item.availableStock ?? '—'} · Reserved {item.reservedStock ?? '—'}</Text>
          </View>
        )}
        ListFooterComponent={visibleLocations.length ? (
          <View>
            <Text style={styles.section}>Matching locations — select to confirm</Text>
            {visibleLocations.map((location) => (
              <TouchableOpacity
                key={location.id}
                accessibilityRole="button"
                onPress={() => { setSelectedLocationId(location.id); setWarehouseId(location.warehouse.id); }}
                style={[styles.result, selectedLocationId === location.id && styles.selectedResult]}
              >
                <Text style={styles.resultTitle}>{location.warehouse.name} ({location.warehouse.code}) / {location.code}</Text>
                <Text style={styles.resultText}>{location.name ?? 'No location name'}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : undefined}
      />
      {selectedLocation ? <Text style={styles.selectedLabel}>{selectedLocation.warehouse.name} / {selectedLocation.code} selected</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#f8fafc', flex: 1, padding: 16 },
  center: { alignItems: 'center', backgroundColor: '#f8fafc', flex: 1, justifyContent: 'center', padding: 24 },
  title: { color: '#1e293b', fontSize: 22, fontWeight: '700', marginBottom: 12 },
  camera: { height: 220, overflow: 'hidden', borderRadius: 12 },
  cameraControls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  manual: { gap: 8, marginVertical: 12 },
  input: { backgroundColor: '#fff', borderColor: '#cbd5e1', borderRadius: 10, borderWidth: 1, padding: 12 },
  button: { alignItems: 'center', backgroundColor: '#166534', borderRadius: 10, padding: 12 },
  buttonText: { color: '#fff', fontWeight: '700' },
  secondaryButton: { alignItems: 'center', backgroundColor: '#fff', borderColor: '#cbd5e1', borderRadius: 10, borderWidth: 1, padding: 10 },
  secondaryButtonText: { color: '#1e293b', fontWeight: '600' },
  warehouseFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  message: { color: '#1e293b', marginBottom: 12, textAlign: 'center' },
  error: { color: '#b91c1c', marginBottom: 8 },
  section: { color: '#1e293b', fontSize: 15, fontWeight: '700', marginTop: 12 },
  result: { backgroundColor: '#fff', borderColor: '#e2e8f0', borderRadius: 10, borderWidth: 1, marginTop: 8, padding: 12 },
  selectedResult: { borderColor: '#166534', borderWidth: 2 },
  resultTitle: { color: '#1e293b', fontWeight: '700' },
  resultText: { color: '#64748b', marginTop: 4 },
  selectedLabel: { color: '#166534', fontWeight: '700', padding: 8 },
});
