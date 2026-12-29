import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useApi, useAuth } from '../../context/Providers';

export default function LoginScreen() {
  const router = useRouter();
  const { login, sessionError } = useAuth();
  const { apiBase, apiConfigError, setApiBase } = useApi();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [apiBaseDraft, setApiBaseDraft] = useState(apiBase);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [apiSettingsError, setApiSettingsError] = useState('');

  useEffect(() => {
    setApiBaseDraft(apiBase);
  }, [apiBase]);

  const handleLogin = async () => {
    if (!identifier.trim() || !password) {
      setError('Please enter username/email and password');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      await login(identifier.trim(), password);
      router.replace('/(tabs)/dashboard');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleApiBaseChange = async () => {
    try {
      await setApiBase(apiBaseDraft);
      setApiSettingsError('');
      setShowApiConfig(false);
    } catch (e) {
      setApiSettingsError(e instanceof Error ? e.message : 'Invalid API URL');
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.container} keyboardVerticalOffset={0}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.logoContainer}>
          <Text style={styles.appName}>SmartWMS</Text>
          <Text style={styles.appTagline}>Warehouse Management System</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>Sign In</Text>
          <Text style={styles.subtitle}>Enter your credentials to access SmartWMS</Text>

          {error && <View style={styles.errorContainer}><Text style={styles.errorText}>{error}</Text></View>}
          {sessionError && <View style={styles.errorContainer}><Text style={styles.errorText}>{sessionError}</Text></View>}
          {apiConfigError && <View style={styles.errorContainer}><Text style={styles.errorText}>{apiConfigError}</Text></View>}

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Username or Email</Text>
            <TextInput
              style={styles.input}
              value={identifier}
              onChangeText={setIdentifier}
              placeholder="Enter username or email"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="username"
              returnKeyType="next"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              secureTextEntry
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={handleLogin}
            />
          </View>

          <TouchableOpacity style={[styles.button, isLoading && styles.buttonDisabled]} onPress={handleLogin} disabled={isLoading}>
            {isLoading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.buttonText}>Sign In</Text>}
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.linkButton} onPress={() => setShowApiConfig((visible) => !visible)}>
          <Text style={styles.linkText}>{showApiConfig ? 'Hide API settings' : `API Base: ${apiBase || 'Not configured'}`}</Text>
        </TouchableOpacity>
        {showApiConfig && (
          <View style={styles.apiConfig}>
            <TextInput
              accessibilityLabel="API base URL"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onChangeText={setApiBaseDraft}
              placeholder="https://api.example.com"
              style={styles.input}
              value={apiBaseDraft}
            />
            {apiSettingsError ? <Text style={styles.errorText}>{apiSettingsError}</Text> : null}
            <TouchableOpacity style={styles.apiSaveButton} onPress={handleApiBaseChange}>
              <Text style={styles.apiSaveText}>Save API URL</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.footer}>
          <Text style={styles.footerText}>SmartWMS Mobile v1.0.0</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  scrollContent: {
    flexGrow: 1,
    padding: 24,
    justifyContent: 'center',
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 32,
  },
  appName: {
    fontSize: 32,
    fontWeight: '700',
    color: '#166534',
  },
  appTagline: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 4,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 24,
  },
  errorContainer: {
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: {
    color: '#dc2626',
    fontSize: 14,
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#374151',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    color: '#1e293b',
  },
  button: {
    backgroundColor: '#166534',
    borderRadius: 10,
    padding: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  linkButton: {
    marginTop: 20,
    padding: 12,
  },
  linkText: {
    color: '#166534',
    fontSize: 13,
    textAlign: 'center',
    textDecorationLine: 'underline',
  },
  apiConfig: { marginTop: 8, gap: 8 },
  apiSaveButton: { alignItems: 'center', backgroundColor: '#dcfce7', borderRadius: 8, padding: 12 },
  apiSaveText: { color: '#166534', fontWeight: '600' },
  footer: {
    marginTop: 32,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    color: '#94a3b8',
  },
});