export interface Session {
  email: string;
  name: string;
  role: 'admin' | 'viewer';
}

export interface DemoAccount {
  email: string;
  password: string;
  name: string;
  role: Session['role'];
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: 'admin@infrashape.dev', password: 'admin-demo', name: 'Admin demo', role: 'admin' },
  { email: 'viewer@infrashape.dev', password: 'viewer-demo', name: 'Viewer demo', role: 'viewer' },
];

const KEY = 'infrashape:session';

export function authenticate(email: string, password: string): Session | null {
  const account = DEMO_ACCOUNTS.find((a) => a.email === email.trim().toLowerCase() && a.password === password);
  if (!account) return null;
  return { email: account.email, name: account.name, role: account.role };
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Session;
    return session?.email && session?.role ? session : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null) {
  try {
    if (!session) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    /* private mode: the session lasts for this page only */
  }
}
