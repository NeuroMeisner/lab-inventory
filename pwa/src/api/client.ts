import axios from 'axios';
import { getToken, refreshToken } from '../utils/keycloak';

export const api = axios.create({
  baseURL: '/api/v1',
});

// Интерсептор для добавления токена
api.interceptors.request.use(async (config) => {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Интерсептор для обработки 401 (токен истёк)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      const newToken = await refreshToken();
      if (newToken) {
        error.config.headers.Authorization = `Bearer ${newToken}`;
        return axios(error.config);
      }
    }
    return Promise.reject(error);
  }
);

export function errorDetail(err: any): string {
  return err?.response?.data?.detail || err?.message || 'Unknown error';
}