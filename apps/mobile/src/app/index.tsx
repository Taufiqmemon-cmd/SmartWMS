import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '../context/Providers';

export default function IndexRoute() {
  const { isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#166534" />
      </View>
    );
  }

  return <Redirect href={user ? '/(tabs)/dashboard' : '/(auth)/login'} />;
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', backgroundColor: '#f8fafc', flex: 1, justifyContent: 'center' },
});
