// Firebase Auth wrapper — sign-in/out, session hydration, first-run setup.
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged
} from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { firebaseAuth, firestore } from './firebase.js';

const USERS = 'users';

// Resolves once Firebase has determined the initial auth state. Cached so the
// rest of the app only waits once.
let readyPromise = null;

export function authReady() {
  if (!readyPromise) {
    readyPromise = new Promise((resolve) => {
      onAuthStateChanged(firebaseAuth, () => resolve());
    });
  }
  return readyPromise;
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(firebaseAuth, callback);
}

export function authUser() {
  return firebaseAuth.currentUser;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function usernameForEmail(email) {
  return normalizeEmail(email).split('@')[0];
}

export async function fetchUserDoc(uid) {
  const snap = await getDoc(doc(firestore, USERS, uid));
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: uid,
    email: data.email || null,
    username: data.username || null,
    name: data.name || null,
    role: data.role || 'SALJARE',
    preferences: data.preferences || {},
    projectIds: Array.isArray(data.projectIds) ? data.projectIds : []
  };
}

export async function signIn(email, password) {
  const credential = await signInWithEmailAndPassword(firebaseAuth, normalizeEmail(email), password);
  const userDoc = await fetchUserDoc(credential.user.uid);
  if (!userDoc) {
    await firebaseSignOut(firebaseAuth);
    const error = new Error('Inloggningen misslyckades: användarens roll hittades inte.');
    error.status = 401;
    throw error;
  }
  return userDoc;
}

export async function signOut() {
  await firebaseSignOut(firebaseAuth);
  return { success: true };
}

// First-run setup: creates the first account (ADMIN) + the setup marker.
// After this, users are created by the admin (or the node seed script).
export async function setupFirstUser({ name, email, password, role = 'ADMIN' }) {
  const emailNorm = normalizeEmail(email);
  const credential = await createUserWithEmailAndPassword(firebaseAuth, emailNorm, password);
  const uid = credential.user.uid;
  const userDoc = {
    name: String(name || '').trim() || usernameForEmail(emailNorm),
    username: usernameForEmail(emailNorm),
    email: emailNorm,
    role: 'ADMIN',
    preferences: {},
    projectIds: [],
    createdAt: new Date().toISOString()
  };
  await setDoc(doc(firestore, USERS, uid), userDoc, { merge: true });
  await setDoc(doc(firestore, 'meta', 'setup'), { createdAt: serverTimestamp() });
  await firebaseSignOut(firebaseAuth);
  return { id: uid, ...userDoc };
}

export async function isSetupRequired() {
  const snap = await getDoc(doc(firestore, 'meta', 'setup'));
  return !snap.exists();
}

export async function markSetupDone() {
  await setDoc(doc(firestore, 'meta', 'setup'), { createdAt: serverTimestamp() });
}

// In-memory current user — set by loadSession/login/setup and read by the api layer.
let currentUser = null;
export function getCurrentUser() { return currentUser; }
export function setCurrentUser(user) { currentUser = user; return user; }

// Resolve the current user doc from the Firebase session (cached while signed in).
export async function hydrateCurrentUser() {
  const authUser = firebaseAuth.currentUser;
  if (!authUser) { setCurrentUser(null); return null; }
  try {
    const userDoc = await fetchUserDoc(authUser.uid);
    setCurrentUser(userDoc ? { ...userDoc, preferences: userDoc.preferences || {} } : null);
    return currentUser;
  } catch {
    setCurrentUser(null);
    return null;
  }
}

// Self-creation flow for admins adding a new account: the new account signs
// itself in (the client SDK cannot create an account for another user). The
// doc is created with the non-privileged role SALJARE — the admin assigns the
// real role from the account list afterwards.
export async function createAccountAsNewUser({ name, email, password }) {
  const emailNorm = normalizeEmail(email);
  const credential = await createUserWithEmailAndPassword(firebaseAuth, emailNorm, password);
  const uid = credential.user.uid;
  const userDoc = {
    name: String(name || '').trim() || usernameForEmail(emailNorm),
    username: usernameForEmail(emailNorm),
    email: emailNorm,
    role: 'SALJARE',
    preferences: {},
    projectIds: [],
    createdAt: new Date().toISOString()
  };
  await setDoc(doc(firestore, USERS, uid), userDoc, { merge: true });
  await setCurrentUser({ id: uid, ...userDoc });
  return { id: uid, ...userDoc };
}
