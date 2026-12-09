import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../store/auth'
import Layout from './Layout'

export default function ProtectedRoute() {
  const user = useAuthStore((s) => s.user)
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)

  if (!isAuthenticated || !user) return <Navigate to="/login" replace />
  return <Layout />
}