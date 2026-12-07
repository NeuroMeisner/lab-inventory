import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { keycloak } from '../utils/keycloak';

interface AuthState {
  isAuthenticated: boolean;
  user: { email: string; name: string; role: string } | null;
  init: () => Promise<void>;
  login: () => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      isAuthenticated: false,
      user: null,
      init: async () => {
        if (keycloak.authenticated && keycloak.tokenParsed) {
          set({
            isAuthenticated: true,
            user: {
              email: keycloak.tokenParsed.email || '',
              name: keycloak.tokenParsed.name || keycloak.tokenParsed.preferred_username || '',
              role: keycloak.tokenParsed.role || 'user',
            },
          });
        }
      },
      login: () => {
        keycloak.login();
      },
      logout: () => {
        keycloak.logout({ redirectUri: window.location.origin });
        set({ isAuthenticated: false, user: null });
      },
    }),
    {
      name: 'lab-auth',
    }
  )
);