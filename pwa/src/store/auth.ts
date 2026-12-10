import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { keycloak, login as kcLogin, logout as kcLogout } from '../utils/keycloak'
import { api } from '../api/client'

interface AuthUser {
  id?: number
  email: string
  full_name?: string
  role: string
}

interface AuthState {
  isAuthenticated: boolean
  user: AuthUser | null
  init: () => Promise<void>
  login: () => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      isAuthenticated: false,
      user: null,
      init: async () => {
        if (!keycloak.authenticated) {
          set({ isAuthenticated: false, user: null })
          return
        }
        try {
          const { data } = await api.get('/auth/me')
          set({ isAuthenticated: true, user: data })
        } catch (error) {
          console.error('Failed to load /auth/me', error)
          set({ isAuthenticated: false, user: null })
        }
      },
      login: () => kcLogin(),
      logout: () => {
        set({ isAuthenticated: false, user: null })
        kcLogout()
      },
    }),
    { name: 'lab-auth' },
  ),
)