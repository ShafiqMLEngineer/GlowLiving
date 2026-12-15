'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider, testConnection } from '@/lib/firebase';

const BOOTSTRAP_ADMIN_EMAILS = new Set([
  'sfq433@gmail.com',
  'zsham433@gmail.com',
]);

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdminUser: boolean;
  adminCheckLoading: boolean;
  signInWithGoogle: () => Promise<User>;
  signInWithEmailPassword: (email: string, password: string) => Promise<User>;
  signOutUser: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue>({
  user: null,
  authReady: false,
  isAdminUser: false,
  adminCheckLoading: false,
  signInWithGoogle: async () => {
    throw new Error('FirebaseProvider not mounted');
  },
  signInWithEmailPassword: async () => {
    throw new Error('FirebaseProvider not mounted');
  },
  signOutUser: async () => {},
});

class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-12 p-6 rounded-xl bg-white border border-rose-200 text-sm text-[#2B2B2B] shadow-sm">
          <h2 className="font-display text-lg font-semibold text-rose-800 mb-2">
            Something went wrong
          </h2>
          <p className="text-xs text-[#6B6266] mb-4 break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer"
          >
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);

  useEffect(() => {
    testConnection();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIsAdminUser(false);
        setAuthReady(true);
        return;
      }

      const email = (nextUser.email || '').toLowerCase();
      if (nextUser.emailVerified && BOOTSTRAP_ADMIN_EMAILS.has(email)) {
        setIsAdminUser(true);
        setAuthReady(true);
        return;
      }

      setAdminCheckLoading(true);
      try {
        const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
        setIsAdminUser(Boolean(nextUser.emailVerified && adminSnap.exists()));
      } catch {
        setIsAdminUser(false);
      } finally {
        setAdminCheckLoading(false);
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  };

  const signInWithEmailPassword = async (email: string, password: string) => {
    const result = await signInWithEmailAndPassword(auth, email, password);
    return result.user;
  };

  const signOutUser = async () => {
    await signOut(auth);
  };

  return (
    <FirebaseErrorBoundary>
      <FirebaseContext.Provider
        value={{
          user,
          authReady,
          isAdminUser,
          adminCheckLoading,
          signInWithGoogle,
          signInWithEmailPassword,
          signOutUser,
        }}
      >
        {children}
      </FirebaseContext.Provider>
    </FirebaseErrorBoundary>
  );
}

export function useFirebase() {
  return useContext(FirebaseContext);
}
