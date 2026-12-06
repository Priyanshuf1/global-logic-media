import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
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

const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({ prompt: 'select_account' });

const workspaceGoogleProvider = new GoogleAuthProvider();
workspaceGoogleProvider.setCustomParameters({ prompt: 'select_account' });
for (const scope of WORKSPACE_SCOPES) {
  workspaceGoogleProvider.addScope(scope);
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

/** Sign in using basic identity scopes only (avoids sensitive-scope verification warning on login). */
export async function googleSignInBasic(): Promise<
  | {
      redirected: true;
    }
  | {
      redirected?: false;
      user: User;
      idToken: string;
    }
> {
  try {
    const result = await signInWithPopup(auth, basicGoogleProvider);
    const idToken = await result.user.getIdToken();
    cachedGoogleEmail = result.user.email || null;

    return {
      redirected: false,
      user: result.user,
      idToken,
    };
  } catch (err: unknown) {
    const code = typeof (err as { code?: unknown })?.code === 'string'
      ? (err as { code: string }).code
      : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, basicGoogleProvider);
      return { redirected: true };
    }
    throw err;
  }
}

export async function googleSignInRedirectBasic(): Promise<void> {
  await signInWithRedirect(auth, basicGoogleProvider);
}

export async function consumeGoogleRedirectBasic(): Promise<{
  user: User;
  idToken: string;
} | null> {
  const result = await getRedirectResult(auth);
  if (!result?.user) return null;
  const idToken = await result.user.getIdToken();
  cachedGoogleEmail = result.user.email || null;
  return {
    user: result.user,
    idToken,
  };
}

export async function googleSignInWithWorkspace(): Promise<{
  user: User;
  idToken: string;
  accessToken: string;
}> {
  const result = await signInWithPopup(auth, workspaceGoogleProvider);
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
