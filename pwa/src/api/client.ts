import axios from 'axios'
import { useAuthStore } from '../store/auth'
import { getToken, refreshToken } from '../utils/keycloak'

export const API_URL = import.meta.env.VITE_API_URL ?? '/api/v1'
export const CODEGEN_URL = import.meta.env.VITE_CODE_GENERATOR_URL ?? '/codegen'

export const api = axios.create({ baseURL: API_URL })

api.interceptors.request.use((config) => {
  const token = getToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const original = error.config
    if (error.response?.status === 401 && original && !original._retry) {
      original._retry = true
      const fresh = await refreshToken()
      if (fresh) {
        original.headers.Authorization = `Bearer ${fresh}`
        return api(original)
      }
    }
    return Promise.reject(error)
  },
)

api.interceptors.response.use(undefined, async (error) => {
  const original = error.config
  if (error.response?.status === 401 && original && !original._retry) {
    original._retry = true
    refreshPromise = refreshPromise ?? tryRefresh()
    const token = await refreshPromise
    refreshPromise = null
    if (token) {
      original.headers.Authorization = `Bearer ${token}`
      return api(original)
    }
    useAuthStore.getState().logout()
  }
  return Promise.reject(error)
})

export function errorDetail(err: unknown): string {
  const detail = (err as any)?.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join('; ')
  return (err as any)?.message ?? 'Unknown error'
}