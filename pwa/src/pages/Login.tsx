import { Button, Stack, Typography } from '@mui/material';
import { useAuthStore } from '../store/auth';

export default function Login() {
  const login = useAuthStore((s) => s.login);

  return (
    <Stack spacing={3} alignItems="center" sx={{ mt: 8 }}>
      <Typography variant="h4">Lab Inventory</Typography>
      <Button variant="contained" size="large" onClick={login}>
        Sign in
      </Button>
    </Stack>
  );
}