function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

function isPrivateIpv4(hostname: string): boolean {
  const octets = hostname.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  return (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

export function getApiBaseUrl(): string {
  // Next.js only inlines NEXT_PUBLIC variables when referenced statically.
  const url = process.env.NEXT_PUBLIC_API_URL?.trim() ?? '';
  if (!url) {
    if (isProduction()) {
      return '/api/v1';
    }
    return 'http://localhost:4001';
  }
  if (url.startsWith('/')) {
    if (url !== '/api/v1') {
      throw new Error('NEXT_PUBLIC_API_URL must be an absolute URL or /api/v1');
    }
    return url;
  }
  if (!isProduction()) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('NEXT_PUBLIC_API_URL must be a valid URL');
    }
    const hostname = parsed.hostname.toLowerCase();
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
    if (
      parsed.protocol !== 'https:' &&
      !(parsed.protocol === 'http:' && (isLoopback || isPrivateIpv4(hostname)))
    ) {
      throw new Error(
        'NEXT_PUBLIC_API_URL must use HTTPS, except for local loopback or private-LAN development',
      );
    }
  }
  if (isProduction()) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('NEXT_PUBLIC_API_URL must be a valid HTTPS URL in production');
    }
    const hostname = parsed.hostname.toLowerCase();
    const isPublicHttpsApi =
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      hostname.includes('.') &&
      !/(\.localhost|\.local|\.internal|\.docker)$/.test(hostname) &&
      !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname);
    if (!isPublicHttpsApi) {
      throw new Error('NEXT_PUBLIC_API_URL must use a public HTTPS origin in production');
    }
  }
  return url;
}

export function getAdminBootstrapToken(): string | undefined {
  const token = process.env.ADMIN_BOOTSTRAP_TOKEN;
  if (!token || token.trim() === '') {
    return undefined;
  }
  return token.trim();
}
