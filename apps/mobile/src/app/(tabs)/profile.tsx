import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../context/Providers';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const signOut = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } catch (error) {
      Alert.alert(
        'Signed out on this device',
        error instanceof Error ? `${error.message}. The server session may remain valid until it expires.` : 'The server session may remain valid until it expires.',
      );
    } finally {
      setLoggingOut(false);
      router.replace('/(auth)/login');
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Profile</Text>
      <View style={styles.card}>
        <Text style={styles.name}>{user?.name ?? 'Unknown user'}</Text>
        <Text style={styles.detail}>{user?.email}</Text>
        <Text style={styles.role}>{user?.role}</Text>
      </View>
      <TouchableOpacity disabled={loggingOut} onPress={signOut} style={styles.button}>
        {loggingOut ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign out</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#f8fafc', flex: 1, padding: 20 },
  title: { color: '#1e293b', fontSize: 24, fontWeight: '700', marginBottom: 16 },
  card: { backgroundColor: '#fff', borderColor: '#e2e8f0', borderRadius: 12, borderWidth: 1, padding: 18 },
  name: { color: '#1e293b', fontSize: 18, fontWeight: '700' },
  detail: { color: '#64748b', fontSize: 14, marginTop: 6 },
  role: { color: '#166534', fontSize: 13, fontWeight: '700', marginTop: 10 },
  button: { alignItems: 'center', backgroundColor: '#b91c1c', borderRadius: 10, marginTop: 20, padding: 14 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
