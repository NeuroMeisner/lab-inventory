import { Button, Stack, Typography } from '@mui/material';
import { useAuthStore } from '../store/auth';
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'


export default function Login() {
  const login = useAuthStore((s) => s.login);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const navigate = useNavigate()

  useEffect(() => {
    if (isAuthenticated) navigate('/', { replace: true })
  }, [isAuthenticated, navigate])
  return (
    <Stack spacing={3} alignItems="center" sx={{ mt: 8 }}>
      <Typography variant="h4">Lab Inventory</Typography>
      <Button variant="contained" size="large" onClick={login}>
        Sign in
      </Button>
    </Stack>
  );
}