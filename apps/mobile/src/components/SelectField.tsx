import React, { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

interface SelectOption {
  label: string;
  value: string;
}

interface SelectFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
}

const colors = {
  primary: '#166534',
  surface: '#fff',
  text: '#1e293b',
  secondary: '#64748b',
  border: '#e2e8f0',
  backdrop: 'rgba(15, 23, 42, 0.45)',
};

export function SelectField({ label, value, onChange, options }: SelectFieldProps) {
  const [visible, setVisible] = useState(false);
  const selected = options.find((option) => option.value === value);

  const choose = (optionValue: string) => {
    onChange(optionValue);
    setVisible(false);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setVisible(true)}
        style={styles.field}
      >
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text numberOfLines={1} style={styles.fieldValue}>{selected?.label ?? 'Select...'}</Text>
      </Pressable>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setVisible(false)}>
          <Pressable style={styles.dialog} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.title}>{label}</Text>
            <FlatList
              data={options}
              keyExtractor={(option) => option.value}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.value === value }}
                  onPress={() => choose(item.value)}
                  style={[styles.option, item.value === value && styles.selectedOption]}
                >
                  <Text style={[styles.optionText, item.value === value && styles.selectedText]}>{item.label}</Text>
                </Pressable>
              )}
              style={styles.options}
            />
            <Pressable accessibilityRole="button" onPress={() => setVisible(false)} style={styles.cancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    marginVertical: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  fieldLabel: { color: colors.secondary, fontSize: 12, marginBottom: 3 },
  fieldValue: { color: colors.text, fontSize: 15 },
  backdrop: { alignItems: 'center', backgroundColor: colors.backdrop, flex: 1, justifyContent: 'center', padding: 20 },
  dialog: { backgroundColor: colors.surface, borderRadius: 12, maxHeight: '80%', padding: 16, width: '100%' },
  title: { color: colors.text, fontSize: 18, fontWeight: '600', marginBottom: 10 },
  options: { flexGrow: 0 },
  option: { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 14 },
  selectedOption: { backgroundColor: '#dcfce7' },
  optionText: { color: colors.text, fontSize: 15 },
  selectedText: { color: colors.primary, fontWeight: '600' },
  cancel: { alignItems: 'center', paddingTop: 14 },
  cancelText: { color: colors.primary, fontSize: 15, fontWeight: '600' },
});
