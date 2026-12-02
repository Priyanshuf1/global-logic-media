import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
];

const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}

// Keep OAuth access token strictly in memory — never in localStorage or sessionStorage
let cachedWorkspaceAccessToken: string | null = null;
let cachedGoogleEmail: string | null = null;

onAuthStateChanged(auth, (user: User | null) => {
  if (!user) {
    cachedWorkspaceAccessToken = null;
    cachedGoogleEmail = null;
  }
});

export async function googleSignInWithWorkspace(): Promise<{
  user: User;
  idToken: string;
  accessToken: string;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken || '';
  const idToken = await result.user.getIdToken();

  cachedWorkspaceAccessToken = accessToken || null;
  cachedGoogleEmail = result.user.email || null;

  return {
    user: result.user,
    idToken,
    accessToken,
  };
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function getConnectedGoogleEmail(): string | null {
  return cachedGoogleEmail;
}

export async function signOutGoogle(): Promise<void> {
  cachedWorkspaceAccessToken = null;
  cachedGoogleEmail = null;
  try {
    await signOut(auth);
  } catch {
    // ignore if not signed in via Firebase
  }
}
