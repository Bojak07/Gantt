// Firebase client SDK — public by design.
// The client config (apiKey, projectId, …) is safe to commit; the real security
// lives in Firebase Auth + Firestore security rules, not in the apiKey.
// Service-account / deploy tokens live in Rules/ (gitignored, never committed).
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyDrzl1FhEDgQqq49K6c9DR8G5Vw2yS-zoE',
  authDomain: 'gantt-9d2f2.firebaseapp.com',
  projectId: 'gantt-9d2f2',
  storageBucket: 'gantt-9d2f2.firebasestorage.app',
  messagingSenderId: '548548294597',
  appId: '1:548548294597:web:632f852d4da9e499063dac'
};

export const firebaseApp = initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
export const firestore = getFirestore(firebaseApp);
